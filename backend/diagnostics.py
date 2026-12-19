"""Diagnostics Manager: DTC tracking, fault injection, and history."""

from __future__ import annotations

from dataclasses import dataclass, field
import threading
import time
from typing import Dict, List, Literal

Severity = Literal["INFO", "WARNING", "CRITICAL"]


@dataclass
class FaultInjectionConfig:
    can_bus_disconnect: bool = False
    ecu_comm_loss: Dict[str, bool] = field(default_factory=lambda: {
        "ECM": False, "TCM": False, "BCM": False, "ICM": False, "BMS": False, "ABS": False,
    })
    message_timeout_id: int | None = None
    invalid_signal: bool = False
    low_battery: bool = False
    engine_overheat: bool = False
    low_fuel: bool = False
    sensor_malfunction: bool = False

    def as_dict(self) -> dict:
        return {
            "can_bus_disconnect": self.can_bus_disconnect,
            "ecu_comm_loss": dict(self.ecu_comm_loss),
            "message_timeout_id": self.message_timeout_id,
            "invalid_signal": self.invalid_signal,
            "low_battery": self.low_battery,
            "engine_overheat": self.engine_overheat,
            "low_fuel": self.low_fuel,
            "sensor_malfunction": self.sensor_malfunction,
        }


@dataclass
class DiagnosticTroubleCode:
    code: str
    title: str
    description: str
    ecu: str
    severity: Severity
    status: Literal["ACTIVE", "CLEARED"] = "ACTIVE"
    first_seen: float = field(default_factory=time.time)
    last_seen: float = field(default_factory=time.time)
    cleared_at: float | None = None
    occurrences: int = 1

    def to_dict(self) -> dict:
        return {
            "code": self.code,
            "title": self.title,
            "description": self.description,
            "ecu": self.ecu,
            "severity": self.severity,
            "status": self.status,
            "first_seen": self.first_seen,
            "last_seen": self.last_seen,
            "cleared_at": self.cleared_at,
            "occurrences": self.occurrences,
        }


