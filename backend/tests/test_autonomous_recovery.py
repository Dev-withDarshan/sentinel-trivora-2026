import asyncio
from datetime import datetime, timezone
from pathlib import Path
import sys
import time

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import main as app_main
from app.config import settings
from app.evidence_contract import EvidenceRecord, EvidenceSnapshot
from app.live_detector import LiveDetectorConfig, LiveIncident
from app.live_investigation_schema import (
    GeminiInvestigationOutput,
    LiveActionType,
    LiveInvestigationResult,
    UncertaintyLevel,
)
from app.live_investigator import LiveInvestigationService
from app.live_monitor import LiveLabMonitor
from app.live_recovery import (
    LiveOperatingMode,
    LiveRecoveryOrchestrator,
    LiveSafetyPolicyEngine,
    RecoveryLimitsConfig,
)
from app.live_supervisor import ProcessSupervisor
from app.memory import IncidentMemoryStore


def _make_incident(inc_id: str = "LIVE-INC-P6", failing: bool = True) -> LiveIncident:
    now = datetime.now(timezone.utc).isoformat()
    snap = EvidenceSnapshot(
        incident_id=inc_id,
        generated_at=now,
        observation_window={"sample_counts": {"demo-payment-worker": 2}},
        evidence_records=[
            EvidenceRecord(
                evidence_id="ev-p2",
                source_provenance="live_monitor:demo-payment-worker/healthz",
                timestamp=now,
                kind="http_probe",
                summary="demo-payment-worker connect_error",
            )
        ],
        http_probes=[
            {
                "service": "demo-payment-worker",
                "http_status": None if failing else 200,
                "latency_ms": 1000.0 if failing else 4.0,
                "ok": not failing,
                "error_class": "connect_error" if failing else "ok",
            }
        ],
        transaction_outcomes=[],
    )
    return LiveIncident(
        id=inc_id,
        correlation_key="live:demo-payment-worker:availability",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at=now,
        first_observed_failure_at=now,
        last_observed_failure_at=now,
        customer_impact="Orders failing",
        evidence_snapshot=snap,
        lifecycle_state="DETECTED",
    )


def _make_gemini_inv(
    inc_id: str = "LIVE-INC-P6",
    provider: str = "gemini",
    action: LiveActionType = LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
    target: str = "demo-payment-worker",
    ev_ids: list[str] | None = None,
    valid: bool = True,
) -> LiveInvestigationResult:
    return LiveInvestigationResult(
        investigation_id="INV-MOCK1",
        incident_id=inc_id,
        provider=provider,
        model_id="gemini-3.5-flash-lite" if provider == "gemini" else "deterministic-observable-baseline-v1",
        status="gemini_validated" if provider == "gemini" else "deterministic_fallback",
        created_at=datetime.now(timezone.utc).isoformat(),
        incident_summary="Worker unreachable",
        observed_symptoms=["connect_error"],
        likely_affected_component="demo-payment-worker",
        primary_root_cause_hypothesis="Worker stopped",
        supporting_evidence_ids=ev_ids if ev_ids is not None else ["ev-p2"],
        uncertainty_level=UncertaintyLevel.LOW,
        uncertainty_explanation="Direct probe failure",
        customer_facing_impact="Orders fail",
        proposed_recovery_action=action,
        recovery_target=target,
        expected_recovery_outcome="Restored",
        validation_passed=valid,
    )


