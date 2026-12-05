from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import settings
from .evaluator import run_evaluation_suite
from .healer import SelfHealingOrchestrator
from .models import ChaosType

orchestrator = SelfHealingOrchestrator()
_ws_clients: set[WebSocket] = set()


def _build_snapshot() -> dict:
    incidents_sorted = sorted(
        orchestrator.incidents.values(),
        key=lambda i: i.created_at,
        reverse=True,
    )
    return {
        "services": [s.model_dump() for s in orchestrator.simulator.services.values()],
        "logs": [l.model_dump() for l in orchestrator.simulator.get_recent_logs(limit=45)],
        "incidents": [i.model_dump() for i in incidents_sorted[:25]],
        "predictive_warnings": [w.model_dump() for w in orchestrator.predictive_warnings],
        "analytics": orchestrator.get_analytics().model_dump(),
        "audit_logs": [a.model_dump() for a in orchestrator.memory.list_audits(limit=30)],
        "memory": orchestrator.memory.list_memory(limit=15),
    }


async def _broadcast_snapshot() -> None:
    if not _ws_clients:
        return
    payload = _build_snapshot()
    dead: list[WebSocket] = []
    for ws in list(_ws_clients):
        try:
            await ws.send_json(payload)
        except Exception:
            dead.append(ws)
    for ws in dead:
        _ws_clients.discard(ws)


async def _telemetry_loop() -> None:
    while True:
        try:
            await orchestrator.step_cycle()
            await _broadcast_snapshot()
        except Exception:
            pass
        await asyncio.sleep(settings.telemetry_interval_sec)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_telemetry_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title="Sentinel AI — Autonomous Resilience Engine",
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


class ChaosRequest(BaseModel):
    chaos_type: ChaosType
    target_service: str | None = None


class ApproveRequest(BaseModel):
    action_index: int = 0


class ModeRequest(BaseModel):
    mode: str


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "sentinel-ai",
        "ai_mode": "live-gemini" if orchestrator.investigator.is_live_gemini else "local-fallback",
        "operation_mode": orchestrator.operation_mode,
    }


@app.get("/api/state")
async def get_state():
    return _build_snapshot()


@app.post("/api/chaos/inject")
async def inject_chaos(req: ChaosRequest):
    res = await orchestrator.inject_chaos(req.chaos_type, req.target_service)
    await _broadcast_snapshot()
    return res


@app.post("/api/chaos/reset")
async def reset_cluster():
    await orchestrator.reset_cluster()
    await _broadcast_snapshot()
    return {"status": "reset"}


@app.post("/api/incidents/{incident_id}/approve")
async def approve_incident(incident_id: str, req: ApproveRequest | None = None):
    idx = req.action_index if req else 0
    inc = await orchestrator.approve_incident(incident_id, idx)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found or not diagnosable")
    await _broadcast_snapshot()
    return inc.model_dump()


@app.post("/api/incidents/{incident_id}/reject")
async def reject_incident(incident_id: str):
    inc = await orchestrator.reject_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    await _broadcast_snapshot()
    return inc.model_dump()


@app.post("/api/mode")
async def set_mode(req: ModeRequest):
    if req.mode not in ("autonomous", "assisted"):
        raise HTTPException(status_code=400, detail="Mode must be 'autonomous' or 'assisted'")
    orchestrator.operation_mode = req.mode
    orchestrator.memory.add_audit(
        actor="human",
        action="change_operation_mode",
        target="sentinel-engine",
        outcome="updated",
        details=f"Switched operation mode to {req.mode}",
    )
    await _broadcast_snapshot()
    return {"operation_mode": orchestrator.operation_mode}


@app.post("/api/eval/run")
async def run_eval():
    return run_evaluation_suite(orchestrator.investigator)


@app.websocket("/ws/stream")
async def websocket_stream(ws: WebSocket):
    await ws.accept()
    _ws_clients.add(ws)
    try:
        await ws.send_json(_build_snapshot())
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        _ws_clients.discard(ws)
    except Exception:
        _ws_clients.discard(ws)


# Serve built React frontend in production / Docker
_dist_dir = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if _dist_dir.exists():
    app.mount("/", StaticFiles(directory=str(_dist_dir), html=True), name="frontend")