class DiagnosticsManager:
    """Manages active and cleared DTCs and fault injection scenarios."""

    def __init__(self) -> None:
        self.faults = FaultInjectionConfig()
        self._active: Dict[str, DiagnosticTroubleCode] = {}
        self._cleared: List[DiagnosticTroubleCode] = []
        self._lock = threading.RLock()

    def raise_dtc(self, code: str, title: str, description: str, ecu: str, severity: Severity = "WARNING") -> None:
        now = time.time()
        with self._lock:
            existing = self._active.get(code)
            if existing:
                existing.last_seen = now
                existing.occurrences += 1
                existing.description = description
            else:
                self._active[code] = DiagnosticTroubleCode(
                    code=code,
                    title=title,
                    description=description,
                    ecu=ecu,
                    severity=severity,
                    status="ACTIVE",
                    first_seen=now,
                    last_seen=now,
                )

    def resolve_dtc(self, code: str) -> None:
        now = time.time()
        with self._lock:
            dtc = self._active.pop(code, None)
            if dtc:
                dtc.status = "CLEARED"
                dtc.cleared_at = now
                self._cleared.insert(0, dtc)
                if len(self._cleared) > 100:
                    self._cleared = self._cleared[:100]

    def set_fault_flag(self, name: str, value: object, ecu: str | None = None) -> None:
        with self._lock:
            if name == "can_bus_disconnect":
                self.faults.can_bus_disconnect = bool(value)
            elif name == "ecu_comm_loss" and ecu:
                if ecu in self.faults.ecu_comm_loss:
                    self.faults.ecu_comm_loss[ecu] = bool(value)
            elif name == "message_timeout_id":
                self.faults.message_timeout_id = int(value) if value is not None else None
            elif hasattr(self.faults, name):
                setattr(self.faults, name, bool(value))
            else:
                raise ValueError(f"Unknown fault name: {name}")

    def clear_all_faults(self) -> None:
        now = time.time()
        with self._lock:
            self.faults = FaultInjectionConfig()
            for code in list(self._active.keys()):
                dtc = self._active.pop(code)
                dtc.status = "CLEARED"
                dtc.cleared_at = now
                self._cleared.insert(0, dtc)
            self._cleared = self._cleared[:100]

    def evaluate_state_dtcs(self, state: Dict[str, object], timeouts: List[str]) -> None:
        """Automatically raise/resolve DTCs based on live decoded CAN state and timeouts."""
        # Bus disconnect
        if self.faults.can_bus_disconnect:
            self.raise_dtc("U0001", "CAN Bus Off / Disconnected", "High-speed CAN bus link interrupted.", "ICM", "CRITICAL")
        else:
            self.resolve_dtc("U0001")

        # ECU comm loss / timeouts
        active_timeout_codes = set()
        for msg_name in timeouts:
            code = f"U01{abs(hash(msg_name)) % 90 + 10}"
            # Deterministic mapping for standard messages
            code_map = {
                "VehicleSpeed": "U0121",
                "EngineRPM": "U0100",
                "EngineStatus": "U0100",
                "FuelLevel": "U0100",
                "CoolantTemp": "U0100",
                "GearPosition": "U0101",
                "Indicators": "U0140",
                "BrakeStatus": "U0121",
                "BatteryVoltage": "U0111",
                "DoorStatus": "U0140",
                "OdometerTrip": "U0155",
                "VehicleHealth": "U0155",
            }
            code = code_map.get(msg_name, code)
            active_timeout_codes.add(code)
            self.raise_dtc(
                code,
                f"Lost Comm: {msg_name}",
                f"CAN frame '{msg_name}' exceeded expected timeout window.",
                "CAN",
                "CRITICAL",
            )
        for known_code in ("U0100", "U0101", "U0111", "U0121", "U0140", "U0155"):
            if known_code not in active_timeout_codes:
                self.resolve_dtc(known_code)

        # Low battery voltage
        if self.faults.low_battery or (state.get("battery_voltage_v") is not None and float(state["battery_voltage_v"]) < 11.8):
            self.raise_dtc("P0562", "System Voltage Low", f"12V bus dropped to {state.get('battery_voltage_v', 0):.2f} V.", "BMS", "WARNING")
        else:
            self.resolve_dtc("P0562")

        # Overheat
        if self.faults.engine_overheat or (state.get("coolant_temp_c") is not None and float(state["coolant_temp_c"]) >= 112.0):
            self.raise_dtc("P0217", "Engine Overtemperature", f"Coolant temperature reached {state.get('coolant_temp_c', 0):.1f} °C.", "ECM", "CRITICAL")
        else:
            self.resolve_dtc("P0217")

        # Low fuel
        if self.faults.low_fuel or (state.get("fuel_level_pct") is not None and float(state["fuel_level_pct"]) <= 12.0):
            self.raise_dtc("P0463", "Low Fuel Level Warning", f"Fuel tank reserve at {state.get('fuel_level_pct', 0):.1f}%.", "ECM", "INFO")
        else:
            self.resolve_dtc("P0463")

        # Sensor malfunction
        if self.faults.sensor_malfunction or bool(state.get("sensor_fault")):
            self.raise_dtc("P0102", "MAF / Engine Sensor Fault", "Implausible signal detected on engine sensor circuit.", "ECM", "WARNING")
        else:
            self.resolve_dtc("P0102")

        # Invalid signal injection
        if self.faults.invalid_signal:
            self.raise_dtc("U0401", "Invalid Data Received", "Corrupted / out-of-range CAN payload detected from ECM.", "ECM", "WARNING")
        else:
            self.resolve_dtc("U0401")

    def active_count(self) -> int:
        with self._lock:
            return len(self._active)

    def health_score(self) -> int:
        with self._lock:
            score = 100
            for dtc in self._active.values():
                if dtc.severity == "CRITICAL":
                    score -= 22
                elif dtc.severity == "WARNING":
                    score -= 10
                else:
                    score -= 4
            return max(0, score)

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "faults": self.faults.as_dict(),
                "active_dtcs": [d.to_dict() for d in sorted(self._active.values(), key=lambda x: (x.severity != "CRITICAL", x.code))],
                "cleared_dtcs": [d.to_dict() for d in self._cleared[:50]],
                "active_count": len(self._active),
                "health_score": self.health_score(),
            }
