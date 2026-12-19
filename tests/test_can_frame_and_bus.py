"""Tests for CAN ID validation, DLC validation, frame formatting, and bus transport."""

import pytest

from backend.can_frame import CANFrame, validate_can_id, validate_dlc
from backend.can_transport import InternalSoftwareCANBus


def test_can_id_validation():
    validate_can_id(0x000, is_extended_id=False)
    validate_can_id(0x7FF, is_extended_id=False)
    with pytest.raises(ValueError):
        validate_can_id(0x800, is_extended_id=False)
    with pytest.raises(ValueError):
        validate_can_id(-1, is_extended_id=False)

    validate_can_id(0x18FEF100, is_extended_id=True)
    validate_can_id(0x1FFFFFFF, is_extended_id=True)
    with pytest.raises(ValueError):
        validate_can_id(0x20000000, is_extended_id=True)


def test_dlc_validation():
    for d in range(0, 9):
        validate_dlc(d, is_fd=False)
    with pytest.raises(ValueError):
        validate_dlc(9, is_fd=False)
    with pytest.raises(ValueError):
        validate_dlc(-1, is_fd=False)

    for fd_len in (0, 8, 12, 16, 20, 24, 32, 48, 64):
        validate_dlc(fd_len, is_fd=True)
    with pytest.raises(ValueError):
        validate_dlc(10, is_fd=True)
    with pytest.raises(ValueError):
        validate_dlc(100, is_fd=True)


def test_frame_data_dlc_mismatch_rejected():
    with pytest.raises(ValueError):
        CANFrame(arbitration_id=0x100, data=b"\x01\x02", dlc=8)


def test_internal_bus_transmit_receive_and_disconnect():
    bus = InternalSoftwareCANBus(baudrate=500_000, mode="CAN_2_0A")
    received = []
    bus.subscribe(lambda f: received.append(f))

    f = CANFrame(arbitration_id=0x100, data=b"\x01\x02\x03\x04\x05\x06\x07\x08", ecu="ABS")
    assert bus.send(f) is True
    assert bus.total_tx == 1
    assert bus.total_rx == 1
    assert any(r.direction == "RX" for r in received)
    assert any(r.direction == "TX" for r in received)

    bus.set_disconnected(True)
    assert bus.is_connected is False
    assert bus.send(f) is False
    assert bus.tx_error_count == 1
    bus.shutdown()
