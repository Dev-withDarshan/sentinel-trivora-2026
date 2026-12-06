from __future__ import annotations

import asyncio
from collections import deque
from datetime import datetime, timezone
import hashlib
import json
import time
from typing import Any

import httpx

from .config import settings
from .incident_events import IncidentEventStore
from .live_detector import LiveAnomalyDetector, LiveDetectorConfig, LiveIncident
from .live_investigation_schema import LiveInvestigationResult
from .live_investigator import LiveInvestigationService
from .live_recovery import LiveRecoveryOrchestrator, RecoveryLifecycleState
from .live_resources import get_process_resources
from .live_supervisor import ProcessSupervisor
from .memory import IncidentMemoryStore


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class LiveLabMonitor:
    """
    Independent HTTP probe monitor & recovery verifier for the Live Infrastructure Lab.
    Uses monotonic clocks and real HTTP requests; never fabricates CPU/memory values.
    """

    OBSERVATION_WINDOW_PROBES = 30

    def __init__(
        self,
        supervisor: ProcessSupervisor,
        detector_config: LiveDetectorConfig | None = None,
        memory_store: IncidentMemoryStore | None = None,
        investigator: LiveInvestigationService | None = None,
        event_store: IncidentEventStore | None = None,
    ) -> None:
        self.supervisor = supervisor
        self.memory = memory_store
        self.event_store = event_store or IncidentEventStore(
            memory_store.db_path if memory_store else settings.sentinel_db_path
        )
        self.detector = LiveAnomalyDetector(detector_config)
        self.investigator = investigator or LiveInvestigationService(memory_store=memory_store)
        self.recovery = LiveRecoveryOrchestrator(
            supervisor=supervisor,
            memory_store=memory_store,
            event_store=self.event_store,
        )
        self.lab_active: bool = False
        self._probe_history: dict[str, deque[dict[str, Any]]] = {
            "demo-order-api": deque(maxlen=self.OBSERVATION_WINDOW_PROBES),
            "demo-payment-worker": deque(maxlen=self.OBSERVATION_WINDOW_PROBES),
        }
        self._probe_counts: dict[str, dict[str, int]] = {
            "demo-order-api": {"success": 0, "failed": 0},
            "demo-payment-worker": {"success": 0, "failed": 0},
        }
        self._tx_counts = {"success": 0, "failed": 0}
        self._tx_counts_by_kind: dict[str, dict[str, int]] = {
            "customer": {"success": 0, "failed": 0},
            "user": {"success": 0, "failed": 0},
            "synthetic_probe": {"success": 0, "failed": 0},
            "verification": {"success": 0, "failed": 0},
        }
        self._tx_history: deque[dict[str, Any]] = deque(maxlen=25)
        self._last_verification: dict[str, Any] | None = None
        self._client: httpx.AsyncClient | None = None
        self._client_loop: asyncio.AbstractEventLoop | None = None
        self._inv_semaphore = asyncio.Semaphore(1)
        self._inv_tasks: dict[str, asyncio.Task[None]] = {}
        self._reinv_cooldown: dict[str, float] = {}

    def _get_client(self) -> httpx.AsyncClient:
        curr_loop = asyncio.get_running_loop()
        if self._client is None or self._client.is_closed or self._client_loop is not curr_loop:
            self._client = httpx.AsyncClient(
                trust_env=False,
                timeout=httpx.Timeout(timeout=5.0, connect=1.5),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
            self._client_loop = curr_loop
        return self._client

    async def aclose(self) -> None:
        for inc_id, task in list(self._inv_tasks.items()):
            if not task.done():
                task.cancel()
            self._inv_tasks.pop(inc_id, None)
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    @staticmethod
    def _evidence_hash(inc: LiveIncident) -> str:
        if not inc.evidence_snapshot:
            return ""
        payload = {
            "incident_id": inc.id,
            "suspected": inc.suspected_component,
            "errors": inc.evidence_snapshot.error_classifications,
            "status_codes": inc.evidence_snapshot.observed_status_codes,
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:16]

    async def _run_investigation_task(self, inc: LiveIncident) -> None:
        if not inc.evidence_snapshot:
            inc.investigation_status = "completed"
            return
        async with self._inv_semaphore:
            try:
                snap = inc.evidence_snapshot
                inc.recommendation_version += 1
                rec_ver = inc.recommendation_version
                # Store exact snapshot supplied to this investigation (bounded to last 3)
                inc.investigated_snapshots[snap.snapshot_id] = snap
                if len(inc.investigated_snapshots) > 3:
                    oldest_key = next(iter(inc.investigated_snapshots))
                    inc.investigated_snapshots.pop(oldest_key, None)

                if inc._detected_mono is not None:
                    inc.stage_timings_ms["detection_to_investigation_ms"] = round(
                        (time.monotonic() - inc._detected_mono) * 1000.0, 2
                    )
                self.recovery.transition_state(
                    inc,
                    RecoveryLifecycleState.INVESTIGATING,
                    "live-investigator",
                    "Initiated evidence-grounded AI investigation.",
                )
                self.event_store.append_event(
                    inc.id,
                    "investigation_started",
                    {"snapshot_id": snap.snapshot_id, "recommendation_version": rec_ver},
                    first_observed_failure_at=inc.first_observed_failure_at,
                )
                result: LiveInvestigationResult = await self.investigator.investigate_snapshot(
                    snap, recommendation_version=rec_ver
                )
                # Stale result protection: do not overwrite resolved/replaced incidents
                if inc.status not in ("open", "reopened") or inc.lifecycle_state in ("RESOLVED", "CANCELLED"):
                    return
                inc.investigation = result
                inc.investigation_status = "completed"
                inc.last_evidence_hash = self._evidence_hash(inc)
                if result.latency_ms is not None:
                    inc.stage_timings_ms["investigation_ms"] = result.latency_ms
                self.event_store.append_event(
                    inc.id,
                    "investigation_completed",
                    {
                        "investigation_id": result.investigation_id,
                        "provider": result.provider,
                        "model_id": result.model_id,
                        "status": result.status,
                        "validation_passed": result.validation_passed,
                        "proposed_recovery_action": result.proposed_recovery_action.value,
                        "recovery_target": result.recovery_target,
                        "latency_ms": result.latency_ms,
                        "investigation": result.model_dump(),
                    },
                    first_observed_failure_at=inc.first_observed_failure_at,
                )
                await self.recovery.process_investigation_result(self, inc, result)
            except asyncio.CancelledError:
                inc.investigation_status = "not_started"
                raise
            finally:
                self._inv_tasks.pop(inc.id, None)

    def schedule_investigation(self, inc: LiveIncident, force: bool = False) -> bool:
        if not inc.evidence_snapshot or inc.status not in ("open", "reopened"):
            return False
        if inc.id in self._inv_tasks and not self._inv_tasks[inc.id].done():
            return False
        if not force and inc.investigation_status != "not_started":
            return False
        if force:
            now = time.monotonic()
            if now - self._reinv_cooldown.get(inc.id, 0.0) < 5.0:
                return False
            ev_hash = self._evidence_hash(inc)
            if ev_hash and ev_hash == inc.last_evidence_hash and inc.investigation is not None:
                return False
            self._reinv_cooldown[inc.id] = now

        inc.investigation_status = "investigating"
        self._inv_tasks[inc.id] = asyncio.create_task(self._run_investigation_task(inc))
        return True

    async def probe_service(self, name: str) -> dict[str, Any]:
        info = self.supervisor.get_process_info(name)
        url = f"{info['url']}/healthz"
        ts = _utc_now()
        t0 = time.perf_counter()
        client = self._get_client()
        probe_timeout = httpx.Timeout(timeout=2.0, connect=1.0)

        try:
            resp = await client.get(url, timeout=probe_timeout)
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            ok = resp.status_code == 200
            result = {
                "timestamp": ts,
                "http_status": resp.status_code,
                "latency_ms": latency_ms,
                "ok": ok,
                "error_class": "ok" if ok else "http_error",
            }
        except (httpx.ConnectError, httpx.ConnectTimeout):
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            result = {
                "timestamp": ts,
                "http_status": None,
                "latency_ms": latency_ms,
                "ok": False,
                "error_class": "connect_error",
            }
        except httpx.TimeoutException:
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            result = {
                "timestamp": ts,
                "http_status": None,
                "latency_ms": latency_ms,
                "ok": False,
                "error_class": "timeout",
            }

        # Only count probes once a service has ever been started, or if probes fail after start
        if info["process_alive"] or len(self._probe_history[name]) > 0:
            self._probe_history[name].append(result)
            if result["ok"]:
                self._probe_counts[name]["success"] += 1
            else:
                self._probe_counts[name]["failed"] += 1

        return result

    async def probe_all(self) -> dict[str, dict[str, Any]]:
        ord_res, pay_res = await asyncio.gather(
            self.probe_service("demo-order-api"),
            self.probe_service("demo-payment-worker"),
        )
        return {"demo-order-api": ord_res, "demo-payment-worker": pay_res}

    async def execute_synthetic_order(
        self,
        item: str = "cloud-compute-unit",
        amount_usd: float = 25.0,
        tx_kind: str = "user",
    ) -> dict[str, Any]:
        order_info = self.supervisor.get_process_info("demo-order-api")
        url = f"{order_info['url']}/orders"
        ts = _utc_now()
        t0 = time.perf_counter()

        client = self._get_client()
        order_timeout = httpx.Timeout(timeout=5.0, connect=1.5)
        try:
            resp = await client.post(
                url,
                json={"item": item, "amount_usd": amount_usd},
                timeout=order_timeout,
            )
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            body = resp.json()
            ok = resp.status_code == 200
            record = {
                "timestamp": ts,
                "ok": ok,
                "tx_kind": tx_kind,
                "http_status": resp.status_code,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": body,
                "error_class": "ok" if ok else body.get("detail", {}).get("error", "http_error"),
            }
        except httpx.TimeoutException:
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            record = {
                "timestamp": ts,
                "ok": False,
                "tx_kind": tx_kind,
                "http_status": None,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": {"error": "order_api_timeout"},
                "error_class": "timeout",
            }
        except httpx.ConnectError:
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            record = {
                "timestamp": ts,
                "ok": False,
                "tx_kind": tx_kind,
                "http_status": None,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": {"error": "order_api_unreachable"},
                "error_class": "connect_error",
            }

        bucket = self._tx_counts_by_kind.setdefault(tx_kind, {"success": 0, "failed": 0})
        if record["ok"]:
            bucket["success"] += 1
            if tx_kind != "verification":
                self._tx_counts["success"] += 1
        else:
            bucket["failed"] += 1
            if tx_kind != "verification":
                self._tx_counts["failed"] += 1
        self._tx_history.append(record)
        return record

    async def run_cycle(self) -> dict[str, Any]:
        probes = await self.probe_all()
        resources = await asyncio.to_thread(
            lambda: [
                get_process_resources(self.supervisor, "demo-order-api"),
                get_process_resources(self.supervisor, "demo-payment-worker"),
            ]
        )
        inc = self.detector.evaluate_cycle(
            lab_active=self.lab_active,
            probes=probes,
            probe_histories={k: list(v) for k, v in self._probe_history.items()},
            recent_txs=list(self._tx_history)[::-1],
            logs=self.supervisor.get_logs(limit=20),
            resources=resources,
        )
        is_new_inc = inc is not None and len(inc.timeline) == 1 and inc.investigation_status == "not_started"
        if inc is not None and is_new_inc:
            self.event_store.upsert_incident(
                incident_id=inc.id,
                title=inc.title,
                suspected_component=inc.suspected_component,
                severity=inc.severity,
                status=inc.status,
                lifecycle_state=inc.lifecycle_state,
                detected_at=inc.detected_at,
                first_observed_failure_at=inc.first_observed_failure_at,
                resolved_at=inc.resolved_at,
                customer_impact=inc.customer_impact,
                summary_data={
                    "observed_symptoms": inc.observed_symptoms,
                    "causal_graph": inc.causal_graph,
                    "stage_timings_ms": inc.stage_timings_ms,
                },
            )
            self.event_store.append_event(
                inc.id,
                "incident_detected",
                {
                    "suspected_component": inc.suspected_component,
                    "observed_symptoms": inc.observed_symptoms,
                    "causal_graph": inc.causal_graph,
                    "snapshot_id": inc.evidence_snapshot.snapshot_id if inc.evidence_snapshot else None,
                    "services": [
                        {
                            "service": s,
                            "ok": probes.get(s, {}).get("ok"),
                            "http_status": probes.get(s, {}).get("http_status"),
                            "latency_ms": probes.get(s, {}).get("latency_ms"),
                            "error_class": probes.get(s, {}).get("error_class"),
                        }
                        for s in ("demo-order-api", "demo-payment-worker")
                    ],
                },
                first_observed_failure_at=inc.first_observed_failure_at,
                timestamp=inc.detected_at,
            )
        if inc is not None and inc.status == "open" and inc.investigation_status == "not_started":
            self.schedule_investigation(inc, force=False)
        elif (
            inc is not None
            and inc.status == "open"
            and inc.lifecycle_state == "BLOCKED"
        ):
            # If both services are now healthy for hysteresis cycles, release stale BLOCKED incident
            if (
                self.detector._consecutive_healthy.get("demo-payment-worker", 0)
                >= self.detector.config.recovery_hysteresis_cycles
                and self.detector._consecutive_healthy.get("demo-order-api", 0)
                >= self.detector.config.recovery_hysteresis_cycles
            ):
                inc.status = "blocked"
            # If operator switched from OBSERVE to AUTONOMOUS/COPILOT (or payment worker failed again
            # after a FRESH_PROBE_CONFIRMS_UNHEALTHY block), re-evaluate so healing/approval can proceed.
            elif (
                self.recovery.mode.value in ("autonomous", "copilot")
                and not self.recovery.emergency_stop
                and not self.recovery.policy.circuit_breaker_open
                and inc.recovery_attempts < self.recovery.policy.limits.max_auto_attempts_per_incident
                and not probes.get("demo-payment-worker", {}).get("ok", True)
                and inc.investigation is not None
                and inc.investigation.validation_passed
                and inc.investigation.provider == "gemini"
                and (
                    not inc.policy_decision
                    or "OBSERVE mode" in str(inc.policy_decision.get("explanation", ""))
                    or "FRESH_PROBE_CONFIRMS_UNHEALTHY" in str(inc.policy_decision.get("explanation", ""))
                )
            ):
                await self.recovery.process_investigation_result(self, inc, inc.investigation)
        return probes

    async def verify_recovery(
        self, consecutive_required: int = 3, timeout_seconds: float = 15.0
    ) -> dict[str, Any]:
        """
        Independent recovery verification:
        Requires `consecutive_required` consecutive cycles where:
        1. Fresh Payment Worker GET /healthz == 200
        2. Fresh Order API GET /healthz == 200
        3. Fresh real synthetic POST /orders == 200
        """
        started_at = _utc_now()
        deadline = time.monotonic() + timeout_seconds
        consecutive_ok = 0
        checks: list[dict[str, Any]] = []

        while time.monotonic() < deadline and consecutive_ok < consecutive_required:
            pay_probe = await self.probe_service("demo-payment-worker")
            ord_probe = await self.probe_service("demo-order-api")
            tx_res = await self.execute_synthetic_order(
                item="recovery-probe-order", amount_usd=1.0, tx_kind="verification"
            )

            cycle_ok = bool(pay_probe["ok"] and ord_probe["ok"] and tx_res["ok"])
            checks.append(
                {
                    "timestamp": _utc_now(),
                    "cycle_ok": cycle_ok,
                    "payment_health_status": pay_probe["http_status"],
                    "payment_latency_ms": pay_probe["latency_ms"],
                    "order_health_status": ord_probe["http_status"],
                    "order_latency_ms": ord_probe["latency_ms"],
                    "transaction_status": tx_res["http_status"],
                    "transaction_duration_ms": tx_res["duration_ms"],
                    "correlation_id": (
                        tx_res.get("body", {}).get("correlation_id")
                        if isinstance(tx_res.get("body"), dict)
                        else None
                    ),
                }
            )
            if cycle_ok:
                consecutive_ok += 1
            else:
                consecutive_ok = 0

            if consecutive_ok < consecutive_required and time.monotonic() < deadline:
                await asyncio.sleep(0.4)

        verified = consecutive_ok >= consecutive_required
        report = {
            "verified": verified,
            "consecutive_passed": consecutive_ok,
            "consecutive_required": consecutive_required,
            "started_at": started_at,
            "completed_at": _utc_now(),
            "checks": checks,
            "summary": (
                f"Recovery independently verified ({consecutive_ok}/{consecutive_required} consecutive full-stack HTTP + transaction checks passed)."
                if verified
                else f"Recovery verification FAILED ({consecutive_ok}/{consecutive_required} consecutive checks passed within {timeout_seconds}s)."
            ),
        }
        self._last_verification = report
        self.detector.record_verification_outcome(report)
        if report.get("verified") and self.memory is not None:
            resolved_inc = next(
                (i for i in reversed(list(self.detector.incidents.values())) if i.status == "resolved"),
                None,
            )
            if resolved_inc is not None:
                root_cause = (
                    resolved_inc.investigation.primary_root_cause_hypothesis
                    if resolved_inc.investigation
                    else resolved_inc.title
                )
                with self.memory._connect() as conn:
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO incident_memory (
                            id, service_id, title, severity, anomaly_signals,
                            root_cause, action_taken, outcome, mttr_seconds, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            resolved_inc.id,
                            resolved_inc.suspected_component,
                            resolved_inc.title,
                            resolved_inc.severity,
                            json.dumps(resolved_inc.observed_symptoms),
                            root_cause,
                            "restart_demo_payment_worker",
                            "resolved",
                            0.0,
                            resolved_inc.detected_at,
                        ),
                    )
                    conn.commit()
        return report

    def get_snapshot(self) -> dict[str, Any]:
        services_out: list[dict[str, Any]] = []
        for name in ("demo-order-api", "demo-payment-worker"):
            info = self.supervisor.get_process_info(name)
            hist = list(self._probe_history[name])
            latest = hist[-1] if hist else None
            avail_pct = (
                round((sum(1 for h in hist if h["ok"]) / len(hist)) * 100.0, 1)
                if hist
                else None
            )
            op_state = self.detector.classify_service_state(
                service=name,
                process_alive=info["process_alive"],
                probe=latest,
                lab_active=self.lab_active,
            )
            res = get_process_resources(self.supervisor, name)
            base = self.detector.get_baseline_status(name)
            services_out.append(
                {
                    **info,
                    "operational_state": op_state,
                    "readiness_ok": latest["ok"] if latest else False,
                    "http_status": latest["http_status"] if latest else None,
                    "latency_ms": latest["latency_ms"] if latest else None,
                    "error_class": latest["error_class"] if latest else "not_probed",
                    "last_probe_at": latest["timestamp"] if latest else None,
                    "availability_pct": avail_pct,
                    "observation_window_size": len(hist),
                    "probe_success_count": self._probe_counts[name]["success"],
                    "probe_failed_count": self._probe_counts[name]["failed"],
                    "baseline": base,
                    "cpu_pct": res.get("cpu_pct"),
                    "memory_mib": res.get("memory_mib"),
                    "memory_pct": None,
                    "metrics_note": res.get("note", "N/A"),
                }
            )

        # Current transaction availability is based on live readiness, distinct from historical counts
        ord_ready = services_out[0]["readiness_ok"]
        pay_ready = services_out[1]["readiness_ok"]
        tx_avail = bool(ord_ready and pay_ready)
        cust_counts = self._tx_counts_by_kind.get("customer", {"success": 0, "failed": 0})
        incidents_list = [
            i.model_dump() for i in reversed(list(self.detector.incidents.values()))
        ]
        active_inc = next(
            (i for i in incidents_list if i["status"] in ("open", "recovering", "reopened")),
            None,
        )
        return {
            "lab_active": self.lab_active,
            "telemetry_stale": self.detector.is_telemetry_stale(),
            "services": services_out,
            "transaction_availability": tx_avail,
            "transaction_counts": dict(self._tx_counts),
            "customer_transaction_counts": dict(cust_counts),
            "transactions_by_kind": dict(self._tx_counts_by_kind),
            "recent_transactions": list(self._tx_history)[-10:][::-1],
            "logs": self.supervisor.get_logs(limit=40),
            "last_verification": self._last_verification,
            "incidents": incidents_list[:15],
            "active_incident": active_inc,
            "operational_metrics": self.detector.get_metrics_summary(),
            "recovery": self.recovery.get_status_snapshot(),
        }