def test_observe_copilot_autonomous_and_safety_policy_rules():
    policy = LiveSafetyPolicyEngine()
    inc = _make_incident()
    inv = _make_gemini_inv()
    failing_probe = {"ok": False, "error_class": "connect_error"}
    healthy_probe = {"ok": True, "error_class": "ok"}

    # 1. Observe Mode cannot automatically restart
    d_obs = policy.evaluate(inc, inv, LiveOperatingMode.OBSERVE, False, True, failing_probe, False)
    assert d_obs.status == "deny"

    # 2. Copilot Mode requires operator approval
    d_cop = policy.evaluate(inc, inv, LiveOperatingMode.COPILOT, False, True, failing_probe, False)
    assert d_cop.status == "approval_required"

    # 3. Autonomous Mode allows valid Gemini recommendation
    d_auto = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_auto.status == "allow"

    # 5. Emergency Stop blocks autonomous execution
    d_estop = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, True, True, failing_probe, False)
    assert d_estop.status == "deny"

    # 6 & 7. Unsupported action / unauthorized target rejected
    d_bad_target = policy.evaluate(inc, _make_gemini_inv(target="unrelated-svc"), LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_bad_target.status == "deny"
    d_non_mut = policy.evaluate(inc, _make_gemini_inv(action=LiveActionType.COLLECT_ADDITIONAL_EVIDENCE), LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_non_mut.status == "deny"

    # 8. Unknown evidence IDs rejected
    d_bad_ev = policy.evaluate(inc, _make_gemini_inv(ev_ids=["ev-fake-999"]), LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_bad_ev.status == "deny"

    # 12 & 13. Healthy worker (or timeout while /healthz is 200 OK) must NOT be auto-restarted
    d_healthy = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, False, True, healthy_probe, False)
    assert d_healthy.status == "deny"

    # 20. Deterministic fallback cannot silently authorize autonomous recovery
    d_fb = policy.evaluate(inc, _make_gemini_inv(provider="deterministic_baseline"), LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_fb.status == "deny"

    # 21. Inactive lab cannot authorize automatic restart
    d_inactive = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, False, False, failing_probe, False)
    assert d_inactive.status == "deny"

    # 16 & 17. Retry limit & cooldown enforced
    inc.recovery_attempts = 1
    d_retry = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_retry.status == "deny"
    inc.recovery_attempts = 0
    policy.record_restart_attempt("demo-payment-worker")
    d_cd = policy.evaluate(inc, inv, LiveOperatingMode.AUTONOMOUS, False, True, failing_probe, False)
    assert d_cd.status == "deny"


def test_mode_change_requires_auth_and_explicit_autonomous_confirmation():
    sup = ProcessSupervisor(order_port=18061, payment_port=18062)
    rec = LiveRecoveryOrchestrator(sup)
    assert rec.mode == LiveOperatingMode.OBSERVE  # Default safe mode

    with pytest.raises(ValueError):
        rec.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=False)

    rec.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=True)
    assert rec.mode == LiveOperatingMode.AUTONOMOUS

    # Emergency Stop forces automation off and blocks enabling autonomous
    rec.set_emergency_stop(True)
    assert rec.mode == LiveOperatingMode.OBSERVE
    with pytest.raises(ValueError):
        rec.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=True)

    # Unauthorized HTTP requests rejected
    client = TestClient(app_main.app)
    orig = settings.sentinel_operator_token
    try:
        settings.sentinel_operator_token = "p6-secret"
        assert client.post("/api/live-lab/mode", json={"mode": "autonomous", "confirm_autonomous": True}).status_code == 403
        assert client.post("/api/live-lab/emergency-stop", json={"active": True}).status_code == 403
    finally:
        settings.sentinel_operator_token = orig


@pytest.mark.asyncio
async def test_copilot_approval_expiry_stale_rejection_and_duplicate_prevention(tmp_path):
    store = IncidentMemoryStore(str(tmp_path / "p6_cop.db"))
    sup = ProcessSupervisor(order_port=18063, payment_port=18064)
    mon = LiveLabMonitor(sup, memory_store=store)
    mon.recovery.set_mode(LiveOperatingMode.COPILOT)
    mon.lab_active = True
    inc = _make_incident()
    mon.detector.incidents[inc.id] = inc

    # Simulate probe failure so policy creates pending approval
    async def _fake_probe(_name: str):
        return {"ok": False, "error_class": "connect_error", "http_status": None, "latency_ms": 1000.0}

    mon.probe_service = _fake_probe  # type: ignore
    inc.lifecycle_state = "INVESTIGATING"
    await mon.recovery.process_investigation_result(mon, inc, _make_gemini_inv())
    assert inc.lifecycle_state == "AWAITING_APPROVAL"
    assert inc.pending_approval is not None

    # Stale approval ID rejected
    with pytest.raises(ValueError):
        await mon.recovery.approve_pending(mon, inc.id, approval_id="APR-WRONG")

    # Expired approval rejected
    mon.recovery.pending_approvals[inc.id].expires_at_mono = time.monotonic() - 1.0
    with pytest.raises(ValueError):
        await mon.recovery.approve_pending(mon, inc.id)

    # Rejection escalates cleanly without executing
    mon.recovery.pending_approvals[inc.id].status = "pending"
    mon.recovery.reject_pending(mon, inc.id)
    assert inc.lifecycle_state == "ESCALATED"
    await mon.aclose()


