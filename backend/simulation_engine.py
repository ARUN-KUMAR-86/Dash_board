"""Simulation engine orchestrating VehicleDynamics -> VirtualECUs -> CANBus -> Receiver -> State."""

from __future__ import annotations

from dataclasses import dataclass, field
import threading
import time
from typing import Any, Dict, List, Optional
import uuid

from .can_codec import decode_frame, encode_message_by_name
from .can_database import MESSAGES_BY_NAME, export_database_dict, get_message_by_id
from .can_frame import CANFrame, CANMode
from .can_logger import CANLogger
from .can_receiver import CANReceiver
from .can_transport import CANTransport, create_transport
from .diagnostics import DiagnosticsManager
from .vehicle_dynamics import VehicleDynamicsSimulator
from .vehicle_state import VehicleStateManager
from .virtual_ecus import VirtualECUNetwork


def parse_hex_id(value: int | str) -> int:
    if isinstance(value, int):
        return value
    s = str(value).strip().lower()
    if s.startswith("0x"):
        return int(s, 16)
    return int(s, 16) if any(c in s for c in "abcdef") else int(s, 10)


def parse_hex_bytes(data_hex: str) -> bytes:
    cleaned = data_hex.replace(",", " ").replace("#", " ").replace("0x", "").strip()
    if not cleaned:
        return b""
    if " " in cleaned:
        tokens = [t for t in cleaned.split() if t]
        return bytes(int(t, 16) for t in tokens)
    if len(cleaned) % 2 != 0:
        raise ValueError("Hex byte string must have an even number of characters")
    return bytes.fromhex(cleaned)


@dataclass
class ManualTxJob:
    """Periodic user-defined CAN frame transmitter job."""

    job_id: str
    label: str
    can_id: int
    data: bytes
    is_extended: bool = False
    is_fd: bool = False
    period_ms: int = 50
    enabled: bool = True
    message_name: str = ""
    signals: Dict[str, Any] = field(default_factory=dict)
    override_ecu: bool = True
    tx_count: int = 0
    last_sent_mono: float = 0.0
    last_tx_time: float = 0.0

    def to_dict(self) -> dict:
        width = 8 if self.is_extended else 3
        return {
            "job_id": self.job_id,
            "label": self.label,
            "can_id": self.can_id,
            "id_hex": f"0x{self.can_id:0{width}X}",
            "dlc": len(self.data),
            "data_hex": " ".join(f"{b:02X}" for b in self.data),
            "is_extended": self.is_extended,
            "is_fd": self.is_fd,
            "period_ms": self.period_ms,
            "enabled": self.enabled,
            "message_name": self.message_name,
            "signals": dict(self.signals),
            "override_ecu": self.override_ecu,
            "tx_count": self.tx_count,
            "last_tx_time": self.last_tx_time,
        }


