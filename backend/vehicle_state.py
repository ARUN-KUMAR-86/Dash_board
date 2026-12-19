"""Vehicle State Manager strictly populated by decoded CAN frames."""

from __future__ import annotations

import threading
import time
from typing import Any, Dict, List

from .can_database import CAN_MESSAGES


class VehicleStateManager:
    """Holds the latest decoded CAN signals and tracks per-message freshness & timeouts.

    Nothing in this class reads directly from VehicleDynamicsSimulator.
    Every signal value arrives through update_from_decoded_can().
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._signals: Dict[str, Any] = {
            "vehicle_speed": 0.0,
            "wheel_speed_fl": 0.0,
            "wheel_speed_fr": 0.0,
            "abs_active": False,
            "traction_control": False,
            "engine_rpm": 0.0,
            "throttle_pos": 0.0,
            "engine_load": 0.0,
            "torque_nm": 0.0,
            "engine_running": False,
            "ignition_state": 0,
            "ignition_state_label": "OFF",
            "mil_warning": False,
            "overheat_warning": False,
            "sensor_fault": False,
            "fuel_rate_lph": 0.0,
            "oil_pressure_kpa": 0.0,
            "fuel_level_pct": 0.0,
            "avg_consumption_l100km": 0.0,
            "range_km": 0.0,
            "low_fuel_warning": False,
            "coolant_temp_c": 0.0,
            "oil_temp_c": 0.0,
            "outside_temp_c": 0.0,
            "coolant_warning": False,
            "gear_position": 0,
            "gear_position_label": "P",
            "drive_gear": 1,
            "trans_status": 0,
            "trans_status_label": "NORMAL",
            "trans_temp_c": 0.0,
            "sport_mode": False,
            "left_indicator": False,
            "right_indicator": False,
            "hazard_lights": False,
            "headlight_on": False,
            "high_beam": False,
            "blinker_phase": False,
            "brake_pedal_pct": 0.0,
            "brake_active": False,
            "parking_brake": False,
            "brake_warning": False,
            "steering_angle_deg": 0.0,
            "brake_pressure_bar": 0.0,
            "battery_voltage_v": 0.0,
            "battery_soc_pct": 0.0,
            "battery_temp_c": 0.0,
            "charging_active": False,
            "low_voltage_warning": False,
            "battery_current_a": 0.0,
            "door_fl": False,
            "door_fr": False,
            "door_rl": False,
            "door_rr": False,
            "trunk_open": False,
            "seatbelt_fastened": True,
            "any_door_open": False,
            "seatbelt_warning": False,
            "odometer_km": 0.0,
            "trip_a_km": 0.0,
            "trip_b_km": 0.0,
            "health_score": 100,
            "active_dtc_count": 0,
            "speed_warning": False,
            "cluster_mode": 0,
            "cluster_mode_label": "COMFORT",
            "ecu_heartbeat": 0,
        }
        self._last_rx: Dict[str, float] = {}
        self._timeouts_spec: Dict[str, float] = {m.name: m.timeout_ms / 1000.0 for m in CAN_MESSAGES}
        self._signal_owners: Dict[str, str] = {}
        for m in CAN_MESSAGES:
            for sig in m.signals:
                self._signal_owners[sig.name] = m.name
        self._invalid_flags: Dict[str, bool] = {}

    def update_from_decoded_can(self, msg_name: str, decoded: Dict[str, Any], rx_time: float | None = None) -> None:
        ts = time.time() if rx_time is None else rx_time
        with self._lock:
            self._last_rx[msg_name] = ts
            # Validate range sanity for invalid signal detection
            invalid = False
            if msg_name == "EngineRPM" and float(decoded.get("engine_rpm", 0)) > 8800:
                invalid = True
            if msg_name == "VehicleSpeed" and float(decoded.get("vehicle_speed", 0)) > 255:
                invalid = True
            self._invalid_flags[msg_name] = invalid
            for k, v in decoded.items():
                self._signals[k] = v

    def get_timeouts(self, now: float | None = None) -> List[str]:
        now_t = time.time() if now is None else now
        timed_out: List[str] = []
        with self._lock:
            for msg_name, timeout_s in self._timeouts_spec.items():
                last = self._last_rx.get(msg_name)
                if last is None or (now_t - last) > timeout_s:
                    timed_out.append(msg_name)
        return timed_out

    def snapshot(self) -> dict:
        now_t = time.time()
        with self._lock:
            timeouts = []
            msg_health = {}
            for msg_name, timeout_s in self._timeouts_spec.items():
                last = self._last_rx.get(msg_name)
                age_ms = (now_t - last) * 1000.0 if last is not None else -1.0
                is_timeout = last is None or (now_t - last) > timeout_s
                if is_timeout:
                    timeouts.append(msg_name)
                msg_health[msg_name] = {
                    "last_rx_age_ms": round(age_ms, 1),
                    "timeout": is_timeout,
                    "invalid": self._invalid_flags.get(msg_name, False),
                }
            return {
                "signals": dict(self._signals),
                "timeouts": timeouts,
                "message_health": msg_health,
                "has_timeout": len(timeouts) > 0,
                "any_invalid": any(self._invalid_flags.values()),
                "timestamp": now_t,
            }
