from __future__ import annotations

import asyncio
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
import secrets
import time

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .config import settings
from .evaluator import run_evaluation_suite
from .healer import SelfHealingOrchestrator
from .live_evaluator import run_independent_live_evaluation
from .live_monitor import LiveLabMonitor
from .live_recovery import LIVE_ACTION_REGISTRY, LiveOperatingMode
from .live_supervisor import PortInUseError, ProcessSupervisor
from .models import ChaosType

orchestrator = SelfHealingOrchestrator()
live_supervisor = ProcessSupervisor(
    order_port=settings.live_lab_order_port,
    payment_port=settings.live_lab_payment_port,
)
live_supervisor.register_atexit()
live_monitor = LiveLabMonitor(live_supervisor, memory_store=orchestrator.memory)
_ws_clients: set[WebSocket] = set()
_probe_in_flight = False


def require_operator_token(x_operator_token: str | None = Header(default=None)) -> None:
    expected = settings.sentinel_operator_token.strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="Operator authentication is not configured. Set SENTINEL_OPERATOR_TOKEN in environment.",
        )
    provided = x_operator_token.strip() if x_operator_token else ""
    if not provided or not secrets.compare_digest(provided, expected):
        raise HTTPException(
            status_code=403,
            detail="Unauthorized: missing or invalid X-Operator-Token header.",
        )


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
        "audit_integrity": orchestrator.memory.verify_audit_chain(),
        "memory": orchestrator.memory.list_memory(limit=15),
        "live_lab": live_monitor.get_snapshot(),
        "operator_auth_configured": bool(settings.sentinel_operator_token.strip()),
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
    global _probe_in_flight
    while True:
        try:
            await orchestrator.step_cycle()
            if (
                not _probe_in_flight
                and (
                    live_monitor.lab_active
                    or live_supervisor.is_owned_running("demo-order-api")
                    or live_supervisor.is_owned_running("demo-payment-worker")
                )
            ):
                _probe_in_flight = True
                try:
                    await live_monitor.run_cycle()
                finally:
                    _probe_in_flight = False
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
        await live_monitor.aclose()
        live_supervisor.stop_all_sync()


_is_cloud = settings.sentinel_env.strip().lower() == "cloud"
_cors_origins = (
    [o.strip() for o in settings.sentinel_cors_origins.split(",") if o.strip()]
    if _is_cloud
    else [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8000",
        "http://localhost:8000",
    ]
)

app = FastAPI(
    title="Sentinel AI — Autonomous Resilience Engine",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if _is_cloud else "/docs",
    redoc_url=None if _is_cloud else "/redoc",
    openapi_url=None if _is_cloud else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"] if _is_cloud else ["*"],
    allow_headers=["Content-Type", "X-Operator-Token"] if _is_cloud else ["*"],
)


class ChaosRequest(BaseModel):
    chaos_type: ChaosType
    target_service: str | None = None


class ApproveRequest(BaseModel):
    action_index: int = 0


class ModeRequest(BaseModel):
    mode: str


class LiveOrderRequest(BaseModel):
    item: str = Field(default="cloud-compute-unit", min_length=1, max_length=64)
    amount_usd: float = Field(default=25.0, gt=0, le=10000)


class LiveEvalRequest(BaseModel):
    use_gemini: bool = False
    max_cases: int | None = None


class LiveModeRequest(BaseModel):
    mode: LiveOperatingMode
    confirm_autonomous: bool = False


class EmergencyStopRequest(BaseModel):
    active: bool


class LiveApproveRequest(BaseModel):
    approval_id: str | None = None