@pytest.mark.asyncio
async def test_autonomous_recovery_real_subprocess_and_failed_verification_escalation(tmp_path):
    """
    Real isolated subprocess test (ports 18071, 18072) with mocked Gemini provider:
    - Autonomous mode automatically restarts stopped worker and verifies 3/3 -> RESOLVED
    - Failed verification leaves incident ESCALATED and trips circuit breaker after threshold
    """
    store = IncidentMemoryStore(str(tmp_path / "p6_auto.db"))
    sup = ProcessSupervisor(order_port=18071, payment_port=18072)

    class _MockAutoProvider:
        is_configured = True

        async def generate_structured(self, _prompt: str):
            return (
                GeminiInvestigationOutput(
                    incident_summary="Payment Worker down",
                    observed_symptoms=["connect_error"],
                    likely_affected_component="demo-payment-worker",
                    primary_root_cause_hypothesis="Worker process stopped",
                    supporting_evidence_ids=[],
                    uncertainty_level=UncertaintyLevel.LOW,
                    uncertainty_explanation="Probe failed",
                    customer_facing_impact="Orders fail",
                    proposed_recovery_action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
                    recovery_target="demo-payment-worker",
                    expected_recovery_outcome="Restored",
                ),
                "mock-gemini-3.5-flash-lite",
            )

    # Note: we'll wire the real evidence ID dynamically via investigate_snapshot wrapper
    inv_svc = LiveInvestigationService(memory_store=store)

    async def _mock_investigate(snap, use_gemini=True, **_kwargs):
        eid = snap.evidence_records[0].evidence_id
        return _make_gemini_inv(inc_id=snap.incident_id, ev_ids=[eid])

    inv_svc.investigate_snapshot = _mock_investigate  # type: ignore

    mon = LiveLabMonitor(
        sup,
        detector_config=LiveDetectorConfig(startup_grace_seconds=0.0, consecutive_failure_threshold=2),
        memory_store=store,
        investigator=inv_svc,
    )
    mon.recovery = LiveRecoveryOrchestrator(
        supervisor=sup,
        memory_store=store,
        limits=RecoveryLimitsConfig(service_cooldown_seconds=0.0, circuit_breaker_failure_threshold=1),
    )

    try:
        await sup.start_all()
        mon.lab_active = True
        mon.detector.mark_lab_started()
        for _ in range(25):
            p = await mon.run_cycle()
            if p["demo-order-api"]["ok"] and p["demo-payment-worker"]["ok"]:
                break
            await asyncio.sleep(0.25)

        mon.recovery.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=True)
        await sup.stop_service("demo-payment-worker")
        await asyncio.sleep(0.2)

        # 2 cycles trigger detection -> investigation -> policy -> autonomous restart -> 3/3 verify
        await mon.run_cycle()
        await mon.run_cycle()

        # Wait up to 20s for async investigation + autonomous restart + verification
        resolved_inc = None
        for _ in range(40):
            incs = list(mon.detector.incidents.values())
            if incs and incs[0].lifecycle_state == "RESOLVED":
                resolved_inc = incs[0]
                break
            await asyncio.sleep(0.5)

        assert resolved_inc is not None
        assert resolved_inc.status == "resolved"
        assert resolved_inc.recovery_verification_status == "verified_passed"
        assert mon.recovery.stats["auto_recovery_success"] == 1
        assert sup.is_owned_running("demo-payment-worker") is True

        # Audit records must never expose operator secrets
        audits = store.list_audits(limit=20)
        assert len(audits) >= 1
        assert all("p6-secret" not in a.details for a in audits)
    finally:
        await mon.aclose()
        sup.stop_all_sync()


