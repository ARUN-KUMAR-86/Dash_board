"""CAN frame model, validation, and bit-time estimation utilities."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal
import time

CANMode = Literal["CAN_2_0A", "CAN_2_0B", "CAN_FD"]
Direction = Literal["TX", "RX"]

VALID_BAUD_RATES = (125_000, 250_000, 500_000, 1_000_000)
VALID_FD_LENGTHS = (0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64)
MAX_STD_ID = 0x7FF        # 11-bit (CAN 2.0A)
MAX_EXT_ID = 0x1FFFFFFF   # 29-bit (CAN 2.0B / J1939)


def validate_can_id(arbitration_id: int, is_extended_id: bool) -> None:
    """Validate CAN arbitration ID against 11-bit or 29-bit bounds."""
    if not isinstance(arbitration_id, int) or isinstance(arbitration_id, bool):
        raise ValueError(f"CAN ID must be an integer, got {type(arbitration_id).__name__}")
    if arbitration_id < 0:
        raise ValueError(f"CAN ID cannot be negative: {arbitration_id}")
    if is_extended_id:
        if arbitration_id > MAX_EXT_ID:
            raise ValueError(
                f"Extended 29-bit CAN ID out of range: 0x{arbitration_id:X} (max 0x{MAX_EXT_ID:X})"
            )
    else:
        if arbitration_id > MAX_STD_ID:
            raise ValueError(
                f"Standard 11-bit CAN ID out of range: 0x{arbitration_id:X} (max 0x{MAX_STD_ID:X})"
            )


def validate_dlc(length: int, is_fd: bool) -> None:
    """Validate payload byte length (DLC) for Classical CAN or CAN FD."""
    if not isinstance(length, int) or isinstance(length, bool):
        raise ValueError(f"DLC must be an integer, got {type(length).__name__}")
    if is_fd:
        if length not in VALID_FD_LENGTHS:
            raise ValueError(f"Invalid CAN FD payload length: {length}. Valid: {VALID_FD_LENGTHS}")
    else:
        if not (0 <= length <= 8):
            raise ValueError(f"Invalid Classical CAN DLC: {length}. Must be 0..8")


def bytes_to_fd_dlc_code(length: int) -> int:
    """Convert byte length to 4-bit CAN FD DLC code (0..15)."""
    mapping = {
        0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8,
        12: 9, 16: 10, 20: 11, 24: 12, 32: 13, 48: 14, 64: 15,
    }
    if length not in mapping:
        raise ValueError(f"Unsupported CAN FD payload length: {length}")
    return mapping[length]


def compute_checksum(data: bytes) -> int:
    """Simple XOR-based rolling checksum over bytes (for frame integrity demo)."""
    chk = 0
    for b in data:
        chk ^= b
    return chk & 0xFF


@dataclass(slots=True)
class CANFrame:
    """Represents a Classical CAN (2.0A/2.0B) or CAN FD frame."""

    arbitration_id: int
    data: bytes
    dlc: int | None = None
    is_extended_id: bool = False
    is_fd: bool = False
    bitrate_switch: bool = False
    is_error_frame: bool = False
    timestamp: float = field(default_factory=time.time)
    ecu: str = "UNKNOWN"
    direction: Direction = "TX"
    message_name: str = ""
    sequence: int = 0

    def __post_init__(self) -> None:
        if isinstance(self.data, (bytearray, list, tuple)):
            self.data = bytes(self.data)
        if not isinstance(self.data, bytes):
            raise TypeError(f"Frame data must be bytes-like, got {type(self.data).__name__}")
        if self.dlc is None:
            self.dlc = len(self.data)
        if not self.is_error_frame:
            validate_can_id(self.arbitration_id, self.is_extended_id)
            validate_dlc(self.dlc, self.is_fd)
            if len(self.data) != self.dlc:
                raise ValueError(
                    f"Data length ({len(self.data)}) does not match DLC ({self.dlc})"
                )

    @property
    def id_hex(self) -> str:
        width = 8 if self.is_extended_id else 3
        return f"0x{self.arbitration_id:0{width}X}"

    @property
    def data_hex_bytes(self) -> list[str]:
        return [f"{b:02X}" for b in self.data]

    @property
    def data_hex(self) -> str:
        return " ".join(self.data_hex_bytes)

    def estimated_bits(self) -> int:
        """Approximate total wire bits including bit-stuffing & interframe space."""
        if not self.is_fd:
            # Classical CAN: SOF(1)+ID(11/29)+RTR/IDE/r0/DLC+DATA+CRC(15)+DEL+ACK+DEL+EOF(7)+IFS(3)
            overhead = 64 if self.is_extended_id else 47
            raw = overhead + self.dlc * 8
            # Average worst-case realistic stuffing factor (~1.15)
            return int(round(raw * 1.15))
        # CAN FD: larger header + CRC17/21 + optional BRS
        crc_bits = 21 if self.dlc > 16 else 17
        arb_bits = 39 if self.is_extended_id else 21
        data_bits = self.dlc * 8
        if self.bitrate_switch:
            # Nominal phase + 4x faster data phase normalized to nominal bit-time
            return int(round((arb_bits + 12) * 1.15 + ((data_bits + crc_bits) * 1.15) / 4.0))
        return int(round((arb_bits + 12 + data_bits + crc_bits) * 1.15))

    def to_dict(self, decoded: dict | None = None, freq_hz: float = 0.0) -> dict:
        return {
            "timestamp": self.timestamp,
            "can_id": self.arbitration_id,
            "id_hex": self.id_hex,
            "is_extended": self.is_extended_id,
            "is_fd": self.is_fd,
            "is_error": self.is_error_frame,
            "dlc": self.dlc,
            "data": self.data_hex,
            "data_bytes": self.data_hex_bytes,
            "ecu": self.ecu,
            "message_name": self.message_name,
            "direction": self.direction,
            "decoded": decoded or {},
            "freq_hz": round(freq_hz, 2),
            "sequence": self.sequence,
        }
