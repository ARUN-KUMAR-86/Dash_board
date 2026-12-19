"""CAN Receiver pipeline: decodes RX frames, computes frequency, bus load & timeouts."""

from __future__ import annotations

from collections import deque
import threading
import time
from typing import Dict

from .can_codec import decode_frame
from .can_database import get_message_by_id
from .can_frame import CANFrame
from .can_logger import CANLogger
from .can_transport import CANTransport
from .vehicle_state import VehicleStateManager


class CANReceiver:
    """Subscribes to CANTransport, decodes RX messages, and updates VehicleStateManager."""

    def __init__(
        self,
        transport: CANTransport,
        state_manager: VehicleStateManager,
        logger: CANLogger,
    ) -> None:
        self.transport = transport
        self.state_manager = state_manager
        self.logger = logger
        self._lock = threading.RLock()
        self._rx_times: Dict[int, deque[float]] = {}
        self._bit_events: deque[tuple[float, int]] = deque(maxlen=4000)
        self._last_decoded: Dict[int, dict] = {}
        self.decode_errors = 0
        self.invalid_frame_count = 0
        self.total_rx_decoded = 0
        self.transport.subscribe(self.on_frame)

    def set_transport(self, transport: CANTransport) -> None:
        self.transport.unsubscribe(self.on_frame)
        self.transport = transport
        self.transport.subscribe(self.on_frame)

    def on_frame(self, frame: CANFrame) -> None:
        now = frame.timestamp or time.time()
        msg_def = get_message_by_id(frame.arbitration_id, frame.is_extended_id)
        if msg_def and not frame.message_name:
            frame.message_name = msg_def.name
        if msg_def and frame.ecu in ("UNKNOWN", "SOCKETCAN"):
            frame.ecu = msg_def.ecu

        decoded = {}
        msg_name = None
        if frame.is_error_frame:
            self.decode_errors += 1
        else:
            try:
                msg_name, decoded = decode_frame(frame)
            except Exception:
                self.decode_errors += 1
                decoded = {}

        freq_hz = 0.0
        with self._lock:
            self._bit_events.append((now, frame.estimated_bits()))
            if frame.direction == "RX":
                dq = self._rx_times.setdefault(frame.arbitration_id, deque(maxlen=25))
                dq.append(now)
                if len(dq) >= 2:
                    span = dq[-1] - dq[0]
                    if span > 0:
                        freq_hz = (len(dq) - 1) / span
                if msg_name and decoded:
                    self._last_decoded[frame.arbitration_id] = decoded
                    self.total_rx_decoded += 1
                    # Detect implausible decoded signal values
                    if msg_name == "EngineRPM" and float(decoded.get("engine_rpm", 0)) > 8800:
                        self.invalid_frame_count += 1
            else:
                # For TX frames compute approximate freq from RX window if available
                dq = self._rx_times.get(frame.arbitration_id)
                if dq and len(dq) >= 2:
                    span = dq[-1] - dq[0]
                    if span > 0:
                        freq_hz = (len(dq) - 1) / span

        if frame.direction == "RX" and msg_name and decoded:
            self.state_manager.update_from_decoded_can(msg_name, decoded, rx_time=now)

        self.logger.record(frame, decoded=decoded, freq_hz=freq_hz)

    def bus_metrics(self) -> dict:
        now = time.time()
        window_s = 1.0
        total_bits = 0
        frame_rate = 0
        with self._lock:
            while self._bit_events and (now - self._bit_events[0][0]) > window_s:
                self._bit_events.popleft()
            frame_rate = len(self._bit_events)
            # Divide by 2 because both internal loopback and SocketCAN echo emit TX and RX
            if self.transport.name == "internal" or self.transport.name.startswith("socketcan"):
                frame_rate = frame_rate // 2
            for _, bits in self._bit_events:
                total_bits += bits
            if self.transport.name == "internal" or self.transport.name.startswith("socketcan"):
                total_bits = total_bits // 2
            freqs = {}
            for arb_id, dq in self._rx_times.items():
                if len(dq) >= 2 and (now - dq[-1]) < 2.0:
                    span = dq[-1] - dq[0]
                    freqs[f"0x{arb_id:X}"] = round((len(dq) - 1) / span, 1) if span > 0 else 0.0

        capacity = float(self.transport.baudrate)
        bus_load_pct = min(100.0, (total_bits / capacity) * 100.0) if capacity > 0 else 0.0
        return {
            "transport": self.transport.name,
            "connected": self.transport.is_connected,
            "mode": self.transport.mode,
            "baudrate": self.transport.baudrate,
            "bus_load_pct": round(bus_load_pct, 2),
            "frames_per_sec": frame_rate,
            "total_tx": self.transport.total_tx,
            "total_rx": self.transport.total_rx,
            "tx_errors": self.transport.tx_error_count,
            "rx_errors": self.transport.rx_error_count,
            "decode_errors": self.decode_errors,
            "invalid_frames": self.invalid_frame_count,
            "message_frequencies_hz": freqs,
        }