class AutomotiveSimulationEngine:
    """Self-contained simulation runtime running at ~50 Hz physics & CAN tick."""

    def __init__(
        self,
        transport_type: str = "internal",
        channel: str = "vcan0",
        baudrate: int = 500_000,
        mode: CANMode = "CAN_2_0A",
    ) -> None:
        self.dynamics = VehicleDynamicsSimulator()
        self.diagnostics = DiagnosticsManager()
        self.state_manager = VehicleStateManager()
        self.logger = CANLogger(max_entries=3000)
        self.transport, self.transport_notice = create_transport(
            transport_type=transport_type,
            channel=channel,
            baudrate=baudrate,
            mode=mode,
        )
        self.receiver = CANReceiver(self.transport, self.state_manager, self.logger)
        self.ecu_network = VirtualECUNetwork(self.dynamics, self.diagnostics)
        self.running = False
        self._thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._lock = threading.RLock()
        self.sim_time_s = 0.0
        self._start_mono = time.monotonic()
        self._manual_tx_jobs: Dict[str, ManualTxJob] = {}
        self._suppressed_messages: set[str] = set()
        self._manual_seq = 0
        self._last_manual_tx: Optional[dict] = None

    def start(self) -> None:
        with self._lock:
            if self.running:
                return
            self.running = True
            self._stop_event.clear()
            self._start_mono = time.monotonic()
            # Perform an initial synchronous tick so state is populated immediately via CAN
            self.step_once(dt=0.02)
            self._thread = threading.Thread(target=self._loop, daemon=True, name="can-sim-loop")
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self.running = False
            self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1.0)
        self.transport.shutdown()

    def step_once(self, dt: float = 0.02) -> None:
        with self._lock:
            fault_dict = {
                "low_fuel": self.diagnostics.faults.low_fuel,
                "low_battery": self.diagnostics.faults.low_battery,
                "engine_overheat": self.diagnostics.faults.engine_overheat,
                "sensor_malfunction": self.diagnostics.faults.sensor_malfunction,
                "invalid_signal": self.diagnostics.faults.invalid_signal,
            }
            self.transport.set_disconnected(self.diagnostics.faults.can_bus_disconnect)
            self.dynamics.step(dt=dt, faults=fault_dict)
            self.ecu_network.tick_all(
                self.transport,
                self.transport.mode,
                suppressed_messages=self._suppressed_messages,
            )
            self._tick_manual_tx_jobs(time.monotonic())
            snap = self.state_manager.snapshot()
            self.diagnostics.evaluate_state_dtcs(snap["signals"], snap["timeouts"])
            self.sim_time_s = time.monotonic() - self._start_mono

    def _loop(self) -> None:
        last = time.monotonic()
        tick_interval = 0.02  # 50 Hz
        while not self._stop_event.is_set():
            now = time.monotonic()
            dt = max(0.005, min(0.08, now - last))
            last = now
            try:
                self.step_once(dt=dt)
            except Exception:
                self.receiver.decode_errors += 1
            elapsed = time.monotonic() - now
            sleep_for = max(0.002, tick_interval - elapsed)
            self._stop_event.wait(sleep_for)

    def reconfigure_bus(
        self,
        transport_type: str | None = None,
        channel: str = "vcan0",
        baudrate: int | None = None,
        mode: CANMode | None = None,
    ) -> dict:
        with self._lock:
            target_baud = baudrate if baudrate is not None else self.transport.baudrate
            target_mode = mode if mode is not None else self.transport.mode
            if transport_type is not None:
                old = self.transport
                new_transport, notice = create_transport(
                    transport_type=transport_type,
                    channel=channel,
                    baudrate=target_baud,
                    mode=target_mode,
                )
                self.transport = new_transport
                self.transport_notice = notice
                self.receiver.set_transport(new_transport)
                old.shutdown()
            else:
                self.transport.set_baudrate(target_baud)
                self.transport.set_mode(target_mode)
            return {
                "transport": self.transport.name,
                "baudrate": self.transport.baudrate,
                "mode": self.transport.mode,
                "notice": self.transport_notice,
            }

    def apply_controls(self, payload: dict) -> dict:
        with self._lock:
            inp = self.dynamics.inputs
            if "accelerator_pct" in payload:
                inp.accelerator_pct = max(0.0, min(100.0, float(payload["accelerator_pct"])))
            if "brake_pct" in payload:
                inp.brake_pct = max(0.0, min(100.0, float(payload["brake_pct"])))
            if "steering_angle_deg" in payload:
                inp.steering_angle_deg = max(-540.0, min(540.0, float(payload["steering_angle_deg"])))
            if "gear_position" in payload:
                g = payload["gear_position"]
                if isinstance(g, str):
                    g = {"P": 0, "R": 1, "N": 2, "D": 3}.get(g.upper(), inp.gear_position)
                self.dynamics.set_gear(int(g))
            if "engine_running" in payload:
                self.dynamics.set_engine_running(bool(payload["engine_running"]))
            if "ignition_state" in payload:
                ig = payload["ignition_state"]
                if isinstance(ig, str):
                    ig = {"OFF": 0, "ACC": 1, "ON": 2, "CRANK": 3}.get(ig.upper(), inp.ignition_state)
                self.dynamics.set_ignition(int(ig))
            if "left_indicator" in payload:
                val = bool(payload["left_indicator"])
                inp.left_indicator = val
                if val:
                    inp.right_indicator = False
            if "right_indicator" in payload:
                val = bool(payload["right_indicator"])
                inp.right_indicator = val
                if val:
                    inp.left_indicator = False
            if "hazard_lights" in payload:
                inp.hazard_lights = bool(payload["hazard_lights"])
            if "headlight_on" in payload:
                inp.headlight_on = bool(payload["headlight_on"])
                if not inp.headlight_on:
                    inp.high_beam = False
            if "high_beam" in payload:
                inp.high_beam = bool(payload["high_beam"])
                if inp.high_beam:
                    inp.headlight_on = True
            if "parking_brake" in payload:
                inp.parking_brake = bool(payload["parking_brake"])
            if "seatbelt_fastened" in payload:
                inp.seatbelt_fastened = bool(payload["seatbelt_fastened"])
            if "sport_mode" in payload:
                inp.sport_mode = bool(payload["sport_mode"])
                inp.cluster_mode = 1 if inp.sport_mode else 0
            if "cluster_mode" in payload:
                cm = payload["cluster_mode"]
                if isinstance(cm, str):
                    cm = {"COMFORT": 0, "SPORT": 1, "ECO": 2}.get(cm.upper(), 0)
                inp.cluster_mode = int(cm)
                inp.sport_mode = inp.cluster_mode == 1
            for door_key in ("door_fl", "door_fr", "door_rl", "door_rr", "trunk_open"):
                if door_key in payload:
                    setattr(inp, door_key, bool(payload[door_key]))
            if "outside_temp_c" in payload:
                self.dynamics.state.outside_temp_c = max(-30.0, min(55.0, float(payload["outside_temp_c"])))
            if "speed_limit_warning_kmh" in payload:
                self.dynamics.state.speed_limit_warning_kmh = max(30.0, min(240.0, float(payload["speed_limit_warning_kmh"])))
            if payload.get("reset_trip_a"):
                self.dynamics.reset_trip("A")
            if payload.get("reset_trip_b"):
                self.dynamics.reset_trip("B")
            if payload.get("refuel"):
                self.dynamics.refuel(100.0)
            return self.controls_snapshot()

    def controls_snapshot(self) -> dict:
        inp = self.dynamics.inputs
        return {
            "accelerator_pct": round(inp.accelerator_pct, 1),
            "brake_pct": round(inp.brake_pct, 1),
            "steering_angle_deg": round(inp.steering_angle_deg, 1),
            "gear_position": inp.gear_position,
            "ignition_state": inp.ignition_state,
            "engine_running": self.dynamics.state.engine_running,
            "left_indicator": inp.left_indicator,
            "right_indicator": inp.right_indicator,
            "hazard_lights": inp.hazard_lights,
            "headlight_on": inp.headlight_on,
            "high_beam": inp.high_beam,
            "parking_brake": inp.parking_brake,
            "seatbelt_fastened": inp.seatbelt_fastened,
            "sport_mode": inp.sport_mode,
            "cluster_mode": inp.cluster_mode,
            "door_fl": inp.door_fl,
            "door_fr": inp.door_fr,
            "door_rl": inp.door_rl,
            "door_rr": inp.door_rr,
            "trunk_open": inp.trunk_open,
            "outside_temp_c": round(self.dynamics.state.outside_temp_c, 1),
            "speed_limit_warning_kmh": round(self.dynamics.state.speed_limit_warning_kmh, 0),
        }

    def _tick_manual_tx_jobs(self, now_mono: float) -> None:
        for job in list(self._manual_tx_jobs.values()):
            if not job.enabled:
                continue
            period_s = max(0.02, job.period_ms / 1000.0)
            if now_mono - job.last_sent_mono < period_s:
                continue
            job.last_sent_mono = now_mono
            self._manual_seq = (self._manual_seq + 1) & 0xFF
            msg_def = get_message_by_id(job.can_id, job.is_extended)
            frame = CANFrame(
                arbitration_id=job.can_id,
                data=job.data,
                dlc=len(job.data),
                is_extended_id=job.is_extended,
                is_fd=job.is_fd,
                bitrate_switch=job.is_fd,
                ecu="TX_UI",
                direction="TX",
                message_name=job.message_name or (msg_def.name if msg_def else "CUSTOM"),
                sequence=self._manual_seq,
            )
            if self.transport.send(frame):
                job.tx_count += 1
                job.last_tx_time = time.time()

    def send_raw_frame(
        self,
        can_id: int | str,
        data_hex: str,
        is_extended: bool = False,
        is_fd: bool = False,
        override_ecu: bool = False,
    ) -> dict:
        with self._lock:
            cid = parse_hex_id(can_id)
            raw = parse_hex_bytes(data_hex)
            if not is_fd and len(raw) < 8:
                raw = raw.ljust(8, b"\x00")
            msg_def = get_message_by_id(cid, is_extended)
            if override_ecu and msg_def:
                self._suppressed_messages.add(msg_def.name)
            self._manual_seq = (self._manual_seq + 1) & 0xFF
            frame = CANFrame(
                arbitration_id=cid,
                data=raw,
                dlc=len(raw),
                is_extended_id=is_extended,
                is_fd=is_fd,
                bitrate_switch=is_fd,
                ecu="TX_UI",
                direction="TX",
                message_name=msg_def.name if msg_def else "CUSTOM",
                sequence=self._manual_seq,
            )
            ok = self.transport.send(frame)
            msg_name, decoded = decode_frame(frame)
            rec = frame.to_dict(decoded=decoded)
            rec["ok"] = ok
            rec["message_name"] = msg_name or frame.message_name
            self._last_manual_tx = rec
            return rec

    def send_signal_message(
        self,
        message_name: str,
        signals: Dict[str, Any],
        is_extended: bool | None = None,
        is_fd: bool | None = None,
        override_ecu: bool = True,
        cyclic: bool = True,
        period_ms: int = 50,
    ) -> dict:
        with self._lock:
            if message_name not in MESSAGES_BY_NAME:
                raise KeyError(f"Unknown CAN message: {message_name}")
            msg_def = MESSAGES_BY_NAME[message_name]
            use_ext = (self.transport.mode in ("CAN_2_0B", "CAN_FD")) if is_extended is None else is_extended
            use_fd = (self.transport.mode == "CAN_FD") if is_fd is None else is_fd

            # Merge with current decoded values so toggling one switch keeps siblings intact
            current = self.state_manager.snapshot()["signals"]
            merged: Dict[str, Any] = {}
            for sig in msg_def.signals:
                if sig.name in signals:
                    merged[sig.name] = signals[sig.name]
                elif sig.name in current:
                    merged[sig.name] = current[sig.name]

            self._manual_seq = (self._manual_seq + 1) & 0xFF
            frame = encode_message_by_name(
                message_name,
                merged,
                is_extended=use_ext,
                is_fd=use_fd,
                sequence=self._manual_seq,
            )
            frame.ecu = "TX_UI"
            ok = self.transport.send(frame)
            _, decoded = decode_frame(frame)
            rec = frame.to_dict(decoded=decoded)
            rec["ok"] = ok
            self._last_manual_tx = rec

            if override_ecu:
                self._suppressed_messages.add(message_name)
            if cyclic:
                job_id = f"sig_{message_name}"
                self._manual_tx_jobs[job_id] = ManualTxJob(
                    job_id=job_id,
                    label=f"Override {message_name}",
                    can_id=frame.arbitration_id,
                    data=frame.data,
                    is_extended=use_ext,
                    is_fd=use_fd,
                    period_ms=max(20, min(5000, int(period_ms or msg_def.period_ms))),
                    enabled=True,
                    message_name=message_name,
                    signals=merged,
                    override_ecu=override_ecu,
                    tx_count=1 if ok else 0,
                    last_sent_mono=time.monotonic(),
                    last_tx_time=time.time(),
                )
            return rec

    def upsert_tx_job(
        self,
        label: str,
        can_id: int | str,
        data_hex: str,
        period_ms: int = 100,
        is_extended: bool = False,
        is_fd: bool = False,
        override_ecu: bool = False,
        job_id: str | None = None,
    ) -> dict:
        with self._lock:
            cid = parse_hex_id(can_id)
            raw = parse_hex_bytes(data_hex)
            if not is_fd and len(raw) < 8:
                raw = raw.ljust(8, b"\x00")
            # Validate frame eagerly
            msg_def = get_message_by_id(cid, is_extended)
            CANFrame(arbitration_id=cid, data=raw, dlc=len(raw), is_extended_id=is_extended, is_fd=is_fd)
            jid = job_id or f"raw_{uuid.uuid4().hex[:6]}"
            job = ManualTxJob(
                job_id=jid,
                label=label or f"Custom {cid:#x}",
                can_id=cid,
                data=raw,
                is_extended=is_extended,
                is_fd=is_fd,
                period_ms=max(20, min(5000, int(period_ms))),
                enabled=True,
                message_name=msg_def.name if msg_def else "CUSTOM",
                override_ecu=override_ecu,
            )
            self._manual_tx_jobs[jid] = job
            if override_ecu and msg_def:
                self._suppressed_messages.add(msg_def.name)
            return job.to_dict()

    def toggle_tx_job(self, job_id: str, enabled: bool) -> dict:
        with self._lock:
            if job_id not in self._manual_tx_jobs:
                raise KeyError(f"Unknown TX job: {job_id}")
            job = self._manual_tx_jobs[job_id]
            job.enabled = bool(enabled)
            if job.override_ecu and job.message_name in MESSAGES_BY_NAME:
                if job.enabled:
                    self._suppressed_messages.add(job.message_name)
                else:
                    self._suppressed_messages.discard(job.message_name)
            return job.to_dict()

    def delete_tx_job(self, job_id: str) -> None:
        with self._lock:
            job = self._manual_tx_jobs.pop(job_id, None)
            if job and job.message_name in MESSAGES_BY_NAME:
                still_used = any(
                    j.enabled and j.override_ecu and j.message_name == job.message_name
                    for j in self._manual_tx_jobs.values()
                )
                if not still_used:
                    self._suppressed_messages.discard(job.message_name)

    def set_message_override(self, message_name: str, paused: bool) -> List[str]:
        with self._lock:
            if paused:
                self._suppressed_messages.add(message_name)
            else:
                self._suppressed_messages.discard(message_name)
                self._manual_tx_jobs.pop(f"sig_{message_name}", None)
            return sorted(self._suppressed_messages)

    def clear_all_overrides(self) -> None:
        with self._lock:
            self._suppressed_messages.clear()
            for jid in list(self._manual_tx_jobs.keys()):
                if self._manual_tx_jobs[jid].override_ecu:
                    self._manual_tx_jobs.pop(jid, None)

    def tx_studio_snapshot(self) -> dict:
        with self._lock:
            return {
                "suppressed_messages": sorted(self._suppressed_messages),
                "jobs": [j.to_dict() for j in self._manual_tx_jobs.values()],
                "last_tx": self._last_manual_tx,
            }

    def full_telemetry(self, frame_limit: int = 80) -> dict:
        state_snap = self.state_manager.snapshot()
        return {
            "timestamp": time.time(),
            "sim_time_s": round(self.sim_time_s, 1),
            "running": self.running,
            "notice": self.transport_notice,
            "vehicle": state_snap,
            "controls": self.controls_snapshot(),
            "bus": self.receiver.bus_metrics(),
            "ecus": self.ecu_network.snapshot(),
            "diagnostics": self.diagnostics.snapshot(),
            "logger": self.logger.stats(),
            "tx_studio": self.tx_studio_snapshot(),
            "recent_frames": self.logger.query(limit=frame_limit),
        }

    @staticmethod
    def database_dict() -> dict:
        return export_database_dict()
