"""Six virtual automotive ECUs generating periodic CAN frames from vehicle dynamics."""

from __future__ import annotations

from dataclasses import dataclass, field
import time
from typing import Callable, Dict, List

from .can_codec import encode_message
from .can_database import CAN_MESSAGES, ECU_METADATA, MessageDefinition
from .can_frame import CANFrame, CANMode
from .can_transport import CANTransport
from .diagnostics import DiagnosticsManager
from .vehicle_dynamics import VehicleDynamicsSimulator


@dataclass
class ECUStatus:
    ecu_id: str
    name: str
    role: str
    enabled: bool = True
    tx_count: int = 0
    error_count: int = 0
    last_tx_time: float = 0.0
    messages: List[str] = field(default_factory=list)


class VirtualECU:
    """Base virtual ECU that schedules and transmits its assigned CAN messages."""

    def __init__(
        self,
        ecu_id: str,
        messages: List[MessageDefinition],
        payload_provider: Callable[[str], dict],
    ) -> None:
        meta = ECU_METADATA[ecu_id]
        self.ecu_id = ecu_id
        self.messages = messages
        self._payload_provider = payload_provider
        self.status = ECUStatus(
            ecu_id=ecu_id,
            name=meta["name"],
            role=meta["role"],
            enabled=True,
            messages=[m.name for m in messages],
        )
        self._last_sent: Dict[str, float] = {m.name: 0.0 for m in messages}
        self._seq: Dict[str, int] = {m.name: 0 for m in messages}

    def tick(
        self,
        now_mono: float,
        transport: CANTransport,
        mode: CANMode,
        diagnostics: DiagnosticsManager,
        suppressed_messages: set[str] | None = None,
    ) -> List[CANFrame]:
        faults = diagnostics.faults
        if not self.status.enabled or faults.ecu_comm_loss.get(self.ecu_id, False):
            return []

        is_ext = mode in ("CAN_2_0B", "CAN_FD")
        is_fd = mode == "CAN_FD"
        transmitted: List[CANFrame] = []

        for msg_def in self.messages:
            if suppressed_messages and msg_def.name in suppressed_messages:
                continue
            # Optional single-message timeout fault injection
            if faults.message_timeout_id is not None and faults.message_timeout_id in (
                msg_def.standard_id,
                msg_def.extended_id,
            ):
                continue

            period_s = msg_def.period_ms / 1000.0
            if now_mono - self._last_sent[msg_def.name] < period_s:
                continue

            self._last_sent[msg_def.name] = now_mono
            self._seq[msg_def.name] = (self._seq[msg_def.name] + 1) & 0xFF
            values = self._payload_provider(msg_def.name)

            # Inject invalid/corrupted signal bytes on ECM EngineRPM when requested
            corrupt = None
            if faults.invalid_signal and msg_def.name == "EngineRPM":
                corrupt = b"\xFF\xFF\xFF\xFF\xFF\xFF\xDE\xAD"

            frame = encode_message(
                msg_def,
                values,
                is_extended=is_ext,
                is_fd=is_fd,
                sequence=self._seq[msg_def.name],
                corrupt_bytes=corrupt,
            )
            ok = transport.send(frame)
            if ok:
                self.status.tx_count += 1
                self.status.last_tx_time = time.time()
                transmitted.append(frame)
            else:
                self.status.error_count += 1
        return transmitted


