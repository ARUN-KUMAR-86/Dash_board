"""Pure bit-level CAN signal encoder and decoder (Intel little-endian)."""

from __future__ import annotations

from typing import Any, Dict

from .can_database import (
    MessageDefinition,
    SignalDefinition,
    MESSAGES_BY_NAME,
    get_message_by_id,
)
from .can_frame import CANFrame, compute_checksum


def _pack_raw(buf: bytearray, start_bit: int, bit_length: int, raw: int) -> None:
    mask = (1 << bit_length) - 1
    val = raw & mask
    for i in range(bit_length):
        bit_pos = start_bit + i
        byte_idx = bit_pos // 8
        bit_idx = bit_pos % 8
        if byte_idx >= len(buf):
            raise ValueError(f"Signal bit position {bit_pos} exceeds payload length {len(buf)}")
        if (val >> i) & 1:
            buf[byte_idx] |= (1 << bit_idx)
        else:
            buf[byte_idx] &= ~(1 << bit_idx)


def _unpack_raw(data: bytes, start_bit: int, bit_length: int, signed: bool) -> int:
    val = 0
    for i in range(bit_length):
        bit_pos = start_bit + i
        byte_idx = bit_pos // 8
        bit_idx = bit_pos % 8
        if byte_idx >= len(data):
            raise ValueError(f"Signal bit position {bit_pos} exceeds payload length {len(data)}")
        if (data[byte_idx] >> bit_idx) & 1:
            val |= (1 << i)
    if signed and bit_length > 0:
        sign_bit = 1 << (bit_length - 1)
        if val & sign_bit:
            val -= (1 << bit_length)
    return val


def encode_signal_value(sig: SignalDefinition, physical_value: Any) -> int:
    """Convert a physical signal value to a clamped integer raw value."""
    if sig.is_bool:
        return 1 if bool(physical_value) else 0
    val = float(physical_value)
    raw = int(round((val - sig.offset) / sig.scale))
    if sig.signed:
        raw_min = -(1 << (sig.bit_length - 1))
        raw_max = (1 << (sig.bit_length - 1)) - 1
    else:
        raw_min = 0
        raw_max = (1 << sig.bit_length) - 1
    return max(raw_min, min(raw_max, raw))


def decode_signal_value(sig: SignalDefinition, raw: int) -> Any:
    """Convert a raw integer value back to its physical engineering value."""
    if sig.is_bool:
        return bool(raw)
    phys = raw * sig.scale + sig.offset
    if sig.scale == 1.0 and sig.offset == 0.0 and sig.enum_map is not None:
        return int(round(phys))
    return round(phys, 4)


def encode_message(
    msg_def: MessageDefinition,
    values: Dict[str, Any],
    is_extended: bool = False,
    is_fd: bool = False,
    sequence: int = 0,
    corrupt_bytes: bytes | None = None,
) -> CANFrame:
    """Encode a dict of signal values into a CANFrame."""
    payload_len = 12 if is_fd else msg_def.dlc
    buf = bytearray(payload_len)

    if corrupt_bytes is not None:
        raw_corrupt = bytes(corrupt_bytes)[:payload_len]
        buf[: len(raw_corrupt)] = raw_corrupt
    else:
        for sig in msg_def.signals:
            if sig.name in values:
                raw = encode_signal_value(sig, values[sig.name])
                _pack_raw(buf, sig.start_bit, sig.bit_length, raw)
        if is_fd:
            # Put sequence counter + integrity checksum into extended FD bytes 8..11
            buf[8] = sequence & 0xFF
            buf[9] = compute_checksum(bytes(buf[:9]))
            buf[10] = 0xFD
            buf[11] = msg_def.dlc & 0xFF

    arb_id = msg_def.extended_id if is_extended else msg_def.standard_id
    return CANFrame(
        arbitration_id=arb_id,
        data=bytes(buf),
        dlc=payload_len,
        is_extended_id=is_extended,
        is_fd=is_fd,
        bitrate_switch=is_fd,
        ecu=msg_def.ecu,
        direction="TX",
        message_name=msg_def.name,
        sequence=sequence,
    )


def encode_message_by_name(
    name: str,
    values: Dict[str, Any],
    is_extended: bool = False,
    is_fd: bool = False,
    sequence: int = 0,
) -> CANFrame:
    if name not in MESSAGES_BY_NAME:
        raise KeyError(f"Unknown CAN message definition: {name}")
    return encode_message(
        MESSAGES_BY_NAME[name],
        values,
        is_extended=is_extended,
        is_fd=is_fd,
        sequence=sequence,
    )


def decode_frame(frame: CANFrame) -> tuple[str | None, Dict[str, Any]]:
    """Decode a CANFrame into (message_name, decoded_signals_dict)."""
    msg_def = get_message_by_id(frame.arbitration_id, frame.is_extended_id)
    if msg_def is None:
        return None, {}
    if frame.is_error_frame or len(frame.data) < msg_def.dlc:
        return msg_def.name, {}

    decoded: Dict[str, Any] = {}
    for sig in msg_def.signals:
        raw = _unpack_raw(frame.data, sig.start_bit, sig.bit_length, sig.signed)
        val = decode_signal_value(sig, raw)
        decoded[sig.name] = val
        if sig.enum_map is not None:
            decoded[f"{sig.name}_label"] = sig.enum_map.get(int(val), f"UNK({val})")
    return msg_def.name, decoded


def format_decoded_summary(decoded: Dict[str, Any]) -> str:
    """Short human-readable summary of decoded signals for monitoring tables."""
    parts = []
    skip_keys = {k for k in decoded if k.endswith("_label")}
    for k, v in decoded.items():
        if k in skip_keys:
            continue
        label_key = f"{k}_label"
        if label_key in decoded:
            parts.append(f"{k}={decoded[label_key]}")
        elif isinstance(v, bool):
            parts.append(f"{k}={'1' if v else '0'}")
        elif isinstance(v, float):
            parts.append(f"{k}={v:.2f}".rstrip("0").rstrip("."))
        else:
            parts.append(f"{k}={v}")
    return ", ".join(parts[:4])