CLOUDSTORE_CATALOG = [
    {"id": "gpu-node-standard", "name": "CloudStore GPU Compute Node", "unit_price_usd": 45.0, "spec": "1x Virtual GPU · 16 vCPU (Synthetic Demo)"},
    {"id": "vector-db-cluster", "name": "Managed Vector DB Cluster", "unit_price_usd": 29.0, "spec": "3-Node HA Index (Synthetic Demo)"},
    {"id": "edge-api-gateway", "name": "Global Edge API Gateway", "unit_price_usd": 15.0, "spec": "10M Synthetic Requests/mo"},
    {"id": "serverless-worker-pack", "name": "Serverless Worker Pack", "unit_price_usd": 12.0, "spec": "100k Invocations (Synthetic Demo)"},
]
_CATALOG_BY_ID = {p["id"]: p for p in CLOUDSTORE_CATALOG}
_MAX_CUSTOMER_IDEMPOTENCY = 100
_CUSTOMER_IDEMPOTENCY: dict[str, dict] = {}
_CUSTOMER_RATE_LIMIT_MAX = 20
_CUSTOMER_RATE_LIMIT_WINDOW_S = 10.0
_CUSTOMER_ORDER_TIMESTAMPS: dict[str, deque[float]] = {}


class CustomerOrderRequest(BaseModel):
    product_id: str
    quantity: int = Field(default=1, ge=1, le=10)
    idempotency_key: str | None = Field(default=None, max_length=64)


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "sentinel-ai",
        "ai_mode": "live-gemini" if orchestrator.investigator.is_live_gemini else "local-fallback",
        "ai_provider": settings.ai_provider,
        "gemini_configured": bool(settings.gemini_api_key.strip()),
        "gemini_model": settings.gemini_model,
        "adaption_configured": bool(settings.adaption_api_key.strip()),
        "adaption_model": settings.adaption_model,
        "adaption_advisory_only": True,
        "operation_mode": orchestrator.operation_mode,
        "operator_auth_configured": bool(settings.sentinel_operator_token.strip()),
    }


@app.get("/api/state")
async def get_state():
    return _build_snapshot()


# --- Simulation Sandbox Endpoints ---

@app.post("/api/chaos/inject", dependencies=[Depends(require_operator_token)])
async def inject_chaos(req: ChaosRequest):
    res = await orchestrator.inject_chaos(req.chaos_type, req.target_service)
    await _broadcast_snapshot()
    return res


@app.post("/api/chaos/reset", dependencies=[Depends(require_operator_token)])
async def reset_cluster():
    await orchestrator.reset_cluster()
    await _broadcast_snapshot()
    return {"status": "reset"}


@app.post("/api/incidents/{incident_id}/approve", dependencies=[Depends(require_operator_token)])
async def approve_incident(incident_id: str, req: ApproveRequest | None = None):
    idx = req.action_index if req else 0
    inc = await orchestrator.approve_incident(incident_id, idx)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found or not diagnosable")
    await _broadcast_snapshot()
    return inc.model_dump()


@app.post("/api/incidents/{incident_id}/reject", dependencies=[Depends(require_operator_token)])
async def reject_incident(incident_id: str):
    inc = await orchestrator.reject_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    await _broadcast_snapshot()
    return inc.model_dump()


@app.post("/api/mode", dependencies=[Depends(require_operator_token)])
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


@app.post("/api/eval/run", dependencies=[Depends(require_operator_token)])
async def run_eval():
    return run_evaluation_suite(orchestrator.investigator)


# --- Live Infrastructure Lab Endpoints (Real Measured Subprocesses) ---

@app.get("/api/live-lab/state")
async def get_live_lab_state():
    return {
        "live_lab": live_monitor.get_snapshot(),
        "operator_auth_configured": bool(settings.sentinel_operator_token.strip()),
    }


@app.post("/api/live-lab/start", dependencies=[Depends(require_operator_token)])
async def start_live_lab():
    try:
        started = await live_supervisor.start_all()
    except PortInUseError as exc:
        raise HTTPException(status_code=409, detail=str(exc))

    live_monitor.lab_active = True
    live_monitor.detector.mark_lab_started()

    # Wait briefly for uvicorn sockets to bind, then run independent health probes
    for _ in range(15):
        probes = await live_monitor.probe_all()
        if probes["demo-order-api"]["ok"] and probes["demo-payment-worker"]["ok"]:
            break
        await asyncio.sleep(0.25)

    orchestrator.memory.add_audit(
        actor="operator",
        action="live_lab_start",
        target="demo-order-api,demo-payment-worker",
        outcome="started",
        details="Authorized start of Live Infrastructure Lab demo processes",
    )
    await _broadcast_snapshot()
    return {"started": started, "live_lab": live_monitor.get_snapshot()}


