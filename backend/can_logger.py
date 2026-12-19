"""Thread-safe CAN message logger with filtering, search, and CSV export."""

from __future__ import annotations

from collections import deque
import csv
import io
import threading
from typing import List, Optional

from .can_codec import format_decoded_summary
from .can_frame import CANFrame


class CANLogger:
    """Stores recent CAN frames for live monitoring, logging, search, and CSV export."""

    def __init__(self, max_entries: int = 2500) -> None:
        self._buffer: deque[dict] = deque(maxlen=max_entries)
        self._lock = threading.RLock()
        self.paused = False
        self.total_logged = 0

    def record(self, frame: CANFrame, decoded: dict | None = None, freq_hz: float = 0.0) -> dict | None:
        if self.paused:
            return None
        entry = frame.to_dict(decoded=decoded, freq_hz=freq_hz)
        entry["decoded_summary"] = format_decoded_summary(decoded or {})
        with self._lock:
            self._buffer.append(entry)
            self.total_logged += 1
        return entry

    def query(
        self,
        limit: int = 200,
        can_id: Optional[str] = None,
        ecu: Optional[str] = None,
        direction: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[dict]:
        with self._lock:
            items = list(self._buffer)

        if can_id:
            cid_norm = can_id.strip().lower()
            items = [x for x in items if cid_norm in x["id_hex"].lower()]
        if ecu and ecu.upper() != "ALL":
            ecu_norm = ecu.strip().upper()
            items = [x for x in items if x["ecu"].upper() == ecu_norm]
        if direction and direction.upper() != "ALL":
            dir_norm = direction.strip().upper()
            items = [x for x in items if x["direction"].upper() == dir_norm]
        if search:
            q = search.strip().lower()
            items = [
                x for x in items
                if q in x["id_hex"].lower()
                or q in x["ecu"].lower()
                or q in x["message_name"].lower()
                or q in x["data"].lower()
                or q in x.get("decoded_summary", "").lower()
            ]
        if limit > 0:
            return items[-limit:]
        return items

    def export_csv(
        self,
        can_id: Optional[str] = None,
        ecu: Optional[str] = None,
        direction: Optional[str] = None,
        search: Optional[str] = None,
    ) -> str:
        rows = self.query(limit=0, can_id=can_id, ecu=ecu, direction=direction, search=search)
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "Timestamp",
            "CAN ID",
            "Format",
            "DLC",
            "Data",
            "ECU",
            "Message",
            "Direction",
            "Frequency (Hz)",
            "Decoded Signal",
        ])
        for r in rows:
            fmt = "CAN-FD" if r["is_fd"] else ("EXT-29" if r["is_extended"] else "STD-11")
            writer.writerow([
                f"{r['timestamp']:.6f}",
                r["id_hex"],
                fmt,
                r["dlc"],
                r["data"],
                r["ecu"],
                r["message_name"],
                r["direction"],
                f"{r['freq_hz']:.1f}",
                r.get("decoded_summary", ""),
            ])
        return output.getvalue()

    def clear(self) -> None:
        with self._lock:
            self._buffer.clear()

    def stats(self) -> dict:
        with self._lock:
            return {
                "buffered": len(self._buffer),
                "capacity": self._buffer.maxlen,
                "total_logged": self.total_logged,
                "paused": self.paused,
            }
