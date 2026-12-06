from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
import time
from typing import Any
import uuid

from pydantic import BaseModel, Field

from .incident_events import IncidentEventStore
from .live_detector import LiveIncident
from .live_investigation_schema import LiveActionType, LiveInvestigationResult
from .live_supervisor import ALLOWED_SERVICES, ProcessSupervisor
from .memory import IncidentMemoryStore


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class LiveOperatingMode(str, Enum):
    OBSERVE = "observe"
    COPILOT = "copilot"
    AUTONOMOUS = "autonomous"


class RecoveryLifecycleState(str, Enum):
    DETECTED = "DETECTED"
    INVESTIGATING = "INVESTIGATING"
    INVESTIGATION_VALIDATED = "INVESTIGATION_VALIDATED"
    POLICY_CHECKING = "POLICY_CHECKING"
    AWAITING_APPROVAL = "AWAITING_APPROVAL"
    BLOCKED = "BLOCKED"
    EXECUTING = "EXECUTING"
    VERIFYING = "VERIFYING"
    RESOLVED = "RESOLVED"
    RECOVERY_FAILED = "RECOVERY_FAILED"
    ESCALATED = "ESCALATED"
    CANCELLED = "CANCELLED"


ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "DETECTED": {"INVESTIGATING", "CANCELLED", "ESCALATED"},
    "INVESTIGATING": {"INVESTIGATION_VALIDATED", "POLICY_CHECKING", "BLOCKED", "ESCALATED", "CANCELLED"},
    "INVESTIGATION_VALIDATED": {"POLICY_CHECKING", "AWAITING_APPROVAL", "BLOCKED", "EXECUTING", "ESCALATED", "CANCELLED"},
    "POLICY_CHECKING": {"AWAITING_APPROVAL", "BLOCKED", "EXECUTING", "ESCALATED", "CANCELLED"},
    "AWAITING_APPROVAL": {"EXECUTING", "BLOCKED", "ESCALATED", "CANCELLED", "POLICY_CHECKING"},
    "BLOCKED": {"INVESTIGATION_VALIDATED", "AWAITING_APPROVAL", "POLICY_CHECKING", "EXECUTING", "ESCALATED", "CANCELLED"},
    "EXECUTING": {"VERIFYING", "RECOVERY_FAILED", "ESCALATED", "CANCELLED"},
    "VERIFYING": {"RESOLVED", "RECOVERY_FAILED", "ESCALATED", "CANCELLED"},
    "RECOVERY_FAILED": {"ESCALATED", "AWAITING_APPROVAL", "EXECUTING", "CANCELLED"},
    "ESCALATED": {"AWAITING_APPROVAL", "EXECUTING", "RESOLVED", "CANCELLED"},
    "RESOLVED": set(),
    "CANCELLED": set(),
}


LIVE_ACTION_REGISTRY: dict[LiveActionType, dict[str, Any]] = {
    LiveActionType.RESTART_DEMO_PAYMENT_WORKER: {
        "mutating": True,
        "allowed_targets": {"demo-payment-worker"},
        "description": "Restart supervised demo-payment-worker subprocess",
    },
    LiveActionType.COLLECT_ADDITIONAL_EVIDENCE: {
        "mutating": False,
        "allowed_targets": {"none", "demo-payment-worker", "demo-order-api"},
        "description": "Collect additional probes without mutating processes",
    },
    LiveActionType.REQUEST_HUMAN_REVIEW: {
        "mutating": False,
        "allowed_targets": {"none", "demo-payment-worker", "demo-order-api"},
        "description": "Escalate to human operator for review",
    },
    LiveActionType.NO_ACTION: {
        "mutating": False,
        "allowed_targets": {"none", "demo-payment-worker", "demo-order-api"},
        "description": "No infrastructure change required",
    },
}


class PolicyCheckResult(BaseModel):
    rule: str
    passed: bool
    detail: str


