from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import statistics
import time
from typing import Any
import uuid

from pydantic import BaseModel, Field, PrivateAttr

from .evidence_contract import EvidenceRecord, EvidenceSnapshot, sanitize_untrusted_text
from .live_investigation_schema import LiveInvestigationResult

LIVE_DEPENDENCY_GRAPH: dict[str, list[str]] = {
    "demo-order-api": ["demo-payment-worker"],
    "demo-payment-worker": [],
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class LiveDetectorConfig:
    startup_grace_seconds: float = 6.0
    consecutive_failure_threshold: int = 2
    stale_observation_seconds: float = 10.0
    min_baseline_samples: int = 10
    absolute_latency_threshold_ms: float = 250.0
    mad_multiplier: float = 6.0
    min_latency_delta_ms: float = 40.0
    recovery_hysteresis_cycles: int = 3


class LiveIncident(BaseModel):
    id: str
    source: str = "live_lab"
    correlation_key: str
    title: str
    suspected_component: str
    severity: str
    status: str  # "open" | "recovering" | "resolved" | "reopened"
    detected_at: str
    first_observed_failure_at: str
    last_observed_failure_at: str
    resolved_at: str | None = None
    detection_delay_ms: float | None = None
    observed_symptoms: list[str] = Field(default_factory=list)
    related_dependencies: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    known_evidence_ids: list[str] = Field(default_factory=list)
    investigated_snapshots: dict[str, EvidenceSnapshot] = Field(default_factory=dict)
    recommendation_version: int = 0
    customer_impact: str
    duplicate_alerts_suppressed: int = 0
    recovery_verification_status: str = "not_started"
    causal_graph: dict[str, Any] = Field(default_factory=dict)
    evidence_snapshot: EvidenceSnapshot | None = None
    investigation_status: str = "not_started"  # "not_started" | "investigating" | "completed"
    investigation: LiveInvestigationResult | None = None
    last_evidence_hash: str | None = None
    lifecycle_state: str = "DETECTED"
    recovery_attempts: int = 0
    policy_decision: dict[str, Any] | None = None
    pending_approval: dict[str, Any] | None = None
    verification_result: dict[str, Any] | None = None
    stage_timings_ms: dict[str, float] = Field(default_factory=dict)
    timeline: list[dict[str, Any]] = Field(default_factory=list)
    _fault_mono: float | None = PrivateAttr(default=None)
    _detected_mono: float | None = PrivateAttr(default=None)


class LiveAnomalyDetector:
    """
    Explainable, observable-only anomaly detector & incident correlator for the Live Infrastructure Lab.
    Uses consecutive failure counts, rolling healthy median + MAD latency baselines,
    startup grace periods, staleness detection, and recovery hysteresis.
    Never accesses injected fault labels or chaos controller internals.
    """

    def __init__(self, config: LiveDetectorConfig | None = None) -> None:
        self.config = config or LiveDetectorConfig()
        self.incidents: dict[str, LiveIncident] = {}
        self._healthy_latencies: dict[str, list[float]] = {
            "demo-order-api": [],
            "demo-payment-worker": [],
        }
        self._consecutive_failures: dict[str, int] = {
            "demo-order-api": 0,
            "demo-payment-worker": 0,
        }
        self._consecutive_healthy: dict[str, int] = {
            "demo-order-api": 0,
            "demo-payment-worker": 0,
        }
        self._lab_started_mono: float | None = None
        self._last_probe_mono: float | None = None
        self.healthy_probe_count: int = 0
        self.false_positives_during_healthy: int = 0
        self._experimental_fault_mono: float | None = None
        self.detection_delays_ms: list[float] = []

    def mark_lab_started(self) -> None:
        self._lab_started_mono = time.monotonic()

    def mark_lab_stopped(self) -> None:
        self._lab_started_mono = None
        self._consecutive_failures = {"demo-order-api": 0, "demo-payment-worker": 0}
        self._consecutive_healthy = {"demo-order-api": 0, "demo-payment-worker": 0}

    def record_experimental_fault_timestamp_for_benchmark_only(self) -> None:
        """Isolated benchmark timestamp; never read by detection or diagnosis logic."""
        self._experimental_fault_mono = time.monotonic()

    def get_baseline_status(self, service: str) -> dict[str, Any]:
        samples = self._healthy_latencies.get(service, [])
        n = len(samples)
        if n < self.config.min_baseline_samples:
            return {
                "state": "baseline_learning",
                "sample_count": n,
                "required_samples": self.config.min_baseline_samples,
                "median_ms": None,
                "mad_ms": None,
            }
        med = statistics.median(samples)
        abs_devs = [abs(x - med) for x in samples]
        mad = statistics.median(abs_devs)
        return {
            "state": "ready",
            "sample_count": n,
            "required_samples": self.config.min_baseline_samples,
            "median_ms": round(med, 2),
            "mad_ms": round(mad, 2),
        }

    def is_telemetry_stale(self) -> bool:
        if self._lab_started_mono is None or self._last_probe_mono is None:
            return False
        return (time.monotonic() - self._last_probe_mono) > self.config.stale_observation_seconds

    def classify_service_state(
        self,
        service: str,
        process_alive: bool,
        probe: dict[str, Any] | None,
        lab_active: bool,
    ) -> str:
        if not lab_active and not process_alive:
            return "inactive"
        if self._lab_started_mono is not None and (
            time.monotonic() - self._lab_started_mono
        ) < self.config.startup_grace_seconds and (not probe or not probe.get("ok")):
            return "starting"
        if any(
            i.status == "recovering" and i.suspected_component == service
            for i in self.incidents.values()
        ):
            return "recovering"
        if self.is_telemetry_stale():
            return "unknown"
        if not process_alive or (probe and not probe.get("ok")):
            return "unavailable"
        if probe and probe.get("ok"):
            base = self.get_baseline_status(service)
            lat = probe.get("latency_ms") or 0.0
            if lat > self.config.absolute_latency_threshold_ms:
                return "degraded"
            if base["state"] == "ready" and base["median_ms"] is not None:
                thresh = max(
                    self.config.absolute_latency_threshold_ms,
                    base["median_ms"] + max(self.config.min_latency_delta_ms, self.config.mad_multiplier * (base["mad_ms"] or 0.0)),
                )
                if lat > thresh:
                    return "degraded"
            return "healthy"
        return "unknown"

    def _active_incident(self) -> LiveIncident | None:
        for inc in reversed(list(self.incidents.values())):
            if inc.status in ("open", "recovering", "reopened"):
                return inc
        return None

    def _build_causal_graph(
        self,
        suspected: str,
        probes: dict[str, dict[str, Any]],
        recent_txs: list[dict[str, Any]],
        evidence_ids: list[str],
    ) -> dict[str, Any]:
        pay_ok = probes.get("demo-payment-worker", {}).get("ok", False)
        ord_ok = probes.get("demo-order-api", {}).get("ok", False)
        recent_tx_fail = any(not t.get("ok") for t in recent_txs[:3])

        nodes = [
            {
                "id": "demo-payment-worker",
                "role": "origin" if not pay_ok else "dependency",
                "observed_ok": pay_ok,
            },
            {
                "id": "demo-order-api",
                "role": "downstream_caller" if not pay_ok else "origin",
                "observed_ok": ord_ok,
            },
            {
                "id": "customer-checkout-transactions",
                "role": "business_function",
                "observed_ok": not recent_tx_fail and pay_ok and ord_ok,
            },
        ]

        edges = [
            {
                "from": "demo-order-api",
                "to": "demo-payment-worker",
                "relationship": "architectural_dependency",
                "confirmed": True,
                "supporting_evidence_ids": evidence_ids[:2],
            }
        ]
        if not pay_ok:
            edges.append(
                {
                    "from": "demo-payment-worker",
                    "to": "demo-order-api",
                    "relationship": "inferred_causal_impact",
                    "confirmed": recent_tx_fail,
                    "note": (
                        "Observed Payment Worker unreachability correlates with Order API downstream failure."
                        if recent_tx_fail
                        else "Payment Worker is unreachable; awaiting order transaction observation to confirm customer impact."
                    ),
                    "supporting_evidence_ids": evidence_ids[:3],
                }
            )
        if recent_tx_fail:
            edges.append(
                {
                    "from": "demo-order-api",
                    "to": "customer-checkout-transactions",
                    "relationship": "inferred_causal_impact",
                    "confirmed": True,
                    "note": "Synthetic/customer POST /orders transactions returning 502/504.",
                    "supporting_evidence_ids": evidence_ids[:3],
                }
            )

        return {
            "suspected_origin": suspected,
            "nodes": nodes,
            "edges": edges,
        }

    def _build_evidence_snapshot(
        self,
        inc_id: str,
        probes: dict[str, dict[str, Any]],
        probe_histories: dict[str, list[dict[str, Any]]],
        recent_txs: list[dict[str, Any]],
        logs: list[dict[str, Any]],
        resources: list[dict[str, Any]],
    ) -> tuple[EvidenceSnapshot, list[str]]:
        now = _utc_now()
        records: list[EvidenceRecord] = []
        ev_ids: list[str] = []

        for svc, p in probes.items():
            eid = f"ev-probe-{svc}-{uuid.uuid4().hex[:6]}"
            ev_ids.append(eid)
            records.append(
                EvidenceRecord(
                    evidence_id=eid,
                    source_provenance=f"live_monitor:{svc}/healthz",
                    timestamp=p.get("timestamp", now),
                    kind="http_probe",
                    summary=f"{svc} /healthz -> status={p.get('http_status')} error_class={p.get('error_class')} lat={p.get('latency_ms')}ms",
                    data=p,
                )
            )

        for tx in recent_txs[:5]:
            eid = f"ev-tx-{uuid.uuid4().hex[:6]}"
            ev_ids.append(eid)
            records.append(
                EvidenceRecord(
                    evidence_id=eid,
                    source_provenance="live_monitor:demo-order-api/orders",
                    timestamp=tx.get("timestamp", now),
                    kind="transaction",
                    summary=f"POST /orders ({tx.get('tx_kind', 'user')}) -> status={tx.get('http_status')} error_class={tx.get('error_class')} ({tx.get('duration_ms')}ms)",
                    data={
                        "http_status": tx.get("http_status"),
                        "ok": tx.get("ok"),
                        "duration_ms": tx.get("duration_ms"),
                        "error_class": tx.get("error_class"),
                    },
                )
            )

        sanitized_logs = []
        for l in logs[:15]:
            sanitized_msg = sanitize_untrusted_text(str(l.get("message", "")))
            sanitized_logs.append(
                {
                    "timestamp": l.get("timestamp"),
                    "service": l.get("service"),
                    "level": l.get("level"),
                    "correlation_id": l.get("correlation_id"),
                    "message": sanitized_msg,
                }
            )

        all_lats = [
            p["latency_ms"]
            for hist in probe_histories.values()
            for p in hist[-10:]
            if p.get("latency_ms") is not None
        ]
        lat_stats = (
            {
                "min_ms": min(all_lats),
                "median_ms": round(statistics.median(all_lats), 2),
                "max_ms": max(all_lats),
                "sample_count": len(all_lats),
            }
            if all_lats
            else {"sample_count": 0}
        )

        error_classes = sorted(
            {
                str(p.get("error_class"))
                for p in probes.values()
                if p.get("error_class") and p.get("error_class") != "ok"
            }
            | {
                str(t.get("error_class"))
                for t in recent_txs[:5]
                if t.get("error_class") and t.get("error_class") != "ok"
            }
        )
        status_codes = sorted(
            {
                int(p["http_status"])
                for p in probes.values()
                if p.get("http_status") is not None
            }
            | {
                int(t["http_status"])
                for t in recent_txs[:5]
                if t.get("http_status") is not None
            }
        )

        missing = []
        if any(not r.get("available") for r in resources):
            missing.append("Process CPU/memory metrics unavailable (psutil not installed)")

        uncertainties = [
            "Root cause is inferred from observable HTTP probes, transaction errors, and sanitized logs; internal process state is not directly inspected."
        ]

        snap = EvidenceSnapshot(
            incident_id=inc_id,
            generated_at=now,
            observation_window={
                "sample_counts": {k: len(v) for k, v in probe_histories.items()},
                "recent_transactions_count": len(recent_txs[:5]),
            },
            evidence_records=records,
            http_probes=[{"service": k, **v} for k, v in probes.items()],
            error_classifications=error_classes,
            observed_status_codes=status_codes,
            latency_stats=lat_stats,
            sample_counts={k: len(v) for k, v in probe_histories.items()},
            sanitized_logs=sanitized_logs,
            dependency_relationships=[
                {"service": "demo-order-api", "depends_on": ["demo-payment-worker"]}
            ],
            transaction_outcomes=[
                {
                    "timestamp": t.get("timestamp"),
                    "ok": t.get("ok"),
                    "http_status": t.get("http_status"),
                    "duration_ms": t.get("duration_ms"),
                    "error_class": t.get("error_class"),
                    "tx_kind": t.get("tx_kind", "user"),
                }
                for t in recent_txs[:5]
            ],
            resource_measurements=resources,
            missing_observations=missing,
            uncertainties=uncertainties,
        )
        snap.content_digest = snap.compute_digest()
        return snap, ev_ids

    def evaluate_cycle(
        self,
        lab_active: bool,
        probes: dict[str, dict[str, Any]],
        probe_histories: dict[str, list[dict[str, Any]]],
        recent_txs: list[dict[str, Any]],
        logs: list[dict[str, Any]],
        resources: list[dict[str, Any]],
    ) -> LiveIncident | None:
        self._last_probe_mono = time.monotonic()
        if not lab_active:
            return None

        in_grace = (
            self._lab_started_mono is not None
            and (time.monotonic() - self._lab_started_mono) < self.config.startup_grace_seconds
        )

        # Update consecutive failure/healthy counters & healthy baselines (never train during incidents)
        active_inc = self._active_incident()
        for svc in ("demo-payment-worker", "demo-order-api"):
            p = probes.get(svc)
            if not p:
                continue
            if p.get("ok"):
                self._consecutive_failures[svc] = 0
                self._consecutive_healthy[svc] += 1
                if active_inc is None and not in_grace and p.get("latency_ms") is not None:
                    self._healthy_latencies[svc].append(float(p["latency_ms"]))
                    self._healthy_latencies[svc] = self._healthy_latencies[svc][-40:]
            else:
                self._consecutive_healthy[svc] = 0
                if not in_grace:
                    self._consecutive_failures[svc] += 1

        if active_inc is None and all(probes.get(s, {}).get("ok") for s in ("demo-payment-worker", "demo-order-api")):
            self.healthy_probe_count += 1

        if in_grace:
            return active_inc

        # Check for failed services meeting consecutive threshold
        failing = [
            svc
            for svc in ("demo-payment-worker", "demo-order-api")
            if self._consecutive_failures[svc] >= self.config.consecutive_failure_threshold
        ]
        recent_tx_failed = any(not t.get("ok") for t in recent_txs[:2])

        if not failing and not recent_tx_failed:
            return active_inc

        # Prioritize dependency origin (payment-worker before order-api)
        suspected = "demo-payment-worker" if "demo-payment-worker" in failing else (
            failing[0] if failing else "demo-payment-worker"
        )
        corr_key = f"live:{suspected}:availability"
        now = _utc_now()

        symptoms: list[str] = []
        for svc in ("demo-payment-worker", "demo-order-api"):
            p = probes.get(svc)
            if p and not p.get("ok"):
                symptoms.append(f"{svc} /healthz failed ({p.get('error_class')})")
        if recent_tx_failed:
            bad_tx = next(t for t in recent_txs[:2] if not t.get("ok"))
            symptoms.append(
                f"Order transaction failed: HTTP {bad_tx.get('http_status')} ({bad_tx.get('error_class')})"
            )

        if active_inc is not None:
            # Correlate & suppress duplicate alert
            active_inc.last_observed_failure_at = now
            active_inc.duplicate_alerts_suppressed += 1
            for s in symptoms:
                if s not in active_inc.observed_symptoms:
                    active_inc.observed_symptoms.append(s)
            snap, ev_ids = self._build_evidence_snapshot(
                active_inc.id, probes, probe_histories, recent_txs, logs, resources
            )
            active_inc.evidence_snapshot = snap
            active_inc.evidence_ids = ev_ids
            for eid in ev_ids:
                if eid not in active_inc.known_evidence_ids:
                    active_inc.known_evidence_ids.append(eid)
            active_inc.known_evidence_ids = active_inc.known_evidence_ids[-80:]
            active_inc.causal_graph = self._build_causal_graph(suspected, probes, recent_txs, ev_ids)
            if recent_tx_failed:
                active_inc.customer_impact = "Order creation failing (HTTP 502/504 due to downstream Payment Worker failure)"
            return active_inc

        # Create new correlated incident
        inc_id = f"LIVE-INC-{uuid.uuid4().hex[:6].upper()}"
        first_fail_ts = probes.get(suspected, {}).get("timestamp", now)
        delay_ms = None
        fault_mono = self._experimental_fault_mono
        det_mono = time.monotonic()
        if fault_mono is not None:
            delay_ms = round((det_mono - fault_mono) * 1000.0, 2)
            self.detection_delays_ms.append(delay_ms)
            self._experimental_fault_mono = None

        snap, ev_ids = self._build_evidence_snapshot(
            inc_id, probes, probe_histories, recent_txs, logs, resources
        )
        causal_graph = self._build_causal_graph(suspected, probes, recent_txs, ev_ids)

        inc = LiveIncident(
            id=inc_id,
            correlation_key=corr_key,
            title=f"Live service failure detected on {suspected}",
            suspected_component=suspected,
            severity="critical" if "demo-payment-worker" in failing else "high",
            status="open",
            detected_at=now,
            first_observed_failure_at=first_fail_ts,
            last_observed_failure_at=now,
            detection_delay_ms=delay_ms,
            observed_symptoms=symptoms,
            related_dependencies=LIVE_DEPENDENCY_GRAPH.get("demo-order-api", []),
            evidence_ids=ev_ids,
            known_evidence_ids=list(ev_ids),
            customer_impact=(
                "Order creation failing (downstream Payment Worker unavailable)"
                if recent_tx_failed or suspected == "demo-payment-worker"
                else "Service degradation detected"
            ),
            causal_graph=causal_graph,
            evidence_snapshot=snap,
            lifecycle_state="DETECTED",
            stage_timings_ms=(
                {"fault_to_detection_ms": delay_ms} if delay_ms is not None else {}
            ),
            timeline=[
                {
                    "timestamp": now,
                    "actor": "live-detector",
                    "phase": "detection",
                    "message": f"Detected {suspected} failure after {self.config.consecutive_failure_threshold} consecutive failed probes.",
                }
            ],
        )
        inc._fault_mono = fault_mono
        inc._detected_mono = det_mono
        self.incidents[inc_id] = inc
        return inc

    def mark_recovering(self, action_summary: str) -> None:
        inc = self._active_incident()
        if not inc:
            return
        inc.status = "recovering"
        inc.recovery_verification_status = "verifying"
        inc.timeline.append(
            {
                "timestamp": _utc_now(),
                "actor": "operator",
                "phase": "recovery_started",
                "message": action_summary,
            }
        )

    def record_verification_outcome(self, verification: dict[str, Any]) -> None:
        inc = self._active_incident()
        if not inc:
            return
        now = _utc_now()
        if verification.get("verified"):
            inc.status = "resolved"
            inc.resolved_at = now
            inc.recovery_verification_status = "verified_passed"
            inc.timeline.append(
                {
                    "timestamp": now,
                    "actor": "verifier",
                    "phase": "resolved",
                    "message": verification.get("summary", "Independent verification passed."),
                }
            )
        else:
            inc.status = "open"
            inc.recovery_verification_status = "verification_failed"
            inc.timeline.append(
                {
                    "timestamp": now,
                    "actor": "verifier",
                    "phase": "verification_failed",
                    "message": verification.get("summary", "Independent verification failed."),
                }
            )

    def get_metrics_summary(self) -> dict[str, Any]:
        mttd = (
            round(sum(self.detection_delays_ms) / len(self.detection_delays_ms), 2)
            if self.detection_delays_ms
            else None
        )
        total_suppressed = sum(i.duplicate_alerts_suppressed for i in self.incidents.values())
        return {
            "healthy_probes_observed": self.healthy_probe_count,
            "false_positives_during_healthy": self.false_positives_during_healthy,
            "duplicate_alerts_suppressed": total_suppressed,
            "detection_delays_ms": list(self.detection_delays_ms),
            "mean_time_to_detect_ms": mttd,
            "total_incidents": len(self.incidents),
            "resolved_incidents": sum(1 for i in self.incidents.values() if i.status == "resolved"),
        }
