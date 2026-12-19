"""FastAPI + WebSocket backend for the Automotive Digital Instrument Cluster."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import os
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .can_frame import CANMode
from .simulation_engine import AutomotiveSimulationEngine

TRANSPORT_DEFAULT = os.getenv("CAN_TRANSPORT", "internal")
CHANNEL_DEFAULT = os.getenv("CAN_CHANNEL", "vcan0")
BAUD_DEFAULT = int(os.getenv("CAN_BAUDRATE", "500000"))
MODE_DEFAULT: CANMode = os.getenv("CAN_MODE", "CAN_2_0A")  # type: ignore[assignment]

engine = AutomotiveSimulationEngine(
    transport_type=TRANSPORT_DEFAULT,
    channel=CHANNEL_DEFAULT,
    baudrate=BAUD_DEFAULT,
    mode=MODE_DEFAULT,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    engine.start()
    yield
    engine.stop()


app = FastAPI(
    title="Automotive Digital Instrument Cluster & Virtual CAN Simulator",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class BusConfigRequest(BaseModel):
    transport: Optional[str] = None
    channel: str = "vcan0"
    baudrate: Optional[int] = None
    mode: Optional[CANMode] = None


class ECUToggleRequest(BaseModel):
    enabled: bool


class FaultRequest(BaseModel):
    name: str
    value: Any
    ecu: Optional[str] = None


class LoggerPauseRequest(BaseModel):
    paused: bool


class RawTxRequest(BaseModel):
    can_id: str | int
    data_hex: str
    is_extended: bool = False
    is_fd: bool = False
    override_ecu: bool = False


class SignalTxRequest(BaseModel):
    message_name: str
    signals: Dict[str, Any]
    is_extended: Optional[bool] = None
    is_fd: Optional[bool] = None
    override_ecu: bool = True
    cyclic: bool = True
    period_ms: int = 50


class TxJobRequest(BaseModel):
    label: str = "Custom Frame"
    can_id: str | int
    data_hex: str
    period_ms: int = 100
    is_extended: bool = False
    is_fd: bool = False
    override_ecu: bool = False


class TxJobToggleRequest(BaseModel):
    enabled: bool


class OverrideRequest(BaseModel):
    message_name: str
    paused: bool


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "running": engine.running,
        "transport": engine.transport.name,
        "connected": engine.transport.is_connected,
        "mode": engine.transport.mode,
        "baudrate": engine.transport.baudrate,
    }


@app.get("/api/telemetry")
def get_telemetry(frames: int = Query(80, ge=0, le=500)) -> dict:
    return engine.full_telemetry(frame_limit=frames)


@app.get("/api/database")
def get_database() -> dict:
    return engine.database_dict()


@app.post("/api/controls")
def update_controls(payload: Dict[str, Any]) -> dict:
    try:
        controls = engine.apply_controls(payload)
        return {"ok": True, "controls": controls}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/bus/config")
def configure_bus(req: BusConfigRequest) -> dict:
    try:
        cfg = engine.reconfigure_bus(
            transport_type=req.transport,
            channel=req.channel,
            baudrate=req.baudrate,
            mode=req.mode,
        )
        return {"ok": True, **cfg}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/ecus/{ecu_id}")
def toggle_ecu(ecu_id: str, req: ECUToggleRequest) -> dict:
    try:
        engine.ecu_network.set_ecu_enabled(ecu_id.upper(), req.enabled)
        return {"ok": True, "ecus": engine.ecu_network.snapshot()}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/diagnostics/fault")
def set_fault(req: FaultRequest) -> dict:
    try:
        engine.diagnostics.set_fault_flag(req.name, req.value, ecu=req.ecu)
        return {"ok": True, "diagnostics": engine.diagnostics.snapshot()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/diagnostics/clear")
def clear_faults() -> dict:
    engine.diagnostics.clear_all_faults()
    engine.transport.set_disconnected(False)
    return {"ok": True, "diagnostics": engine.diagnostics.snapshot()}


@app.get("/api/logs")
def get_logs(
    limit: int = Query(250, ge=1, le=3000),
    can_id: Optional[str] = None,
    ecu: Optional[str] = None,
    direction: Optional[str] = None,
    search: Optional[str] = None,
) -> dict:
    items = engine.logger.query(limit=limit, can_id=can_id, ecu=ecu, direction=direction, search=search)
    return {"items": items, "stats": engine.logger.stats()}


@app.post("/api/logs/pause")
def set_logger_pause(req: LoggerPauseRequest) -> dict:
    engine.logger.paused = req.paused
    return {"ok": True, "stats": engine.logger.stats()}


@app.post("/api/logs/clear")
def clear_logs() -> dict:
    engine.logger.clear()
    return {"ok": True, "stats": engine.logger.stats()}


@app.post("/api/tx/frame")
def tx_raw_frame(req: RawTxRequest) -> dict:
    try:
        frame = engine.send_raw_frame(
            can_id=req.can_id,
            data_hex=req.data_hex,
            is_extended=req.is_extended,
            is_fd=req.is_fd,
            override_ecu=req.override_ecu,
        )
        return {"ok": True, "frame": frame, "tx_studio": engine.tx_studio_snapshot()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/tx/signal")
def tx_signal_message(req: SignalTxRequest) -> dict:
    try:
        frame = engine.send_signal_message(
            message_name=req.message_name,
            signals=req.signals,
            is_extended=req.is_extended,
            is_fd=req.is_fd,
            override_ecu=req.override_ecu,
            cyclic=req.cyclic,
            period_ms=req.period_ms,
        )
        return {"ok": True, "frame": frame, "tx_studio": engine.tx_studio_snapshot()}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tx/jobs")
def get_tx_jobs() -> dict:
    return engine.tx_studio_snapshot()


@app.post("/api/tx/jobs")
def add_tx_job(req: TxJobRequest) -> dict:
    try:
        job = engine.upsert_tx_job(
            label=req.label,
            can_id=req.can_id,
            data_hex=req.data_hex,
            period_ms=req.period_ms,
            is_extended=req.is_extended,
            is_fd=req.is_fd,
            override_ecu=req.override_ecu,
        )
        return {"ok": True, "job": job, "tx_studio": engine.tx_studio_snapshot()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/tx/jobs/{job_id}/toggle")
def toggle_tx_job(job_id: str, req: TxJobToggleRequest) -> dict:
    try:
        job = engine.toggle_tx_job(job_id, req.enabled)
        return {"ok": True, "job": job, "tx_studio": engine.tx_studio_snapshot()}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.delete("/api/tx/jobs/{job_id}")
def delete_tx_job(job_id: str) -> dict:
    engine.delete_tx_job(job_id)
    return {"ok": True, "tx_studio": engine.tx_studio_snapshot()}


@app.post("/api/tx/override")
def set_tx_override(req: OverrideRequest) -> dict:
    suppressed = engine.set_message_override(req.message_name, req.paused)
    return {"ok": True, "suppressed_messages": suppressed, "tx_studio": engine.tx_studio_snapshot()}


@app.post("/api/tx/override/clear")
def clear_tx_overrides() -> dict:
    engine.clear_all_overrides()
    return {"ok": True, "tx_studio": engine.tx_studio_snapshot()}


@app.get("/api/logs/export")
def export_logs_csv(
    can_id: Optional[str] = None,
    ecu: Optional[str] = None,
    direction: Optional[str] = None,
    search: Optional[str] = None,
) -> PlainTextResponse:
    csv_data = engine.logger.export_csv(can_id=can_id, ecu=ecu, direction=direction, search=search)
    return PlainTextResponse(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="can_bus_log.csv"'},
    )


@app.websocket("/ws/telemetry")
async def telemetry_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            payload = engine.full_telemetry(frame_limit=60)
            await websocket.send_json(payload)
            await asyncio.sleep(0.05)  # 20 Hz crisp UI telemetry stream
    except WebSocketDisconnect:
        return
    except Exception:
        return


# Serve built React frontend if dist exists
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        index_file = FRONTEND_DIST / "index.html"
        if index_file.exists():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend build not found")