class LivePolicyDecision(BaseModel):
    decision_id: str
    incident_id: str
    action: LiveActionType
    target: str
    status: str  # "allow" | "deny" | "approval_required"
    checks: list[PolicyCheckResult] = Field(default_factory=list)
    evidence_references: list[str] = Field(default_factory=list)
    decided_at: str
    explanation: str
    policy_version: str = "1.0.0"


class PendingApproval(BaseModel):
    approval_id: str
    incident_id: str
    investigation_id: str
    snapshot_id: str = ""
    recommendation_version: int = 1
    evidence_hash: str
    action: LiveActionType
    target: str
    created_at: str
    expires_at_mono: float
    status: str = "pending"  # "pending" | "approved" | "rejected" | "expired" | "revoked"
    approved_by: str | None = None
    approved_at: str | None = None


@dataclass
class RecoveryLimitsConfig:
    max_auto_attempts_per_incident: int = 1
    service_cooldown_seconds: float = 15.0
    circuit_breaker_failure_threshold: int = 2
    approval_ttl_seconds: float = 300.0
    evidence_max_age_seconds: float = 60.0
    overall_recovery_deadline_seconds: float = 25.0


class LiveSafetyPolicyEngine:
    """
    Independent deterministic safety guardian for Live Infrastructure Lab recovery.
    Gemini proposes actions; ONLY this engine authorizes execution.
    """

    def __init__(self, limits: RecoveryLimitsConfig | None = None) -> None:
        self.limits = limits or RecoveryLimitsConfig()
        self._last_restart_mono: dict[str, float] = {}
        self.consecutive_recovery_failures: int = 0
        self.circuit_breaker_open: bool = False

    def record_restart_attempt(self, target: str) -> None:
        self._last_restart_mono[target] = time.monotonic()

    def record_recovery_outcome(self, verified: bool) -> None:
        if verified:
            self.consecutive_recovery_failures = 0
        else:
            self.consecutive_recovery_failures += 1
            if self.consecutive_recovery_failures >= self.limits.circuit_breaker_failure_threshold:
                self.circuit_breaker_open = True

    def reset_circuit_breaker(self) -> None:
        self.consecutive_recovery_failures = 0
        self.circuit_breaker_open = False

    def evaluate(
        self,
        incident: LiveIncident,
        investigation: LiveInvestigationResult,
        mode: LiveOperatingMode,
        emergency_stop: bool,
        lab_active: bool,
        fresh_target_probe: dict[str, Any] | None,
        service_busy: bool,
        has_valid_approval: bool = False,
        is_manual_override: bool = False,
    ) -> LivePolicyDecision:
        checks: list[PolicyCheckResult] = []
        action = investigation.proposed_recovery_action
        target = investigation.recovery_target
        now_utc = _utc_now()

        def add(rule: str, ok: bool, detail: str) -> None:
            checks.append(PolicyCheckResult(rule=rule, passed=ok, detail=detail))

        # 1. Incident active & unresolved
        add(
            "INCIDENT_ACTIVE",
            incident.status in ("open", "reopened", "recovering") and incident.lifecycle_state not in ("RESOLVED", "CANCELLED"),
            f"Incident status={incident.status}, lifecycle={incident.lifecycle_state}",
        )
        # 2. Lab active
        add("LAB_ACTIVE", lab_active, f"Live Lab active={lab_active}")
        # 3. Emergency stop inactive
        add("EMERGENCY_STOP_INACTIVE", not emergency_stop, f"Emergency Stop active={emergency_stop}")
        # 4. Circuit breaker closed
        add(
            "CIRCUIT_BREAKER_CLOSED",
            not self.circuit_breaker_open,
            f"Circuit breaker open={self.circuit_breaker_open} (failures={self.consecutive_recovery_failures})",
        )
        # 5. Action in strict registry & mutating check
        reg = LIVE_ACTION_REGISTRY.get(action)
        add("ACTION_ALLOWLISTED", reg is not None, f"Action '{action.value}' in registry={reg is not None}")
        if action != LiveActionType.RESTART_DEMO_PAYMENT_WORKER:
            add("NON_MUTATING_ACTION", False, f"Action '{action.value}' is non-mutating; no restart permitted.")
            return LivePolicyDecision(
                decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
                incident_id=incident.id,
                action=action,
                target=target,
                status="deny",
                checks=checks,
                evidence_references=investigation.supporting_evidence_ids,
                decided_at=now_utc,
                explanation=f"Action '{action.value}' does not authorize automated process restart.",
            )

        # 6. Target authorized & supervisor-owned
        add(
            "AUTHORIZED_TARGET",
            target == "demo-payment-worker" and target in ALLOWED_SERVICES,
            f"Target='{target}' (only demo-payment-worker permitted)",
        )
        # 7. Validated Gemini investigation required for autonomous execution (never fallback or advisory Adaption!)
        if not is_manual_override:
            is_adaption = investigation.provider == "adaption_cloud"
            add(
                "GEMINI_PROVIDER_VALIDATED",
                investigation.provider == "gemini" and investigation.validation_passed,
                (
                    "Adaption cloud provider is advisory-only; autonomous execution blocked"
                    if is_adaption
                    else f"Provider={investigation.provider}, validation_passed={investigation.validation_passed}"
                ),
            )
        else:
            add(
                "OPERATOR_AUTHORIZED_MANUAL",
                True,
                "Manual operator execution authorized",
            )

        # 8. Evidence IDs valid & belong to the EXACT snapshot supplied to this investigation
        exact_snap = (
            incident.investigated_snapshots.get(investigation.snapshot_id)
            if investigation.snapshot_id
            else None
        ) or incident.evidence_snapshot
        snap_ids = {r.evidence_id for r in exact_snap.evidence_records} if exact_snap else set()
        ev_valid = bool(
            exact_snap is not None
            and exact_snap.incident_id == incident.id
            and (
                not investigation.snapshot_digest
                or not exact_snap.content_digest
                or investigation.snapshot_digest == exact_snap.content_digest
            )
            and investigation.supporting_evidence_ids
            and all(eid in snap_ids for eid in investigation.supporting_evidence_ids)
        )
        add(
            "EVIDENCE_GROUNDED",
            ev_valid,
            f"Exact snapshot={exact_snap.snapshot_id if exact_snap else None} matches incident={exact_snap.incident_id if exact_snap else None}, cited={len(investigation.supporting_evidence_ids)}",
        )

        # 9. Evidence recency
        ev_recent = False
        if exact_snap is not None:
            try:
                gen_dt = datetime.fromisoformat(exact_snap.generated_at)
                age = (datetime.now(timezone.utc) - gen_dt).total_seconds()
                ev_recent = age <= self.limits.evidence_max_age_seconds
            except Exception:
                ev_recent = False
        add("EVIDENCE_RECENT", ev_recent, f"Evidence age within {self.limits.evidence_max_age_seconds}s")

        # 10. Fresh independent probe confirms target is actually failing (never restart healthy worker or timeout with healthy /healthz!)
        probe_failing = bool(fresh_target_probe is not None and not fresh_target_probe.get("ok", True))
        add(
            "FRESH_PROBE_CONFIRMS_UNHEALTHY",
            probe_failing,
            f"Fresh {target} /healthz ok={fresh_target_probe.get('ok') if fresh_target_probe else None} err={fresh_target_probe.get('error_class') if fresh_target_probe else None}",
        )

        # 11. Concurrency guard
        add("NO_CONCURRENT_RECOVERY", not service_busy, f"Service recovery lock busy={service_busy}")

        # 12. Retry limit
        if not is_manual_override:
            add(
                "RETRY_LIMIT_OK",
                incident.recovery_attempts < self.limits.max_auto_attempts_per_incident,
                f"Attempts={incident.recovery_attempts}/{self.limits.max_auto_attempts_per_incident}",
            )

        # 13. Cooldown expired (for autonomous)
        if not is_manual_override:
            last_ts = self._last_restart_mono.get(target, 0.0)
            elapsed = time.monotonic() - last_ts
            cooldown_ok = last_ts == 0.0 or elapsed >= self.limits.service_cooldown_seconds
            add(
                "COOLDOWN_EXPIRED",
                cooldown_ok,
                f"Elapsed since last restart={round(elapsed, 1)}s (min {self.limits.service_cooldown_seconds}s)",
            )

        all_hard_passed = all(c.passed for c in checks)
        if not all_hard_passed:
            failed_names = [c.rule for c in checks if not c.passed]
            return LivePolicyDecision(
                decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
                incident_id=incident.id,
                action=action,
                target=target,
                status="deny",
                checks=checks,
                evidence_references=investigation.supporting_evidence_ids,
                decided_at=now_utc,
                explanation=f"Blocked by safety policy: {', '.join(failed_names)}",
            )

        # Operating mode gate
        if is_manual_override or has_valid_approval:
            return LivePolicyDecision(
                decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
                incident_id=incident.id,
                action=action,
                target=target,
                status="allow",
                checks=checks,
                evidence_references=investigation.supporting_evidence_ids,
                decided_at=now_utc,
                explanation="All safety checks passed and explicit operator authorization confirmed.",
            )

        if mode == LiveOperatingMode.OBSERVE:
            return LivePolicyDecision(
                decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
                incident_id=incident.id,
                action=action,
                target=target,
                status="deny",
                checks=checks + [PolicyCheckResult(rule="MODE_ALLOWS_AUTO", passed=False, detail="Mode is OBSERVE")],
                evidence_references=investigation.supporting_evidence_ids,
                decided_at=now_utc,
                explanation="OBSERVE mode: automatic recovery disabled; monitoring and investigation only.",
            )

        if mode == LiveOperatingMode.COPILOT:
            return LivePolicyDecision(
                decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
                incident_id=incident.id,
                action=action,
                target=target,
                status="approval_required",
                checks=checks + [PolicyCheckResult(rule="COPILOT_APPROVAL_REQUIRED", passed=True, detail="Awaiting operator approval")],
                evidence_references=investigation.supporting_evidence_ids,
                decided_at=now_utc,
                explanation="COPILOT mode: all safety checks passed; operator approval required before execution.",
            )

        # AUTONOMOUS mode
        return LivePolicyDecision(
            decision_id=f"POL-{uuid.uuid4().hex[:8].upper()}",
            incident_id=incident.id,
            action=action,
            target=target,
            status="allow",
            checks=checks + [PolicyCheckResult(rule="AUTONOMOUS_MODE_AUTHORIZED", passed=True, detail="AUTONOMOUS mode active")],
            evidence_references=investigation.supporting_evidence_ids,
            decided_at=now_utc,
            explanation="AUTONOMOUS mode: all deterministic safety checks passed; authorized for execution.",
        )


