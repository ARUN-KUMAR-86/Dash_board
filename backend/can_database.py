"""DBC-style CAN message and signal database for the virtual vehicle network."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional


@dataclass(frozen=True)
class SignalDefinition:
    """Bit-level signal definition (Intel little-endian byte order)."""

    name: str
    start_bit: int
    bit_length: int
    scale: float = 1.0
    offset: float = 0.0
    unit: str = ""
    min_value: float = 0.0
    max_value: float = 0.0
    signed: bool = False
    is_bool: bool = False
    description: str = ""
    enum_map: Optional[Dict[int, str]] = None


@dataclass(frozen=True)
class MessageDefinition:
    """CAN message definition linking 11-bit/29-bit IDs, ECU owner, timing, and signals."""

    name: str
    standard_id: int
    extended_id: int
    ecu: str
    dlc: int
    period_ms: int
    timeout_ms: int
    description: str
    signals: List[SignalDefinition] = field(default_factory=list)


GEAR_MAP = {0: "P", 1: "R", 2: "N", 3: "D"}
IGNITION_MAP = {0: "OFF", 1: "ACC", 2: "ON", 3: "CRANK"}
TRANS_STATUS_MAP = {0: "NORMAL", 1: "SHIFTING", 2: "FAULT"}
CLUSTER_MODE_MAP = {0: "COMFORT", 1: "SPORT", 2: "ECO"}

CAN_MESSAGES: List[MessageDefinition] = [
    MessageDefinition(
        name="VehicleSpeed",
        standard_id=0x100,
        extended_id=0x18FEF100,
        ecu="ABS",
        dlc=8,
        period_ms=20,
        timeout_ms=250,
        description="Vehicle speed and individual wheel speed sensors",
        signals=[
            SignalDefinition("vehicle_speed", 0, 16, 0.01, 0.0, "km/h", 0.0, 260.0, description="Primary vehicle speed"),
            SignalDefinition("wheel_speed_fl", 16, 16, 0.01, 0.0, "km/h", 0.0, 260.0, description="Front-left wheel speed"),
            SignalDefinition("wheel_speed_fr", 32, 16, 0.01, 0.0, "km/h", 0.0, 260.0, description="Front-right wheel speed"),
            SignalDefinition("abs_active", 48, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="ABS modulation active"),
            SignalDefinition("traction_control", 49, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="ESC/TCS intervention"),
        ],
    ),
    MessageDefinition(
        name="EngineRPM",
        standard_id=0x101,
        extended_id=0x0CF00400,
        ecu="ECM",
        dlc=8,
        period_ms=20,
        timeout_ms=250,
        description="Engine crankshaft speed, throttle, load, and torque",
        signals=[
            SignalDefinition("engine_rpm", 0, 16, 0.25, 0.0, "rpm", 0.0, 9000.0, description="Engine RPM"),
            SignalDefinition("throttle_pos", 16, 8, 0.5, 0.0, "%", 0.0, 100.0, description="Accelerator pedal position"),
            SignalDefinition("engine_load", 24, 8, 0.5, 0.0, "%", 0.0, 100.0, description="Calculated engine load"),
            SignalDefinition("torque_nm", 32, 16, 0.1, 0.0, "Nm", 0.0, 1200.0, description="Engine output torque"),
        ],
    ),
    MessageDefinition(
        name="EngineStatus",
        standard_id=0x102,
        extended_id=0x18FE0100,
        ecu="ECM",
        dlc=8,
        period_ms=100,
        timeout_ms=500,
        description="Engine running state, ignition, MIL, and fuel flow",
        signals=[
            SignalDefinition("engine_running", 0, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Engine running flag"),
            SignalDefinition("ignition_state", 1, 2, 1.0, 0.0, "", 0.0, 3.0, description="Ignition switch state", enum_map=IGNITION_MAP),
            SignalDefinition("mil_warning", 3, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Check engine / MIL"),
            SignalDefinition("overheat_warning", 4, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Engine overheat flag"),
            SignalDefinition("sensor_fault", 5, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Engine sensor fault"),
            SignalDefinition("fuel_rate_lph", 16, 16, 0.01, 0.0, "L/h", 0.0, 150.0, description="Instant fuel rate"),
            SignalDefinition("oil_pressure_kpa", 32, 16, 0.1, 0.0, "kPa", 0.0, 1000.0, description="Engine oil pressure"),
        ],
    ),
    MessageDefinition(
        name="FuelLevel",
        standard_id=0x103,
        extended_id=0x18FEFC00,
        ecu="ECM",
        dlc=8,
        period_ms=200,
        timeout_ms=800,
        description="Fuel tank percentage, consumption, and estimated range",
        signals=[
            SignalDefinition("fuel_level_pct", 0, 16, 0.01, 0.0, "%", 0.0, 100.0, description="Fuel tank level"),
            SignalDefinition("avg_consumption_l100km", 16, 16, 0.01, 0.0, "L/100km", 0.0, 99.0, description="Average fuel economy"),
            SignalDefinition("range_km", 32, 16, 0.1, 0.0, "km", 0.0, 1500.0, description="Estimated range"),
            SignalDefinition("low_fuel_warning", 48, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Low fuel lamp"),
        ],
    ),
    MessageDefinition(
        name="CoolantTemp",
        standard_id=0x104,
        extended_id=0x18FEEE00,
        ecu="ECM",
        dlc=8,
        period_ms=200,
        timeout_ms=800,
        description="Engine coolant, oil, and ambient outside temperatures",
        signals=[
            SignalDefinition("coolant_temp_c", 0, 8, 1.0, -40.0, "°C", -40.0, 215.0, description="Coolant temperature"),
            SignalDefinition("oil_temp_c", 8, 8, 1.0, -40.0, "°C", -40.0, 215.0, description="Engine oil temperature"),
            SignalDefinition("outside_temp_c", 16, 8, 1.0, -40.0, "°C", -40.0, 80.0, description="Ambient air temperature"),
            SignalDefinition("coolant_warning", 24, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="High coolant temp lamp"),
        ],
    ),
    MessageDefinition(
        name="GearPosition",
        standard_id=0x105,
        extended_id=0x18F00503,
        ecu="TCM",
        dlc=8,
        period_ms=50,
        timeout_ms=400,
        description="Selected PRND range, automatic gear, and transmission status",
        signals=[
            SignalDefinition("gear_position", 0, 3, 1.0, 0.0, "", 0.0, 3.0, description="PRND selector", enum_map=GEAR_MAP),
            SignalDefinition("drive_gear", 3, 4, 1.0, 0.0, "", 0.0, 8.0, description="Active forward gear"),
            SignalDefinition("trans_status", 8, 2, 1.0, 0.0, "", 0.0, 2.0, description="Transmission health", enum_map=TRANS_STATUS_MAP),
            SignalDefinition("trans_temp_c", 16, 8, 1.0, -40.0, "°C", -40.0, 215.0, description="ATF temperature"),
            SignalDefinition("sport_mode", 24, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Sport shift map"),
        ],
    ),
    MessageDefinition(
        name="Indicators",
        standard_id=0x106,
        extended_id=0x18FE4121,
        ecu="BCM",
        dlc=8,
        period_ms=50,
        timeout_ms=400,
        description="Turn signals, hazard lights, headlights, and high beams",
        signals=[
            SignalDefinition("left_indicator", 0, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Left turn command"),
            SignalDefinition("right_indicator", 1, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Right turn command"),
            SignalDefinition("hazard_lights", 2, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Hazard lights"),
            SignalDefinition("headlight_on", 3, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Low beam headlights"),
            SignalDefinition("high_beam", 4, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="High beam headlights"),
            SignalDefinition("blinker_phase", 5, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Synchronized flash phase"),
        ],
    ),
    MessageDefinition(
        name="BrakeStatus",
        standard_id=0x107,
        extended_id=0x18FEF20B,
        ecu="ABS",
        dlc=8,
        period_ms=50,
        timeout_ms=400,
        description="Brake pedal pressure, parking brake, and steering angle",
        signals=[
            SignalDefinition("brake_pedal_pct", 0, 8, 0.5, 0.0, "%", 0.0, 100.0, description="Brake pedal travel"),
            SignalDefinition("brake_active", 8, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Service brake engaged"),
            SignalDefinition("parking_brake", 9, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Parking brake engaged"),
            SignalDefinition("brake_warning", 10, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Brake fault / warning"),
            SignalDefinition("steering_angle_deg", 16, 16, 0.1, 0.0, "deg", -540.0, 540.0, signed=True, description="Steering wheel angle"),
            SignalDefinition("brake_pressure_bar", 32, 16, 0.01, 0.0, "bar", 0.0, 200.0, description="Hydraulic pressure"),
        ],
    ),
    MessageDefinition(
        name="BatteryVoltage",
        standard_id=0x108,
        extended_id=0x18FEF7F4,
        ecu="BMS",
        dlc=8,
        period_ms=200,
        timeout_ms=800,
        description="12V battery voltage, state of charge, and alternator charging",
        signals=[
            SignalDefinition("battery_voltage_v", 0, 16, 0.001, 0.0, "V", 0.0, 24.0, description="System bus voltage"),
            SignalDefinition("battery_soc_pct", 16, 8, 0.5, 0.0, "%", 0.0, 100.0, description="Battery state of charge"),
            SignalDefinition("battery_temp_c", 24, 8, 1.0, -40.0, "°C", -40.0, 100.0, description="Battery temperature"),
            SignalDefinition("charging_active", 32, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Alternator charging"),
            SignalDefinition("low_voltage_warning", 33, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Low voltage warning"),
            SignalDefinition("battery_current_a", 40, 16, 0.1, 0.0, "A", -200.0, 200.0, signed=True, description="Net battery current"),
        ],
    ),
    MessageDefinition(
        name="DoorStatus",
        standard_id=0x109,
        extended_id=0x18FE4E21,
        ecu="BCM",
        dlc=8,
        period_ms=100,
        timeout_ms=500,
        description="Door ajar switches, trunk status, and seatbelt interlock",
        signals=[
            SignalDefinition("door_fl", 0, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Driver door open"),
            SignalDefinition("door_fr", 1, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Passenger door open"),
            SignalDefinition("door_rl", 2, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Rear-left door open"),
            SignalDefinition("door_rr", 3, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Rear-right door open"),
            SignalDefinition("trunk_open", 4, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Trunk open"),
            SignalDefinition("seatbelt_fastened", 5, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Driver seatbelt buckled"),
            SignalDefinition("any_door_open", 6, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Any door ajar summary"),
            SignalDefinition("seatbelt_warning", 7, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Seatbelt warning chime/lamp"),
        ],
    ),
    MessageDefinition(
        name="OdometerTrip",
        standard_id=0x10A,
        extended_id=0x18FEC117,
        ecu="ICM",
        dlc=8,
        period_ms=250,
        timeout_ms=1000,
        description="Total odometer and resettable Trip A / Trip B counters",
        signals=[
            SignalDefinition("odometer_km", 0, 32, 0.1, 0.0, "km", 0.0, 999999.9, description="Total odometer distance"),
            SignalDefinition("trip_a_km", 32, 16, 0.1, 0.0, "km", 0.0, 6553.5, description="Trip A distance"),
            SignalDefinition("trip_b_km", 48, 16, 0.1, 0.0, "km", 0.0, 6553.5, description="Trip B distance"),
        ],
    ),
    MessageDefinition(
        name="VehicleHealth",
        standard_id=0x10B,
        extended_id=0x18FEFF17,
        ecu="ICM",
        dlc=8,
        period_ms=500,
        timeout_ms=1500,
        description="Overall vehicle health score, DTC count, and speed warning",
        signals=[
            SignalDefinition("health_score", 0, 8, 1.0, 0.0, "%", 0.0, 100.0, description="Composite health index"),
            SignalDefinition("active_dtc_count", 8, 8, 1.0, 0.0, "", 0.0, 255.0, description="Active DTC count"),
            SignalDefinition("speed_warning", 16, 1, 1.0, 0.0, "", 0.0, 1.0, is_bool=True, description="Overspeed warning active"),
            SignalDefinition("cluster_mode", 17, 2, 1.0, 0.0, "", 0.0, 2.0, description="Display drive mode", enum_map=CLUSTER_MODE_MAP),
            SignalDefinition("ecu_heartbeat", 24, 8, 1.0, 0.0, "", 0.0, 255.0, description="Rolling heartbeat counter"),
        ],
    ),
]


MESSAGES_BY_NAME: Dict[str, MessageDefinition] = {m.name: m for m in CAN_MESSAGES}
MESSAGES_BY_STD_ID: Dict[int, MessageDefinition] = {m.standard_id: m for m in CAN_MESSAGES}
MESSAGES_BY_EXT_ID: Dict[int, MessageDefinition] = {m.extended_id: m for m in CAN_MESSAGES}

ECU_METADATA = {
    "ECM": {
        "name": "Engine Control Module",
        "short": "ECM",
        "role": "RPM, torque, fuel injection, coolant monitoring & engine diagnostics",
        "messages": ["EngineRPM", "EngineStatus", "FuelLevel", "CoolantTemp"],
    },
    "TCM": {
        "name": "Transmission Control Module",
        "short": "TCM",
        "role": "PRND selector state, automatic gear shifting & transmission temp",
        "messages": ["GearPosition"],
    },
    "BCM": {
        "name": "Body Control Module",
        "short": "BCM",
        "role": "Lighting, turn signals, hazards, doors & seatbelt interlock",
        "messages": ["Indicators", "DoorStatus"],
    },
    "ICM": {
        "name": "Instrument Cluster Module",
        "short": "ICM",
        "role": "Odometer, trip computers, vehicle health score & speed warnings",
        "messages": ["OdometerTrip", "VehicleHealth"],
    },
    "BMS": {
        "name": "Battery Management Module",
        "short": "BMS",
        "role": "12V battery voltage, state of charge, current & charging status",
        "messages": ["BatteryVoltage"],
    },
    "ABS": {
        "name": "ABS Control Module",
        "short": "ABS",
        "role": "Vehicle speed, wheel speeds, brake pressure & steering angle",
        "messages": ["VehicleSpeed", "BrakeStatus"],
    },
}


def get_message_by_id(arbitration_id: int, is_extended: bool = False) -> Optional[MessageDefinition]:
    if is_extended:
        return MESSAGES_BY_EXT_ID.get(arbitration_id)
    return MESSAGES_BY_STD_ID.get(arbitration_id) or MESSAGES_BY_EXT_ID.get(arbitration_id)


def export_database_dict() -> dict:
    """Serialize the CAN message database for API / JSON export."""
    return {
        "version": "1.0.0",
        "byte_order": "little_endian (Intel)",
        "ecus": ECU_METADATA,
        "messages": [
            {
                "name": m.name,
                "standard_id": f"0x{m.standard_id:03X}",
                "standard_id_int": m.standard_id,
                "extended_id": f"0x{m.extended_id:08X}",
                "extended_id_int": m.extended_id,
                "ecu": m.ecu,
                "dlc": m.dlc,
                "period_ms": m.period_ms,
                "timeout_ms": m.timeout_ms,
                "description": m.description,
                "signals": [
                    {
                        "name": s.name,
                        "start_bit": s.start_bit,
                        "bit_length": s.bit_length,
                        "scale": s.scale,
                        "offset": s.offset,
                        "unit": s.unit,
                        "min": s.min_value,
                        "max": s.max_value,
                        "signed": s.signed,
                        "is_bool": s.is_bool,
                        "description": s.description,
                        "enum_map": s.enum_map,
                    }
                    for s in m.signals
                ],
            }
            for m in CAN_MESSAGES
        ],
    }