class VirtualECUNetwork:
    """Orchestrates all 6 virtual ECUs: ECM, TCM, BCM, ICM, BMS, and ABS."""

    def __init__(
        self,
        dynamics: VehicleDynamicsSimulator,
        diagnostics: DiagnosticsManager,
    ) -> None:
        self.dynamics = dynamics
        self.diagnostics = diagnostics
        self.ecus: Dict[str, VirtualECU] = {}
        self._build_ecus()

    def _build_ecus(self) -> None:
        by_ecu: Dict[str, List[MessageDefinition]] = {k: [] for k in ECU_METADATA}
        for msg in CAN_MESSAGES:
            by_ecu[msg.ecu].append(msg)

        for ecu_id, msgs in by_ecu.items():
            self.ecus[ecu_id] = VirtualECU(
                ecu_id=ecu_id,
                messages=msgs,
                payload_provider=self._build_signal_payload,
            )

    def _build_signal_payload(self, msg_name: str) -> dict:
        s = self.dynamics.state
        inp = self.dynamics.inputs
        if msg_name == "VehicleSpeed":
            return {
                "vehicle_speed": s.speed_kmh,
                "wheel_speed_fl": s.wheel_speed_fl,
                "wheel_speed_fr": s.wheel_speed_fr,
                "abs_active": s.abs_active,
                "traction_control": s.traction_control,
            }
        if msg_name == "EngineRPM":
            return {
                "engine_rpm": s.engine_rpm,
                "throttle_pos": inp.accelerator_pct,
                "engine_load": s.engine_load_pct,
                "torque_nm": s.torque_nm,
            }
        if msg_name == "EngineStatus":
            return {
                "engine_running": s.engine_running,
                "ignition_state": s.ignition_state,
                "mil_warning": s.mil_warning,
                "overheat_warning": s.overheat_warning,
                "sensor_fault": s.sensor_fault,
                "fuel_rate_lph": s.fuel_rate_lph,
                "oil_pressure_kpa": s.oil_pressure_kpa,
            }
        if msg_name == "FuelLevel":
            return {
                "fuel_level_pct": s.fuel_level_pct,
                "avg_consumption_l100km": s.avg_consumption_l100km,
                "range_km": s.range_km,
                "low_fuel_warning": s.low_fuel_warning,
            }
        if msg_name == "CoolantTemp":
            return {
                "coolant_temp_c": s.coolant_temp_c,
                "oil_temp_c": s.oil_temp_c,
                "outside_temp_c": s.outside_temp_c,
                "coolant_warning": s.coolant_warning,
            }
        if msg_name == "GearPosition":
            return {
                "gear_position": s.gear_position,
                "drive_gear": s.drive_gear,
                "trans_status": 2 if self.diagnostics.faults.sensor_malfunction else s.trans_status,
                "trans_temp_c": s.trans_temp_c,
                "sport_mode": inp.sport_mode,
            }
        if msg_name == "Indicators":
            return {
                "left_indicator": inp.left_indicator,
                "right_indicator": inp.right_indicator,
                "hazard_lights": inp.hazard_lights,
                "headlight_on": inp.headlight_on,
                "high_beam": inp.high_beam,
                "blinker_phase": s.blinker_phase,
            }
        if msg_name == "BrakeStatus":
            return {
                "brake_pedal_pct": inp.brake_pct,
                "brake_active": inp.brake_pct > 2.0,
                "parking_brake": inp.parking_brake,
                "brake_warning": s.brake_warning,
                "steering_angle_deg": inp.steering_angle_deg,
                "brake_pressure_bar": inp.brake_pct * 1.45,
            }
        if msg_name == "BatteryVoltage":
            return {
                "battery_voltage_v": s.battery_voltage_v,
                "battery_soc_pct": s.battery_soc_pct,
                "battery_temp_c": s.battery_temp_c,
                "charging_active": s.charging_active,
                "low_voltage_warning": s.low_voltage_warning,
                "battery_current_a": s.battery_current_a,
            }
        if msg_name == "DoorStatus":
            any_open = any((inp.door_fl, inp.door_fr, inp.door_rl, inp.door_rr, inp.trunk_open))
            sb_warn = (not inp.seatbelt_fastened) and (s.speed_kmh > 3.0 or (s.engine_running and s.gear_position in (1, 3)))
            return {
                "door_fl": inp.door_fl,
                "door_fr": inp.door_fr,
                "door_rl": inp.door_rl,
                "door_rr": inp.door_rr,
                "trunk_open": inp.trunk_open,
                "seatbelt_fastened": inp.seatbelt_fastened,
                "any_door_open": any_open,
                "seatbelt_warning": sb_warn,
            }
        if msg_name == "OdometerTrip":
            return {
                "odometer_km": s.odometer_km,
                "trip_a_km": s.trip_a_km,
                "trip_b_km": s.trip_b_km,
            }
        if msg_name == "VehicleHealth":
            return {
                "health_score": self.diagnostics.health_score(),
                "active_dtc_count": self.diagnostics.active_count(),
                "speed_warning": s.speed_warning,
                "cluster_mode": inp.cluster_mode,
                "ecu_heartbeat": s.heartbeat,
            }
        return {}

    def tick_all(
        self,
        transport: CANTransport,
        mode: CANMode,
        now_mono: float | None = None,
        suppressed_messages: set[str] | None = None,
    ) -> List[CANFrame]:
        now = time.monotonic() if now_mono is None else now_mono
        out: List[CANFrame] = []
        for ecu in self.ecus.values():
            out.extend(
                ecu.tick(
                    now,
                    transport,
                    mode,
                    self.diagnostics,
                    suppressed_messages=suppressed_messages,
                )
            )
        return out

    def set_ecu_enabled(self, ecu_id: str, enabled: bool) -> None:
        if ecu_id not in self.ecus:
            raise KeyError(f"Unknown ECU: {ecu_id}")
        self.ecus[ecu_id].status.enabled = bool(enabled)

    def snapshot(self) -> List[dict]:
        rows = []
        for ecu_id, ecu in self.ecus.items():
            st = ecu.status
            comm_lost = self.diagnostics.faults.ecu_comm_loss.get(ecu_id, False)
            bus_off = self.diagnostics.faults.can_bus_disconnect
            if not st.enabled or comm_lost:
                state_label = "OFFLINE"
            elif bus_off:
                state_label = "BUS_OFF"
            else:
                state_label = "ACTIVE"
            rows.append({
                "ecu_id": ecu_id,
                "name": st.name,
                "role": st.role,
                "enabled": st.enabled,
                "comm_lost_fault": comm_lost,
                "state": state_label,
                "tx_count": st.tx_count,
                "error_count": st.error_count,
                "last_tx_time": st.last_tx_time,
                "messages": st.messages,
            })
        return rows