@app.post("/api/live-lab/stop", dependencies=[Depends(require_operator_token)])
async def stop_live_lab():
    live_monitor.lab_active = False
    live_monitor.detector.mark_lab_stopped()
    stopped = await live_supervisor.stop_all()
    await live_monitor.probe_all()
    orchestrator.memory.add_audit(
        actor="operator",
        action="live_lab_stop",
        target="demo-order-api,demo-payment-worker",
        outcome="stopped",
        details="Authorized shutdown of Live Infrastructure Lab demo processes",
    )
    await _broadcast_snapshot()
    return {"stopped": stopped, "live_lab": live_monitor.get_snapshot()}


@app.post("/api/live-lab/orders")
async def create_live_order(req: LiveOrderRequest):
    tx = await live_monitor.execute_synthetic_order(
        item=req.item, amount_usd=req.amount_usd, tx_kind="user"
    )
    await _broadcast_snapshot()
    return tx


@app.post("/api/live-lab/chaos/stop-payment", dependencies=[Depends(require_operator_token)])
async def stop_payment_worker_chaos():
    live_monitor.detector.record_experimental_fault_timestamp_for_benchmark_only()
    res = await live_supervisor.stop_service("demo-payment-worker")
    await asyncio.sleep(0.2)
    probes = await live_monitor.run_cycle()
    orchestrator.memory.add_audit(
        actor="operator",
        action="live_lab_stop_payment_worker",
        target="demo-payment-worker",
        outcome="stopped",
        details="Authorized controlled failure: stopped owned demo-payment-worker process",
    )
    await _broadcast_snapshot()
    return {"stop_result": res, "probes": probes, "live_lab": live_monitor.get_snapshot()}


@app.post("/api/live-lab/recover/restart-payment", dependencies=[Depends(require_operator_token)])
async def recover_payment_worker():
    active_inc = next(
        (
            i
            for i in reversed(list(live_monitor.detector.incidents.values()))
            if i.status in ("open", "reopened", "recovering")
        ),
        None,
    )
    try:
        res = await live_monitor.recovery.execute_guarded_recovery(
            monitor=live_monitor,
            inc=active_inc,
            actor="operator-manual",
            is_autonomous=False,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))

    await _broadcast_snapshot()
    return {
        "restart_result": res.get("restart_result"),
        "verification": res.get("verification"),
        "action_id": res.get("action_id"),
        "live_lab": live_monitor.get_snapshot(),
    }


@app.post("/api/live-lab/mode", dependencies=[Depends(require_operator_token)])
async def set_live_lab_mode(req: LiveModeRequest):
    try:
        live_monitor.recovery.set_mode(req.mode, confirm_autonomous=req.confirm_autonomous)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    await _broadcast_snapshot()
    return {"recovery": live_monitor.recovery.get_status_snapshot()}


@app.post("/api/live-lab/emergency-stop", dependencies=[Depends(require_operator_token)])
async def set_emergency_stop(req: EmergencyStopRequest):
    live_monitor.recovery.set_emergency_stop(req.active)
    await _broadcast_snapshot()
    return {"recovery": live_monitor.recovery.get_status_snapshot()}


@app.post("/api/live-lab/circuit-breaker/reset", dependencies=[Depends(require_operator_token)])
async def reset_circuit_breaker():
    live_monitor.recovery.policy.reset_circuit_breaker()
    orchestrator.memory.add_audit(
        actor="operator",
        action="live_lab_reset_circuit_breaker",
        target="live-recovery-orchestrator",
        outcome="reset",
        details="Operator reset recovery circuit breaker.",
    )
    await _broadcast_snapshot()
    return {"recovery": live_monitor.recovery.get_status_snapshot()}


@app.post("/api/live-lab/incidents/{incident_id}/approve", dependencies=[Depends(require_operator_token)])
async def approve_live_incident(incident_id: str, req: LiveApproveRequest | None = None):
    try:
        res = await live_monitor.recovery.approve_pending(
            live_monitor,
            incident_id=incident_id,
            approval_id=req.approval_id if req else None,
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="Live incident not found")
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    await _broadcast_snapshot()
    return {"approval_execution": res, "live_lab": live_monitor.get_snapshot()}


