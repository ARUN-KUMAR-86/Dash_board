"""Tests for CAN signal encoding, decoding, scaling, and enum mapping."""

import pytest

from backend.can_codec import (
    decode_frame,
    encode_message_by_name,
    encode_signal_value,
    decode_signal_value,
)
from backend.can_database import MESSAGES_BY_NAME, SignalDefinition


def test_vehicle_speed_roundtrip_scaling():
    frame = encode_message_by_name(
        "VehicleSpeed",
        {
            "vehicle_speed": 142.35,
            "wheel_speed_fl": 141.9,
            "wheel_speed_fr": 142.8,
            "abs_active": True,
            "traction_control": False,
        },
    )
    assert frame.arbitration_id == 0x100
    assert frame.dlc == 8
    name, decoded = decode_frame(frame)
    assert name == "VehicleSpeed"
    assert abs(decoded["vehicle_speed"] - 142.35) < 0.02
    assert abs(decoded["wheel_speed_fl"] - 141.9) < 0.02
    assert abs(decoded["wheel_speed_fr"] - 142.8) < 0.02
    assert decoded["abs_active"] is True
    assert decoded["traction_control"] is False


def test_engine_rpm_roundtrip_and_clamping():
    frame = encode_message_by_name(
        "EngineRPM",
        {
            "engine_rpm": 6425.5,
            "throttle_pos": 78.5,
            "engine_load": 91.0,
            "torque_nm": 312.4,
        },
    )
    assert frame.arbitration_id == 0x101
    name, decoded = decode_frame(frame)
    assert name == "EngineRPM"
    assert abs(decoded["engine_rpm"] - 6425.5) < 0.5
    assert abs(decoded["throttle_pos"] - 78.5) < 0.5
    assert abs(decoded["engine_load"] - 91.0) < 0.5
    assert abs(decoded["torque_nm"] - 312.4) < 0.2


def test_signed_and_offset_signals():
    # Signed steering angle
    frame = encode_message_by_name(
        "BrakeStatus",
        {
            "brake_pedal_pct": 65.0,
            "brake_active": True,
            "parking_brake": False,
            "brake_warning": False,
            "steering_angle_deg": -245.5,
            "brake_pressure_bar": 94.25,
        },
    )
    _, decoded = decode_frame(frame)
    assert abs(decoded["steering_angle_deg"] - (-245.5)) < 0.2
    assert abs(decoded["brake_pedal_pct"] - 65.0) < 0.6
    assert decoded["brake_active"] is True

    # Negative coolant & ambient temperature (offset -40)
    tframe = encode_message_by_name(
        "CoolantTemp",
        {
            "coolant_temp_c": 94.0,
            "oil_temp_c": 102.0,
            "outside_temp_c": -12.0,
            "coolant_warning": False,
        },
    )
    _, tdec = decode_frame(tframe)
    assert tdec["coolant_temp_c"] == 94.0
    assert tdec["oil_temp_c"] == 102.0
    assert tdec["outside_temp_c"] == -12.0


def test_extended_29bit_and_can_fd_roundtrip():
    frame = encode_message_by_name(
        "BatteryVoltage",
        {
            "battery_voltage_v": 13.872,
            "battery_soc_pct": 88.5,
            "battery_temp_c": 31.0,
            "charging_active": True,
            "low_voltage_warning": False,
            "battery_current_a": -18.4,
        },
        is_extended=True,
        is_fd=True,
        sequence=42,
    )
    assert frame.is_extended_id is True
    assert frame.is_fd is True
    assert frame.dlc == 12
    assert frame.arbitration_id == MESSAGES_BY_NAME["BatteryVoltage"].extended_id
    name, decoded = decode_frame(frame)
    assert name == "BatteryVoltage"
    assert abs(decoded["battery_voltage_v"] - 13.872) < 0.002
    assert abs(decoded["battery_current_a"] - (-18.4)) < 0.2
    assert decoded["charging_active"] is True


def test_enum_mapping_for_gear_and_ignition():
    gframe = encode_message_by_name("GearPosition", {"gear_position": 3, "drive_gear": 4, "trans_status": 1, "trans_temp_c": 82})
    _, gdec = decode_frame(gframe)
    assert gdec["gear_position"] == 3
    assert gdec["gear_position_label"] == "D"
    assert gdec["drive_gear"] == 4
    assert gdec["trans_status_label"] == "SHIFTING"


def test_signal_scaling_clamps_out_of_range():
    sig = SignalDefinition("test_u8", 0, 8, scale=0.5, offset=0.0)
    assert encode_signal_value(sig, 500.0) == 255
    assert encode_signal_value(sig, -10.0) == 0
    assert decode_signal_value(sig, 200) == 100.0
