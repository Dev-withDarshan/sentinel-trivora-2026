from __future__ import annotations

import asyncio
from datetime import datetime
import uuid

from .ai_investigator import GeminiInvestigator
from .config import settings
from .detector import AnomalyDetector
from .memory import IncidentMemoryStore
from .models import (
    AnalyticsSummary,
    ChaosType,
    Incident,
    IncidentStatus,
    PredictiveWarning,
    RecoveryAction,
    ServiceStatus,
    TimelineEvent,
    VerificationResult,
    utc_now,
)
from .safety import SafetyPolicyEngine
from .telemetry import ClusterSimulator


class SelfHealingOrchestrator:
    """Coordinates telemetry, anomaly detection, AI diagnosis, safety checks, recovery, and verification."""

    def __init__(self) -> None:
        self.simulator = ClusterSimulator()
        self.detector = AnomalyDetector()
        self.memory = IncidentMemoryStore(settings.sentinel_db_path)
        self.investigator = GeminiInvestigator(self.memory)
        self.safety = SafetyPolicyEngine()
        self.operation_mode: str = settings.sentinel_mode
        self.incidents: dict[str, Incident] = {}
        self.predictive_warnings: list[PredictiveWarning] = []
        self._verifying_ticks: dict[str, int] = {}
        self._auto_healed_count: int = 0
        self._human_approved_count: int = 0
        self._lock = asyncio.Lock()

    def _add_timeline(
        self,
        inc: Incident,
        phase: str,
        actor: str,
        message: str,
        details: dict | None = None,
    ) -> None:
        inc.timeline.append(
            TimelineEvent(
                timestamp=utc_now(),
                phase=phase,
                actor=actor,
                message=message,
                details=details or {},
            )
        )
        inc.updated_at = utc_now()

    def _pick_root_anomalous_service(
        self, anomalies: list[tuple[str, str, list[str]]]
    ) -> list[tuple[str, str, list[str]]]:
        """Correlate cascading failures: prioritize services with active faults or leaf dependencies."""
        anomalous_ids = {sid for sid, _, _ in anomalies}
        prioritized: list[tuple[str, str, list[str]]] = []
        for sid, sev, sigs in anomalies:
            svc = self.simulator.services[sid]
            has_anomalous_dep = any(dep in anomalous_ids for dep in svc.dependencies)
            if svc.active_fault or not has_anomalous_dep:
                prioritized.append((sid, sev, sigs))
        return prioritized or anomalies

    def _active_incident_for(self, service_id: str) -> Incident | None:
        for inc in self.incidents.values():
            if inc.service_id == service_id and inc.status not in (
                IncidentStatus.RESOLVED,
                IncidentStatus.ROLLED_BACK,
                IncidentStatus.ESCALATED,
            ):
                return inc
        return None

    async def step_cycle(self) -> None:
        async with self._lock:
            self.simulator.tick()
            self.predictive_warnings = self.detector.detect_predictive_warnings(self.simulator.services)

            # 1. Advance any incidents currently in VERIFYING state
            for inc_id, ticks in list(self._verifying_ticks.items()):
                inc = self.incidents.get(inc_id)
                if not inc or inc.status != IncidentStatus.VERIFYING:
                    self._verifying_ticks.pop(inc_id, None)
                    continue
                self._verifying_ticks[inc_id] = ticks + 1
                if ticks + 1 >= 2:
                    self._complete_verification(inc)
                    self._verifying_ticks.pop(inc_id, None)

            # 2. Detect new anomalies
            anomalies = self.detector.detect_anomalies(self.simulator.services)
            root_anomalies = self._pick_root_anomalous_service(anomalies)

            for sid, severity, signals in root_anomalies:
                if self._active_incident_for(sid) is not None:
                    continue
                # Also skip if any upstream dependency already has an active incident being handled
                svc = self.simulator.services[sid]
                if any(self._active_incident_for(dep) is not None for dep in svc.dependencies):
                    continue

                await self._handle_new_anomaly(sid, severity, signals)

    async def _handle_new_anomaly(
        self, service_id: str, severity: str, signals: list[str]
    ) -> Incident:
        svc = self.simulator.services[service_id]
        inc_id = f"INC-{uuid.uuid4().hex[:6].upper()}"
        now = utc_now()
        inc = Incident(
            id=inc_id,
            title=f"Anomaly detected on {svc.name} ({', '.join(signals[:2])})",
            service_id=service_id,
            status=IncidentStatus.INVESTIGATING,
            severity=severity,
            anomaly_signals=signals,
            created_at=now,
            updated_at=now,
            pre_metrics={
                "latency_ms": svc.latency_ms,
                "error_rate_pct": svc.error_rate_pct,
                "cpu_pct": svc.cpu_pct,
                "memory_pct": svc.memory_pct,
            },
        )
        self._add_timeline(
            inc,
            "detection",
            "detector",
            f"Detected {severity.upper()} anomaly on {service_id}: {', '.join(signals)}",
        )
        self.incidents[inc_id] = inc

        # AI Investigation
        recent_logs = self.simulator.get_recent_logs(service_id=service_id, limit=15)
        diagnosis = self.investigator.investigate(
            service_id=service_id,
            signals=signals,
            services=self.simulator.services,
            recent_logs=recent_logs,
        )
        inc.diagnosis = diagnosis
        self._add_timeline(
            inc,
            "investigation",
            "gemini-ai",
            f"Root cause ({int(diagnosis.confidence * 100)}% conf): {diagnosis.root_cause}",
            {"model": diagnosis.model_used, "blast_radius": diagnosis.blast_radius},
        )

        if not diagnosis.recommended_actions:
            inc.status = IncidentStatus.ESCALATED
            self._add_timeline(inc, "escalation", "healer", "No recovery actions available; escalated.")
            return inc

        action = diagnosis.recommended_actions[0]
        inc.selected_action = action
        decision = self.safety.evaluate(
            action=action,
            operation_mode=self.operation_mode,
            incident_attempts=inc.attempts,
        )
        inc.policy_decision = decision
        self._add_timeline(
            inc,
            "policy_check",
            "safety-policy",
            f"[{decision.policy_rule}] {decision.reason}",
        )

        if decision.allowed_auto:
            self._execute_action(inc, action, actor="healer", is_auto=True)
        else:
            inc.status = IncidentStatus.AWAITING_APPROVAL
            self.memory.add_audit(
                actor="safety-policy",
                action="hold_for_approval",
                target=action.target_service,
                outcome="pending_human",
                details=decision.reason,
                incident_id=inc.id,
            )

        return inc

    def _execute_action(
        self, inc: Incident, action: RecoveryAction, actor: str, is_auto: bool
    ) -> None:
        inc.status = IncidentStatus.EXECUTING
        inc.attempts += 1
        outcome_msg = self.simulator.apply_recovery(action.target_service, action.action_type)
        self.safety.record_execution(action.target_service)
        if is_auto:
            self._auto_healed_count += 1
        else:
            self._human_approved_count += 1

        self._add_timeline(
            inc,
            "execution",
            actor,
            f"Executed {action.action_type.value} on {action.target_service}: {outcome_msg}",
        )
        self.memory.add_audit(
            actor=actor,
            action=action.action_type.value,
            target=action.target_service,
            outcome="executed",
            details=outcome_msg,
            incident_id=inc.id,
        )
        inc.status = IncidentStatus.VERIFYING
        self._verifying_ticks[inc.id] = 0
        self._add_timeline(
            inc,
            "verification",
            "verifier",
            f"Monitoring post-recovery health & SLA metrics on {action.target_service}...",
        )

    def _complete_verification(self, inc: Incident) -> None:
        svc = self.simulator.services[inc.service_id]
        post_lat = svc.latency_ms
        post_err = svc.error_rate_pct
        post_cpu = svc.cpu_pct
        passed = svc.health_check_ok and post_err < 3.0 and post_lat < 160.0 and svc.memory_pct < 82.0

        inc.post_metrics = {
            "latency_ms": post_lat,
            "error_rate_pct": post_err,
            "cpu_pct": post_cpu,
            "memory_pct": svc.memory_pct,
        }
        inc.verification = VerificationResult(
            passed=passed,
            checks_completed=2,
            checks_required=2,
            pre_latency_ms=inc.pre_metrics.get("latency_ms", post_lat),
            post_latency_ms=post_lat,
            pre_error_rate_pct=inc.pre_metrics.get("error_rate_pct", post_err),
            post_error_rate_pct=post_err,
            pre_cpu_pct=inc.pre_metrics.get("cpu_pct", post_cpu),
            post_cpu_pct=post_cpu,
            summary=(
                f"Recovery verified: latency {inc.pre_metrics.get('latency_ms', 0):.0f}ms → {post_lat:.0f}ms, "
                f"errors {inc.pre_metrics.get('error_rate_pct', 0):.1f}% → {post_err:.1f}%."
                if passed
                else f"Verification failed: {inc.service_id} still degraded (lat={post_lat:.0f}ms, err={post_err:.1f}%)."
            ),
        )

        if passed:
            inc.status = IncidentStatus.RESOLVED
            inc.resolved_at = utc_now()
            svc.status = ServiceStatus.HEALTHY
            mttr = self._compute_mttr_sec(inc)
            self._add_timeline(inc, "resolved", "verifier", f"Verified healthy in {mttr:.1f}s. {inc.verification.summary}")
            self.memory.record_incident_resolution(inc, mttr)
            self.memory.add_audit(
                actor="verifier",
                action="verify_recovery",
                target=inc.service_id,
                outcome="passed",
                details=inc.verification.summary,
                incident_id=inc.id,
            )
        else:
            # Try alternative action if available, else escalate
            alt_actions = (
                inc.diagnosis.recommended_actions[1:] if inc.diagnosis else []
            )
            if alt_actions and inc.attempts < 2:
                alt = alt_actions[0]
                inc.selected_action = alt
                inc.status = IncidentStatus.AWAITING_APPROVAL
                self._add_timeline(
                    inc,
                    "fallback",
                    "verifier",
                    f"Primary action did not fully restore SLA; proposing alternative: {alt.title}",
                )
            else:
                inc.status = IncidentStatus.ESCALATED
                self._add_timeline(
                    inc,
                    "escalation",
                    "verifier",
                    "Verification failed after remediation; escalated to on-call engineer.",
                )

    @staticmethod
    def _compute_mttr_sec(inc: Incident) -> float:
        if not inc.resolved_at:
            return 0.0
        try:
            start = datetime.fromisoformat(inc.created_at)
            end = datetime.fromisoformat(inc.resolved_at)
            return max(1.0, (end - start).total_seconds())
        except Exception:
            return 8.0

    async def approve_incident(self, incident_id: str, action_index: int = 0) -> Incident | None:
        async with self._lock:
            inc = self.incidents.get(incident_id)
            if not inc or not inc.diagnosis:
                return None
            actions = inc.diagnosis.recommended_actions
            action = actions[action_index] if 0 <= action_index < len(actions) else inc.selected_action
            if not action:
                return None
            inc.selected_action = action
            self._add_timeline(
                inc,
                "human_approval",
                "human",
                f"Operator approved '{action.title}' on {action.target_service}.",
            )
            self._execute_action(inc, action, actor="human", is_auto=False)
            return inc

    async def reject_incident(self, incident_id: str) -> Incident | None:
        async with self._lock:
            inc = self.incidents.get(incident_id)
            if not inc:
                return None
            inc.status = IncidentStatus.ESCALATED
            self._add_timeline(inc, "rejected", "human", "Operator rejected automated remediation; escalated.")
            self.memory.add_audit(
                actor="human",
                action="reject_remediation",
                target=inc.service_id,
                outcome="escalated",
                details="Operator declined proposed recovery action",
                incident_id=inc.id,
            )
            return inc

    async def inject_chaos(self, chaos_type: ChaosType, target_service: str | None = None) -> dict:
        async with self._lock:
            svc_id, desc = self.simulator.inject_chaos(chaos_type, target_service)
            self.memory.add_audit(
                actor="chaos-lab",
                action=f"inject_{chaos_type.value}",
                target=svc_id,
                outcome="injected",
                details=desc,
            )
            # Advance 2 ticks so metrics visibly spike right away
            self.simulator.tick()
            self.simulator.tick()
            return {"service_id": svc_id, "chaos_type": chaos_type.value, "description": desc}

    async def reset_cluster(self) -> None:
        async with self._lock:
            self.simulator.reset_all()
            self._verifying_ticks.clear()
            for inc in self.incidents.values():
                if inc.status not in (IncidentStatus.RESOLVED, IncidentStatus.ESCALATED):
                    inc.status = IncidentStatus.RESOLVED
                    inc.resolved_at = utc_now()
                    self._add_timeline(inc, "reset", "human", "Cluster reset to nominal state.")

    def get_analytics(self) -> AnalyticsSummary:
        all_inc = list(self.incidents.values())
        resolved = [i for i in all_inc if i.status == IncidentStatus.RESOLVED]
        mttrs = [self._compute_mttr_sec(i) for i in resolved]
        avg_mttr = round(sum(mttrs) / len(mttrs), 1) if mttrs else 0.0
        # Assume manual SRE MTTR averages ~22 minutes per incident
        downtime_prevented_min = round(len(resolved) * max(0.0, 22.0 - (avg_mttr / 60.0)), 1)
        sla_saved = round(downtime_prevented_min * 145.0, 0)
        attempted = len([i for i in all_inc if i.attempts > 0])
        success_rate = round((len(resolved) / attempted) * 100.0, 1) if attempted else 100.0

        return AnalyticsSummary(
            total_incidents=len(all_inc),
            resolved_incidents=len(resolved),
            auto_healed_count=self._auto_healed_count,
            human_approved_count=self._human_approved_count,
            mttr_seconds=avg_mttr,
            estimated_downtime_prevented_min=downtime_prevented_min,
            estimated_sla_saved_usd=sla_saved,
            recovery_success_rate_pct=success_rate,
            ai_mode="live-gemini" if self.investigator.is_live_gemini else "local-fallback",
            operation_mode=self.operation_mode,
        )