@app.post("/api/live-lab/incidents/{incident_id}/reject", dependencies=[Depends(require_operator_token)])
async def reject_live_incident(incident_id: str):
    try:
        inc = live_monitor.recovery.reject_pending(live_monitor, incident_id=incident_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Live incident not found")
    await _broadcast_snapshot()
    return {"incident": inc.model_dump(), "live_lab": live_monitor.get_snapshot()}


@app.get("/api/live-lab/incidents")
async def get_live_lab_incidents():
    return {
        "incidents": [
            i.model_dump() for i in reversed(list(live_monitor.detector.incidents.values()))
        ],
        "operational_metrics": live_monitor.detector.get_metrics_summary(),
    }


@app.post("/api/live-lab/incidents/{incident_id}/reinvestigate", dependencies=[Depends(require_operator_token)])
async def reinvestigate_live_incident(incident_id: str):
    inc = live_monitor.detector.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Live incident not found")
    scheduled = live_monitor.schedule_investigation(inc, force=True)
    if not scheduled:
        raise HTTPException(
            status_code=429,
            detail="Reinvestigation skipped: cooldown active, investigation in progress, or evidence unchanged.",
        )
    orchestrator.memory.add_audit(
        actor="operator",
        action="live_lab_reinvestigate",
        target=incident_id,
        outcome="scheduled",
        details=f"Authorized manual reinvestigation for {incident_id}",
    )
    await _broadcast_snapshot()
    return {"status": "investigating", "incident_id": incident_id}


@app.post("/api/live-lab/eval", dependencies=[Depends(require_operator_token)])
async def run_live_lab_eval(req: LiveEvalRequest | None = None):
    r = req or LiveEvalRequest()
    return await run_independent_live_evaluation(use_gemini=r.use_gemini, max_cases=r.max_cases)


@app.get("/api/live-lab/incidents/{incident_id}/evidence")
async def get_live_lab_evidence(incident_id: str):
    inc = live_monitor.detector.incidents.get(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Live incident not found")
    return {
        "incident_id": inc.id,
        "causal_graph": inc.causal_graph,
        "evidence_snapshot": inc.evidence_snapshot.model_dump() if inc.evidence_snapshot else None,
    }


# --- Phase 07: Incident Time Machine (Read-Only Replay) ---

@app.get("/api/live-lab/replay/incidents")
async def list_replay_incidents():
    return {
        "replay_mode": True,
        "read_only": True,
        "incidents": live_monitor.event_store.list_archived_incidents(limit=40),
    }


@app.get("/api/live-lab/replay/incidents/{incident_id}")
async def get_replay_incident(incident_id: str):
    replay = live_monitor.event_store.get_incident_replay(incident_id)
    if not replay:
        raise HTTPException(status_code=404, detail="Archived incident not found")
    return replay


# --- Phase 07: Recovery Trust Center & Tamper-Evident Audit ---

@app.get("/api/audit/verify")
async def verify_audit_integrity():
    return orchestrator.memory.verify_audit_chain()


def _load_adaption_trust_evidence() -> dict:
    import json

    evidence_dir = Path(__file__).resolve().parent.parent.parent / "docs" / "evidence"
    out: dict = {"last_verified_live": None, "matched_eval": None}
    live_p = evidence_dir / "phase_13_adaption_live_investigation.json"
    eval_p = evidence_dir / "phase_13_adaption_eval.json"
    if live_p.exists():
        try:
            d = json.loads(live_p.read_text(encoding="utf-8"))
            out["last_verified_live"] = {
                "incident_id": d.get("incident_id"),
                "provider": d.get("provider"),
                "model_id": d.get("model_id"),
                "status": d.get("status"),
                "latency_ms": d.get("latency_ms"),
                "cost_credits": (d.get("usage") or {}).get("cost"),
                "executed_at": d.get("executed_at"),
            }
        except Exception:
            pass
    if eval_p.exists():
        try:
            e = json.loads(eval_p.read_text(encoding="utf-8"))
            out["matched_eval"] = {
                "passed": e.get("passed"),
                "total_cases": e.get("total_cases"),
                "api_success_count": e.get("api_success_count"),
                "fallback_count": e.get("fallback_count"),
                "total_credits_reported": e.get("total_credits_reported"),
            }
        except Exception:
            pass
    return out


@app.get("/api/live-lab/trust-center")
async def get_trust_center():
    return {
        "recovery": live_monitor.recovery.get_status_snapshot(),
        "action_registry": {
            k.value: {
                "mutating": v["mutating"],
                "allowed_targets": sorted(v["allowed_targets"]),
                "description": v["description"],
            }
            for k, v in LIVE_ACTION_REGISTRY.items()
        },
        "ai_provider": {
            "configured": bool(settings.gemini_api_key.strip()),
            "model_id": settings.gemini_model,
            "active_live_provider": settings.ai_provider,
            "adaption_configured": bool(settings.adaption_api_key.strip()),
            "adaption_model": settings.adaption_model,
            "adaption_advisory_only": True,
            "adaption_evidence": _load_adaption_trust_evidence(),
            "autonomous_fallback_policy": "deny_autonomous_execution_require_human_review",
        },
        "audit_integrity": orchestrator.memory.verify_audit_chain(),
        "recent_audits": [a.model_dump() for a in orchestrator.memory.list_audits(limit=25)],
    }


@app.get("/api/eval/phase09")
async def get_phase09_artifacts():
    import json

    evidence_dir = Path(__file__).resolve().parent.parent.parent / "docs" / "evidence"

    def _load(name: str):
        p = evidence_dir / name
        if not p.exists():
            return None
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return None

    return {
        "benchmark_summary": _load("phase_09_benchmark_summary.json"),
        "benchmark_trials": _load("phase_09_benchmark_trials.json"),
        "ai_evaluation": _load("phase_09_ai_evaluation.json"),
        "safety_evaluation": _load("phase_09_safety_evaluation.json"),
    }


# --- Phase 07: CloudStore Customer Experience Demo (Strictly Scoped Synthetic Storefront) ---

@app.get("/api/customer/catalog")
async def get_customer_catalog():
    return {
        "store_name": "CloudStore",
        "synthetic_demo": True,
        "catalog": CLOUDSTORE_CATALOG,
    }


@app.get("/api/customer/state")
async def get_customer_state():
    snap = live_monitor.get_snapshot()
    cust_txs = [
        t for t in snap["recent_transactions"] if t.get("tx_kind") == "customer"
    ]
    return {
        "store_name": "CloudStore",
        "synthetic_demo": True,
        "checkout_available": snap["transaction_availability"],
        "customer_transaction_counts": snap["customer_transaction_counts"],
        "recent_customer_orders": cust_txs,
    }


@app.post("/api/customer/orders")
async def place_customer_order(req: CustomerOrderRequest, request: Request):
    client_host = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _CUSTOMER_ORDER_TIMESTAMPS.setdefault(client_host, deque())
    while bucket and (now - bucket[0]) > _CUSTOMER_RATE_LIMIT_WINDOW_S:
        bucket.popleft()
    if len(bucket) >= _CUSTOMER_RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded for customer orders. Please retry shortly.",
        )
    bucket.append(now)

    product = _CATALOG_BY_ID.get(req.product_id)
    if not product:
        raise HTTPException(status_code=400, detail="Unknown catalog product_id")

    if req.idempotency_key and req.idempotency_key in _CUSTOMER_IDEMPOTENCY:
        return {**_CUSTOMER_IDEMPOTENCY[req.idempotency_key], "idempotent_replay": True}

    total_usd = round(float(product["unit_price_usd"]) * req.quantity, 2)
    tx = await live_monitor.execute_synthetic_order(
        item=f"{product['id']} x{req.quantity}",
        amount_usd=total_usd,
        tx_kind="customer",
    )
    if req.idempotency_key:
        if len(_CUSTOMER_IDEMPOTENCY) >= _MAX_CUSTOMER_IDEMPOTENCY:
            oldest_key = next(iter(_CUSTOMER_IDEMPOTENCY))
            _CUSTOMER_IDEMPOTENCY.pop(oldest_key, None)
        _CUSTOMER_IDEMPOTENCY[req.idempotency_key] = tx
    await _broadcast_snapshot()
    return tx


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