class LiveRecoveryOrchestrator:
    """
    Coordinates Live Lab operating modes, Emergency Stop, Copilot approvals,
    policy evaluation, guarded subprocess restart, and independent verification.
    """

    def __init__(
        self,
        supervisor: ProcessSupervisor,
        memory_store: IncidentMemoryStore | None = None,
        limits: RecoveryLimitsConfig | None = None,
        event_store: IncidentEventStore | None = None,
    ) -> None:
        self.supervisor = supervisor
        self.memory = memory_store
        self.event_store = event_store
        self.policy = LiveSafetyPolicyEngine(limits)
        self.mode: LiveOperatingMode = LiveOperatingMode.OBSERVE
        self.emergency_stop: bool = False
        self.pending_approvals: dict[str, PendingApproval] = {}
        self._service_locks: dict[str, asyncio.Lock] = {
            "demo-payment-worker": asyncio.Lock(),
            "demo-order-api": asyncio.Lock(),
        }
        self._recovery_tasks: dict[str, asyncio.Task[None]] = {}
        self.stats = {
            "auto_recovery_success": 0,
            "auto_recovery_failed": 0,
            "manual_recovery_success": 0,
            "manual_recovery_failed": 0,
            "blocked_recommendations": 0,
            "human_interventions": 0,
            "resolution_durations_ms": [],
        }

    def transition_state(self, inc: LiveIncident, next_state: RecoveryLifecycleState, actor: str, reason: str) -> bool:
        curr = inc.lifecycle_state
        if next_state.value not in ALLOWED_TRANSITIONS.get(curr, set()):
            return False
        inc.lifecycle_state = next_state.value
        inc.timeline.append(
            {
                "timestamp": _utc_now(),
                "actor": actor,
                "phase": next_state.value.lower(),
                "message": reason,
            }
        )
        return True

    def set_mode(self, next_mode: LiveOperatingMode, confirm_autonomous: bool = False, actor: str = "operator") -> None:
        if next_mode == LiveOperatingMode.AUTONOMOUS and not confirm_autonomous:
            raise ValueError("Enabling AUTONOMOUS mode requires explicit confirm_autonomous=True.")
        if next_mode == LiveOperatingMode.AUTONOMOUS and self.emergency_stop:
            raise ValueError("Cannot enable AUTONOMOUS mode while Emergency Stop is active.")
        prev = self.mode
        self.mode = next_mode
        if next_mode != LiveOperatingMode.COPILOT:
            self._revoke_pending_approvals("Operating mode changed")
        if self.memory:
            self.memory.add_audit(
                actor=actor,
                action="live_lab_mode_change",
                target="live-recovery-orchestrator",
                outcome=next_mode.value,
                details=f"Changed Live Lab operating mode from {prev.value} to {next_mode.value}",
            )

    def set_emergency_stop(self, active: bool, actor: str = "operator") -> None:
        self.emergency_stop = active
        if active:
            self._revoke_pending_approvals("Emergency Stop activated")
            if self.mode == LiveOperatingMode.AUTONOMOUS:
                self.mode = LiveOperatingMode.OBSERVE
        if self.memory:
            self.memory.add_audit(
                actor=actor,
                action="live_lab_emergency_stop",
                target="live-recovery-orchestrator",
                outcome="activated" if active else "cleared",
                details=f"Emergency Stop set to {active}",
            )

    def _revoke_pending_approvals(self, reason: str) -> None:
        for app in self.pending_approvals.values():
            if app.status == "pending":
                app.status = "revoked"

    async def process_investigation_result(
        self,
        monitor: Any,
        inc: LiveIncident,
        investigation: LiveInvestigationResult,
    ) -> None:
        """Called once an investigation completes; runs policy check and routes by operating mode."""
        if inc.lifecycle_state in ("RESOLVED", "CANCELLED", "EXECUTING", "VERIFYING"):
            return

        self.transition_state(
            inc,
            RecoveryLifecycleState.INVESTIGATION_VALIDATED if investigation.validation_passed else RecoveryLifecycleState.BLOCKED,
            actor=f"{investigation.provider}:{investigation.model_id}",
            reason=f"Investigation completed ({investigation.status}, validation_passed={investigation.validation_passed})",
        )

        if inc.lifecycle_state == "BLOCKED":
            self.stats["blocked_recommendations"] += 1
            return

        self.transition_state(
            inc,
            RecoveryLifecycleState.POLICY_CHECKING,
            actor="safety-policy",
            reason="Evaluating deterministic recovery safety policy checks.",
        )

        t_pol = time.monotonic()
        fresh_probe = await monitor.probe_service("demo-payment-worker")
        decision = self.policy.evaluate(
            incident=inc,
            investigation=investigation,
            mode=self.mode,
            emergency_stop=self.emergency_stop,
            lab_active=monitor.lab_active,
            fresh_target_probe=fresh_probe,
            service_busy=self._service_locks["demo-payment-worker"].locked(),
        )
        inc.stage_timings_ms["policy_ms"] = round((time.monotonic() - t_pol) * 1000.0, 2)
        inc.policy_decision = decision.model_dump()

        if self.memory:
            self.memory.add_audit(
                actor="safety-policy",
                action="live_lab_policy_evaluation",
                target=decision.target,
                outcome=decision.status,
                details=decision.explanation,
                incident_id=inc.id,
            )
        if self.event_store:
            self.event_store.append_event(
                inc.id,
                "safety_policy_decision",
                decision.model_dump(mode="json"),
                first_observed_failure_at=inc.first_observed_failure_at,
            )

        if decision.status == "deny":
            self.stats["blocked_recommendations"] += 1
            self.transition_state(inc, RecoveryLifecycleState.BLOCKED, "safety-policy", decision.explanation)
            return

        if decision.status == "approval_required":
            ev_hash = monitor._evidence_hash(inc)
            app = PendingApproval(
                approval_id=f"APR-{uuid.uuid4().hex[:8].upper()}",
                incident_id=inc.id,
                investigation_id=investigation.investigation_id,
                snapshot_id=investigation.snapshot_id,
                recommendation_version=investigation.recommendation_version,
                evidence_hash=ev_hash,
                action=decision.action,
                target=decision.target,
                created_at=_utc_now(),
                expires_at_mono=time.monotonic() + self.policy.limits.approval_ttl_seconds,
            )
            self.pending_approvals[inc.id] = app
            inc.pending_approval = app.model_dump()
            self.transition_state(
                inc,
                RecoveryLifecycleState.AWAITING_APPROVAL,
                "safety-policy",
                f"Copilot approval {app.approval_id} created (TTL {self.policy.limits.approval_ttl_seconds}s).",
            )
            return

        if decision.status == "allow":
            await self.execute_guarded_recovery(
                monitor=monitor,
                inc=inc,
                actor="autonomous-recovery",
                is_autonomous=True,
            )

    async def approve_pending(self, monitor: Any, incident_id: str, approval_id: str | None = None) -> dict[str, Any]:
        inc = monitor.detector.incidents.get(incident_id)
        if not inc:
            raise KeyError("Incident not found")
        app = self.pending_approvals.get(incident_id)
        if not app or app.status != "pending":
            raise ValueError("No pending approval for this incident")
        if approval_id and app.approval_id != approval_id:
            raise ValueError("Approval ID mismatch (stale approval)")
        if time.monotonic() > app.expires_at_mono:
            app.status = "expired"
            inc.pending_approval = app.model_dump()
            raise ValueError("Approval has expired")
        if app.evidence_hash != monitor._evidence_hash(inc) or (
            inc.investigation
            and (
                app.investigation_id != inc.investigation.investigation_id
                or app.recommendation_version != inc.recommendation_version
            )
        ):
            app.status = "revoked"
            inc.pending_approval = app.model_dump()
            raise ValueError("Incident evidence or investigation changed; approval is stale")
        if self.emergency_stop:
            raise ValueError("Emergency Stop is active; cannot execute approval")
        if self.mode != LiveOperatingMode.COPILOT:
            app.status = "revoked"
            inc.pending_approval = app.model_dump()
            raise ValueError("Operating mode changed from COPILOT; pending approval revoked")
        if inc.investigation and inc.investigation.provider == "adaption_cloud":
            app.status = "revoked"
            inc.pending_approval = app.model_dump()
            raise ValueError("Adaption cloud recommendations are advisory-only and cannot be approved for recovery execution.")

        app.status = "approved"
        app.approved_by = "operator"
        app.approved_at = _utc_now()
        inc.pending_approval = app.model_dump()
        self.stats["human_interventions"] += 1
        if inc._detected_mono is not None:
            inc.stage_timings_ms["approval_wait_ms"] = round((time.monotonic() - inc._detected_mono) * 1000.0, 2)

        if self.memory:
            self.memory.add_audit(
                actor="operator",
                action="live_lab_approve_recovery",
                target=app.target,
                outcome="approved",
                details=f"Operator approved {app.approval_id} for {app.action.value}",
                incident_id=inc.id,
            )

        return await self.execute_guarded_recovery(
            monitor=monitor,
            inc=inc,
            actor="operator-copilot",
            is_autonomous=False,
        )

    def reject_pending(self, monitor: Any, incident_id: str) -> LiveIncident:
        inc = monitor.detector.incidents.get(incident_id)
        if not inc:
            raise KeyError("Incident not found")
        app = self.pending_approvals.get(incident_id)
        if app and app.status == "pending":
            app.status = "rejected"
            inc.pending_approval = app.model_dump()
        self.stats["human_interventions"] += 1
        self.transition_state(inc, RecoveryLifecycleState.ESCALATED, "operator", "Operator rejected proposed recovery; escalated.")
        if self.memory:
            self.memory.add_audit(
                actor="operator",
                action="live_lab_reject_recovery",
                target=inc.suspected_component,
                outcome="rejected",
                details=f"Operator rejected recovery for {inc.id}",
                incident_id=inc.id,
            )
        return inc

    async def execute_guarded_recovery(
        self,
        monitor: Any,
        inc: LiveIncident | None,
        actor: str,
        is_autonomous: bool,
    ) -> dict[str, Any]:
        """Single guarded execution + independent verification path used by manual, copilot, and autonomous recovery."""
        target = "demo-payment-worker"
        lock = self._service_locks[target]
        if lock.locked():
            raise RuntimeError(f"Recovery already in progress for {target}")

        async with lock:
            action_id = f"ACT-{uuid.uuid4().hex[:8].upper()}"
            if inc is not None:
                # Fresh independent safety check immediately before execution
                if self.emergency_stop and is_autonomous:
                    self.transition_state(inc, RecoveryLifecycleState.BLOCKED, "safety-policy", "Emergency Stop active before execution.")
                    return {"executed": False, "reason": "Emergency Stop active"}
                if is_autonomous and (self.mode != LiveOperatingMode.AUTONOMOUS or not monitor.lab_active):
                    self.transition_state(inc, RecoveryLifecycleState.BLOCKED, "safety-policy", "Autonomous mode or lab no longer active before execution.")
                    return {"executed": False, "reason": "Autonomous mode or lab inactive"}

                self.transition_state(
                    inc,
                    RecoveryLifecycleState.EXECUTING,
                    actor,
                    f"[{action_id}] Executing authorized restart of {target}.",
                )
                inc.recovery_attempts += 1
                inc.status = "recovering"
                inc.recovery_verification_status = "verifying"

            self.policy.record_restart_attempt(target)
            old_info = self.supervisor.get_process_info(target)
            t_exec = time.monotonic()
            try:
                restart_res = await self.supervisor.restart_service(target)
            except Exception as exc:
                self.policy.record_recovery_outcome(False)
                if inc is not None:
                    self.transition_state(
                        inc,
                        RecoveryLifecycleState.RECOVERY_FAILED,
                        actor,
                        f"[{action_id}] Restart failed: {exc}",
                    )
                    self.transition_state(
                        inc,
                        RecoveryLifecycleState.ESCALATED,
                        "safety-policy",
                        f"[{action_id}] Escalated after restart error: {exc}",
                    )
                    inc.status = "escalated"
                if is_autonomous:
                    self.stats["auto_recovery_failed"] += 1
                else:
                    self.stats["manual_recovery_failed"] += 1
                return {"executed": False, "action_id": action_id, "error": str(exc)}
            exec_ms = round((time.monotonic() - t_exec) * 1000.0, 2)

            if inc is not None and self.event_store:
                self.event_store.append_event(
                    inc.id,
                    "recovery_executed",
                    {
                        "action_id": action_id,
                        "actor": actor,
                        "target": target,
                        "old_pid": old_info.get("pid"),
                        "new_pid": restart_res.get("pid"),
                        "execution_ms": exec_ms,
                    },
                    first_observed_failure_at=inc.first_observed_failure_at,
                )

            if self.memory:
                self.memory.add_audit(
                    actor=actor,
                    action="restart_demo_payment_worker",
                    target=target,
                    outcome="executed",
                    details=f"[{action_id}] Restarted {target} pid={restart_res.get('pid')} in {exec_ms}ms",
                    incident_id=inc.id if inc else None,
                )

            if inc is not None:
                inc.stage_timings_ms["execution_ms"] = exec_ms
                self.transition_state(
                    inc,
                    RecoveryLifecycleState.VERIFYING,
                    "verifier",
                    f"[{action_id}] Running 3 consecutive independent full-stack verification checks.",
                )

            await asyncio.sleep(0.8)
            t_ver = time.monotonic()
            verification = await monitor.verify_recovery(consecutive_required=3, timeout_seconds=15.0)
            ver_ms = round((time.monotonic() - t_ver) * 1000.0, 2)

            self.policy.record_recovery_outcome(bool(verification.get("verified")))

            if inc is not None:
                inc.stage_timings_ms["verification_ms"] = ver_ms
                inc.verification_result = {**verification, "action_id": action_id, "incident_id": inc.id}
                if self.event_store:
                    self.event_store.append_event(
                        inc.id,
                        "independent_verification",
                        {"action_id": action_id, **verification},
                        first_observed_failure_at=inc.first_observed_failure_at,
                    )
                if verification.get("verified"):
                    self.transition_state(
                        inc,
                        RecoveryLifecycleState.RESOLVED,
                        "verifier",
                        f"[{action_id}] {verification['summary']}",
                    )
                    if inc._fault_mono is not None:
                        total_ms = round((time.monotonic() - inc._fault_mono) * 1000.0, 2)
                        inc.stage_timings_ms["fault_to_resolution_ms"] = total_ms
                        self.stats["resolution_durations_ms"].append(total_ms)
                    if is_autonomous:
                        self.stats["auto_recovery_success"] += 1
                    else:
                        self.stats["manual_recovery_success"] += 1
                else:
                    self.transition_state(
                        inc,
                        RecoveryLifecycleState.RECOVERY_FAILED,
                        "verifier",
                        f"[{action_id}] {verification['summary']}",
                    )
                    self.transition_state(
                        inc,
                        RecoveryLifecycleState.ESCALATED,
                        "safety-policy",
                        f"[{action_id}] Escalated after failed verification (circuit_breaker_open={self.policy.circuit_breaker_open}).",
                    )
                    inc.status = "escalated"
                    if is_autonomous:
                        self.stats["auto_recovery_failed"] += 1
                    else:
                        self.stats["manual_recovery_failed"] += 1

                if self.event_store:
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
                            "investigation": inc.investigation.model_dump() if inc.investigation else None,
                            "policy_decision": inc.policy_decision,
                            "verification_result": inc.verification_result,
                        },
                    )

            return {
                "executed": True,
                "action_id": action_id,
                "restart_result": restart_res,
                "verification": verification,
            }

    def get_status_snapshot(self) -> dict[str, Any]:
        res_list = self.stats["resolution_durations_ms"]
        mttr_ms = round(sum(res_list) / len(res_list), 2) if res_list else None
        return {
            "mode": self.mode.value,
            "emergency_stop": self.emergency_stop,
            "circuit_breaker_open": self.policy.circuit_breaker_open,
            "consecutive_recovery_failures": self.policy.consecutive_recovery_failures,
            "service_busy": self._service_locks["demo-payment-worker"].locked(),
            "limits": {
                "max_auto_attempts_per_incident": self.policy.limits.max_auto_attempts_per_incident,
                "service_cooldown_seconds": self.policy.limits.service_cooldown_seconds,
                "circuit_breaker_failure_threshold": self.policy.limits.circuit_breaker_failure_threshold,
                "approval_ttl_seconds": self.policy.limits.approval_ttl_seconds,
            },
            "metrics": {
                **{k: v for k, v in self.stats.items() if k != "resolution_durations_ms"},
                "mean_time_to_verified_recovery_ms": mttr_ms,
            },
        }
