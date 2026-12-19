"""CAN bus transport layer: Internal software bus and optional Linux SocketCAN (vcan0)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections import deque
import threading
import time
from typing import Callable, List, Optional

from .can_frame import CANFrame, CANMode, VALID_BAUD_RATES

FrameCallback = Callable[[CANFrame], None]


class CANTransport(ABC):
    """Abstract CAN bus transport."""

    def __init__(self, baudrate: int = 500_000, mode: CANMode = "CAN_2_0A") -> None:
        if baudrate not in VALID_BAUD_RATES:
            raise ValueError(f"Unsupported baud rate: {baudrate}. Choose from {VALID_BAUD_RATES}")
        self.baudrate = baudrate
        self.mode: CANMode = mode
        self.bus_disconnected = False
        self.tx_error_count = 0
        self.rx_error_count = 0
        self.total_tx = 0
        self.total_rx = 0
        self._listeners: List[FrameCallback] = []
        self._lock = threading.RLock()

    @property
    @abstractmethod
    def name(self) -> str:
        ...

    @property
    @abstractmethod
    def is_connected(self) -> bool:
        ...

    def subscribe(self, callback: FrameCallback) -> None:
        with self._lock:
            if callback not in self._listeners:
                self._listeners.append(callback)

    def unsubscribe(self, callback: FrameCallback) -> None:
        with self._lock:
            if callback in self._listeners:
                self._listeners.remove(callback)

    def _dispatch_rx(self, frame: CANFrame) -> None:
        with self._lock:
            listeners = list(self._listeners)
            self.total_rx += 1
        for cb in listeners:
            try:
                cb(frame)
            except Exception:
                with self._lock:
                    self.rx_error_count += 1

    def set_baudrate(self, baudrate: int) -> None:
        if baudrate not in VALID_BAUD_RATES:
            raise ValueError(f"Unsupported baud rate: {baudrate}. Choose from {VALID_BAUD_RATES}")
        self.baudrate = baudrate

    def set_mode(self, mode: CANMode) -> None:
        if mode not in ("CAN_2_0A", "CAN_2_0B", "CAN_FD"):
            raise ValueError(f"Unsupported CAN mode: {mode}")
        self.mode = mode

    def set_disconnected(self, disconnected: bool) -> None:
        self.bus_disconnected = bool(disconnected)

    @abstractmethod
    def send(self, frame: CANFrame) -> bool:
        ...

    @abstractmethod
    def shutdown(self) -> None:
        ...


class InternalSoftwareCANBus(CANTransport):
    """In-process virtual CAN bus with priority-ordered queue & optional SocketCAN mirroring."""

    def __init__(self, baudrate: int = 500_000, mode: CANMode = "CAN_2_0A", max_queue: int = 2000) -> None:
        super().__init__(baudrate=baudrate, mode=mode)
        self._rx_queue: deque[CANFrame] = deque(maxlen=max_queue)
        self._running = True
        self._seq = 0

    @property
    def name(self) -> str:
        return "internal"

    @property
    def is_connected(self) -> bool:
        return self._running and not self.bus_disconnected

    def send(self, frame: CANFrame) -> bool:
        if not self._running:
            return False
        if self.bus_disconnected:
            with self._lock:
                self.tx_error_count += 1
            return False
        with self._lock:
            self._seq += 1
            self.total_tx += 1
            tx_frame = CANFrame(
                arbitration_id=frame.arbitration_id,
                data=frame.data,
                dlc=frame.dlc,
                is_extended_id=frame.is_extended_id,
                is_fd=frame.is_fd,
                bitrate_switch=frame.bitrate_switch,
                is_error_frame=frame.is_error_frame,
                timestamp=frame.timestamp,
                ecu=frame.ecu,
                direction="TX",
                message_name=frame.message_name,
                sequence=self._seq,
            )
            rx_frame = CANFrame(
                arbitration_id=frame.arbitration_id,
                data=frame.data,
                dlc=frame.dlc,
                is_extended_id=frame.is_extended_id,
                is_fd=frame.is_fd,
                bitrate_switch=frame.bitrate_switch,
                is_error_frame=frame.is_error_frame,
                timestamp=time.time(),
                ecu=frame.ecu,
                direction="RX",
                message_name=frame.message_name,
                sequence=self._seq,
            )
            self._rx_queue.append(rx_frame)
        # Notify listeners with TX frame (for logger) and RX frame (for decoder)
        with self._lock:
            listeners = list(self._listeners)
        for cb in listeners:
            try:
                cb(tx_frame)
            except Exception:
                with self._lock:
                    self.tx_error_count += 1
        self._dispatch_rx(rx_frame)
        return True

    def pop_rx(self) -> Optional[CANFrame]:
        with self._lock:
            if not self._rx_queue:
                return None
            return self._rx_queue.popleft()

    def shutdown(self) -> None:
        self._running = False


class SocketCANTransport(CANTransport):
    """Linux SocketCAN transport (e.g., vcan0) powered by python-can."""

    def __init__(
        self,
        channel: str = "vcan0",
        baudrate: int = 500_000,
        mode: CANMode = "CAN_2_0A",
    ) -> None:
        super().__init__(baudrate=baudrate, mode=mode)
        self.channel = channel
        self._bus = None
        self._rx_thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._seq = 0
        self._open_bus()

    def _open_bus(self) -> None:
        import can  # python-can

        self._bus = can.interface.Bus(
            channel=self.channel,
            interface="socketcan",
            fd=(self.mode == "CAN_FD"),
            receive_own_messages=True,
        )
        self._stop_event.clear()
        self._rx_thread = threading.Thread(target=self._rx_loop, daemon=True, name="socketcan-rx")
        self._rx_thread.start()

    def set_mode(self, mode: CANMode) -> None:
        prev_fd = self.mode == "CAN_FD"
        super().set_mode(mode)
        if (self.mode == "CAN_FD") != prev_fd:
            self.shutdown()
            self._open_bus()

    @property
    def name(self) -> str:
        return f"socketcan:{self.channel}"

    @property
    def is_connected(self) -> bool:
        return self._bus is not None and not self.bus_disconnected

    def send(self, frame: CANFrame) -> bool:
        if self._bus is None or self.bus_disconnected:
            with self._lock:
                self.tx_error_count += 1
            return False
        import can

        try:
            with self._lock:
                self._seq += 1
                self.total_tx += 1
                seq = self._seq
            msg = can.Message(
                arbitration_id=frame.arbitration_id,
                data=frame.data,
                is_extended_id=frame.is_extended_id,
                is_fd=frame.is_fd,
                bitrate_switch=frame.bitrate_switch,
            )
            self._bus.send(msg)
            # Emit local TX notification for monitoring
            tx_copy = CANFrame(
                arbitration_id=frame.arbitration_id,
                data=frame.data,
                dlc=frame.dlc,
                is_extended_id=frame.is_extended_id,
                is_fd=frame.is_fd,
                bitrate_switch=frame.bitrate_switch,
                timestamp=frame.timestamp,
                ecu=frame.ecu,
                direction="TX",
                message_name=frame.message_name,
                sequence=seq,
            )
            with self._lock:
                listeners = list(self._listeners)
            for cb in listeners:
                try:
                    cb(tx_copy)
                except Exception:
                    pass
            return True
        except Exception:
            with self._lock:
                self.tx_error_count += 1
            return False

    def _rx_loop(self) -> None:
        while not self._stop_event.is_set() and self._bus is not None:
            try:
                msg = self._bus.recv(timeout=0.05)
                if msg is None or self.bus_disconnected:
                    continue
                rx_frame = CANFrame(
                    arbitration_id=msg.arbitration_id,
                    data=bytes(msg.data),
                    dlc=len(msg.data),
                    is_extended_id=bool(msg.is_extended_id),
                    is_fd=bool(getattr(msg, "is_fd", False)),
                    bitrate_switch=bool(getattr(msg, "bitrate_switch", False)),
                    is_error_frame=bool(msg.is_error_frame),
                    timestamp=msg.timestamp or time.time(),
                    ecu="SOCKETCAN",
                    direction="RX",
                )
                self._dispatch_rx(rx_frame)
            except Exception:
                with self._lock:
                    self.rx_error_count += 1
                time.sleep(0.05)

    def shutdown(self) -> None:
        self._stop_event.set()
        if self._rx_thread and self._rx_thread.is_alive():
            self._rx_thread.join(timeout=0.5)
        if self._bus is not None:
            try:
                self._bus.shutdown()
            except Exception:
                pass
            self._bus = None


def create_transport(
    transport_type: str = "internal",
    channel: str = "vcan0",
    baudrate: int = 500_000,
    mode: CANMode = "CAN_2_0A",
) -> tuple[CANTransport, Optional[str]]:
    """Create requested transport, falling back to internal bus if SocketCAN is unavailable."""
    if transport_type.lower() == "socketcan":
        try:
            return SocketCANTransport(channel=channel, baudrate=baudrate, mode=mode), None
        except Exception as exc:
            fallback = InternalSoftwareCANBus(baudrate=baudrate, mode=mode)
            return fallback, f"SocketCAN '{channel}' unavailable ({exc}); using internal virtual bus."
    return InternalSoftwareCANBus(baudrate=baudrate, mode=mode), None