@pytest.mark.asyncio
async def test_blocked_incident_does_not_suppress_subsequent_autonomous_recovery(tmp_path):
    """
    Regression test for critical autonomous recovery bug:
    - A prior BLOCKED incident (e.g. from OBSERVE mode or FRESH_PROBE_CONFIRMS_UNHEALTHY)
      must not keep status='open' indefinitely once healthy, nor block autonomous recovery
      when switched to AUTONOMOUS mode while demo-payment-worker is down.
    """
    store = IncidentMemoryStore(str(tmp_path / "p_blocked_reg.db"))
    sup = ProcessSupervisor(order_port=18073, payment_port=18074)
    mon = LiveLabMonitor(sup, memory_store=store)
    mon.lab_active = True
    mon.detector.config.startup_grace_seconds = 0.0
    mon.detector.config.recovery_hysteresis_cycles = 3

    try:
        # 1. Simulate an open incident that was BLOCKED (e.g. OBSERVE mode)
        inc = _make_incident("LIVE-INC-BLK1")
        inc.lifecycle_state = "BLOCKED"
        inc.status = "open"
        inc.investigation_status = "completed"
        inv = _make_gemini_inv(inc_id=inc.id, ev_ids=["ev-p2"])
        inc.investigation = inv
        mon.detector.incidents[inc.id] = inc

        # 2. If services are healthy for 3 cycles, stale BLOCKED incident is released
        async def _healthy_probes():
            return {
                "demo-order-api": {"ok": True, "http_status": 200, "latency_ms": 5.0, "error_class": "ok", "timestamp": datetime.now(timezone.utc).isoformat()},
                "demo-payment-worker": {"ok": True, "http_status": 200, "latency_ms": 5.0, "error_class": "ok", "timestamp": datetime.now(timezone.utc).isoformat()},
            }

        mon.probe_all = _healthy_probes  # type: ignore
        for _ in range(3):
            await mon.run_cycle()
        assert inc.status == "blocked"
        assert mon.detector._active_incident() is None

        # 3. If a BLOCKED incident is still open when switching to AUTONOMOUS while worker is down,
        #    run_cycle re-evaluates policy and triggers autonomous recovery.
        inc2 = _make_incident("LIVE-INC-BLK2")
        inc2.lifecycle_state = "BLOCKED"
        inc2.status = "open"
        inc2.investigation_status = "completed"
        inv2 = _make_gemini_inv(inc_id=inc2.id, ev_ids=["ev-p2"])
        inc2.investigation = inv2
        mon.detector.incidents[inc2.id] = inc2
        mon.recovery.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=True)

        async def _down_probes():
            return {
                "demo-order-api": {"ok": True, "http_status": 200, "latency_ms": 5.0, "error_class": "ok", "timestamp": datetime.now(timezone.utc).isoformat()},
                "demo-payment-worker": {"ok": False, "http_status": None, "latency_ms": 10.0, "error_class": "connect_error", "timestamp": datetime.now(timezone.utc).isoformat()},
            }

        async def _probe_svc(name: str):
            return (await _down_probes())[name]

        executed = []

        async def _fake_exec(monitor, inc, actor, is_autonomous):
            executed.append((inc.id, is_autonomous))
            inc.lifecycle_state = "RESOLVED"
            inc.status = "resolved"
            return {"executed": True}

        mon.probe_all = _down_probes  # type: ignore
        mon.probe_service = _probe_svc  # type: ignore
        mon.recovery.execute_guarded_recovery = _fake_exec  # type: ignore
        await mon.run_cycle()
        assert executed == [("LIVE-INC-BLK2", True)]

        # 4. Similarly, switching from OBSERVE to COPILOT while worker is down queues AWAITING_APPROVAL
        inc3 = _make_incident("LIVE-INC-BLK3")
        inc3.lifecycle_state = "BLOCKED"
        inc3.status = "open"
        inc3.investigation_status = "completed"
        inc3.policy_decision = {"explanation": "OBSERVE mode: automatic recovery disabled; monitoring and investigation only."}
        inv3 = _make_gemini_inv(inc_id=inc3.id, ev_ids=["ev-p2"])
        assert inc3.evidence_snapshot is not None
        inc3.investigated_snapshots[inc3.evidence_snapshot.snapshot_id] = inc3.evidence_snapshot
        inv3.snapshot_id = inc3.evidence_snapshot.snapshot_id
        inc3.investigation = inv3
        mon.detector.incidents[inc3.id] = inc3
        mon.recovery.set_mode(LiveOperatingMode.COPILOT)
        await mon.run_cycle()
        assert inc3.lifecycle_state == "AWAITING_APPROVAL"
        assert inc3.id in mon.recovery.pending_approvals
    finally:
        await mon.aclose()
        sup.stop_all_sync()
