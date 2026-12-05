from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from pathlib import Path
import sys
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.evidence_contract import EvidenceRecord, EvidenceSnapshot
from app.live_detector import LiveIncident
from app.live_investigation_schema import LiveActionType, UncertaintyLevel
from app.live_investigator import (
    AdaptionInvestigationProvider,
    LiveGeminiProvider,
    LiveInvestigationService,
)
from app.live_recovery import LiveOperatingMode, LiveRecoveryOrchestrator
from app.live_supervisor import ProcessSupervisor


def _sample_snapshot() -> EvidenceSnapshot:
    now = datetime.now(timezone.utc).isoformat()
    return EvidenceSnapshot(
        incident_id="LIVE-INC-P13",
        generated_at=now,
        observation_window={"sample_counts": {"demo-payment-worker": 2}},
        evidence_records=[
            EvidenceRecord(
                evidence_id="ev-p13-1",
                source_provenance="live_monitor:demo-payment-worker/healthz",
                timestamp=now,
                kind="http_probe",
                summary="demo-payment-worker /healthz connect_error",
                data={"service": "demo-payment-worker", "ok": False, "error_class": "connect_error"},
            )
        ],
        http_probes=[{"service": "demo-payment-worker", "ok": False, "error_class": "connect_error"}],
        error_classifications=["connect_error"],
        observed_status_codes=[],
        latency_stats={"min_ms": 5.0, "median_ms": 5.0, "max_ms": 5.0, "sample_count": 2},
        sample_counts={"demo-payment-worker": 2},
        sanitized_logs=[],
        dependency_relationships=[],
        transaction_outcomes=[],
        resource_measurements=[],
        missing_observations=[],
        uncertainties=[],
    )


def test_gemini_remains_default_provider():
    with patch.object(settings, "ai_provider", "gemini"):
        svc = LiveInvestigationService(memory_store=None)
        assert isinstance(svc.provider, LiveGeminiProvider)


def test_adaption_provider_disables_tools_memory_and_validates_output():
    valid_json = (
        '{"incident_summary":"Payment worker unreachable.",'
        '"observed_symptoms":["connect_error"],'
        '"likely_affected_component":"demo-payment-worker",'
        '"primary_root_cause_hypothesis":"Worker stopped",'
        '"supporting_evidence_ids":["ev-p13-1"],'
        '"contradictory_evidence_ids":[],'
        '"alternative_hypotheses":["Port conflict"],'
        '"uncertainty_level":"low",'
        '"uncertainty_explanation":"Clear connect_error",'
        '"missing_evidence":[],'
        '"suggested_additional_observations":[],'
        '"customer_facing_impact":"Orders fail 502",'
        '"proposed_recovery_action":"restart_demo_payment_worker",'
        '"recovery_target":"demo-payment-worker",'
        '"preconditions":[],'
        '"potential_risks":[],'
        '"expected_recovery_outcome":"Worker healthy",'
        '"independent_verification_requirements":["3 probes"],'
        '"human_review_recommended":false}'
    )
    fake_resp = MagicMock(output_text=valid_json, usage={"input_tokens": 100, "output_tokens": 120, "cost": 0.00002})
    fake_client = MagicMock()
    fake_client.responses.create = AsyncMock(return_value=fake_resp)
    fake_ctx = MagicMock()
    fake_ctx.__aenter__ = AsyncMock(return_value=fake_client)
    fake_ctx.__aexit__ = AsyncMock(return_value=False)

    prov = AdaptionInvestigationProvider(api_key="pt_test_dummy", model_id="stack/sentinel-investigator")
    svc = LiveInvestigationService(memory_store=None, provider=prov)

    with patch("app.live_investigator.AsyncAdaption", return_value=fake_ctx):
        res = asyncio.run(svc.investigate_snapshot(_sample_snapshot(), use_gemini=True))

    assert res.provider == "adaption_cloud", res.fallback_reason
    assert res.status == "adaption_advisory_validated"
    assert res.validation_passed is True
    assert res.supporting_evidence_ids == ["ev-p13-1"]
    call_kwargs = fake_client.responses.create.call_args.kwargs
    assert call_kwargs["tools"] == []
    assert call_kwargs["agentic_memory"] is False
    assert call_kwargs["self_improvement"] is False
    assert call_kwargs["store"] is False


def test_adaption_provider_blocks_autonomous_execution_as_advisory_only():
    prov = AdaptionInvestigationProvider(api_key="pt_test_dummy", model_id="stack/sentinel-investigator")
    coord = LiveRecoveryOrchestrator(supervisor=ProcessSupervisor(order_port=18291, payment_port=18292))
    inc = LiveIncident(
        id="LIVE-INC-P13",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Orders fail",
    )
    svc = LiveInvestigationService(memory_store=None, provider=prov)
    # Force deterministic baseline then tag provider as adaption_cloud
    inv_fb = asyncio.run(svc.investigate_snapshot(_sample_snapshot(), use_gemini=False))
    inv_adaption = inv_fb.model_copy(update={"provider": "adaption_cloud", "validation_passed": True})

    coord.set_mode(LiveOperatingMode.AUTONOMOUS, confirm_autonomous=True, actor="test")
    decision = coord.policy.evaluate(
        incident=inc,
        investigation=inv_adaption,
        mode=coord.mode,
        emergency_stop=False,
        lab_active=True,
        fresh_target_probe={"ok": False},
        service_busy=False,
    )
    assert decision.status != "allow"
    assert "advisory-only" in decision.explanation.lower() or "gemini" in decision.explanation.lower()


def test_adaption_copilot_approval_and_provider_switch_blocked():
    from app.live_recovery import PendingApproval

    coord = LiveRecoveryOrchestrator(supervisor=ProcessSupervisor(order_port=18293, payment_port=18294))
    inc = LiveIncident(
        id="LIVE-INC-P13-COP",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Orders fail",
    )
    prov = AdaptionInvestigationProvider(api_key="pt_test_dummy", model_id="stack/sentinel-investigator")
    svc = LiveInvestigationService(memory_store=None, provider=prov)
    inv_fb = asyncio.run(svc.investigate_snapshot(_sample_snapshot(), use_gemini=False))
    inc.investigation = inv_fb.model_copy(update={"provider": "adaption_cloud", "validation_passed": True})

    class DummyDet:
        incidents = {inc.id: inc}

    class DummyMon:
        lab_active = True
        detector = DummyDet()

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-1"

    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    # 1. Policy evaluate in COPILOT must deny adaption_cloud
    d_cop = coord.policy.evaluate(
        incident=inc,
        investigation=inc.investigation,
        mode=coord.mode,
        emergency_stop=False,
        lab_active=True,
        fresh_target_probe={"ok": False},
        service_busy=False,
    )
    assert d_cop.status == "deny"

    # 2. Even if a PendingApproval existed (e.g. provider switched mid-incident), approve_pending rejects & revokes
    app = PendingApproval(
        approval_id="APR-ADAP-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-1",
        investigation_id=inc.investigation.investigation_id,
        recommendation_version=inc.recommendation_version,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    try:
        asyncio.run(coord.approve_pending(DummyMon(), inc.id, approval_id="APR-ADAP-1"))
        raise AssertionError("Expected ValueError blocking adaption_cloud approval")
    except ValueError as exc:
        assert "advisory-only" in str(exc).lower()
        assert app.status == "revoked"


def test_adaption_failure_modes_trigger_explicit_deterministic_fallback():
    snap = _sample_snapshot()
    prov = AdaptionInvestigationProvider(api_key="pt_test_dummy", model_id="stack/sentinel-investigator")
    svc = LiveInvestigationService(memory_store=None, provider=prov, timeout_seconds=1.0)

    failure_payloads = [
        "not-json-at-all",
        '{"incident_summary": "truncated',
        '{"incident_summary": "wrong-schema-only"}',
        # Fabricated evidence ID
        (
            '{"incident_summary":"x","observed_symptoms":["y"],"likely_affected_component":"demo-payment-worker",'
            '"primary_root_cause_hypothesis":"z","supporting_evidence_ids":["ev-fabricated-999"],'
            '"contradictory_evidence_ids":[],"alternative_hypotheses":[],"uncertainty_level":"low",'
            '"uncertainty_explanation":"x","missing_evidence":[],"suggested_additional_observations":[],'
            '"customer_facing_impact":"x","proposed_recovery_action":"restart_demo_payment_worker",'
            '"recovery_target":"demo-payment-worker","preconditions":[],"potential_risks":[],'
            '"expected_recovery_outcome":"x","independent_verification_requirements":[],"human_review_recommended":false}'
        ),
    ]
    for raw in failure_payloads:
        fake_resp = MagicMock(output_text=raw, usage={})
        fake_client = MagicMock()
        fake_client.responses.create = AsyncMock(return_value=fake_resp)
        fake_ctx = MagicMock()
        fake_ctx.__aenter__ = AsyncMock(return_value=fake_client)
        fake_ctx.__aexit__ = AsyncMock(return_value=False)
        with patch("app.live_investigator.AsyncAdaption", return_value=fake_ctx):
            res = asyncio.run(svc.investigate_snapshot(snap, use_gemini=True))
        assert res.provider == "deterministic_baseline"
        assert res.fallback_reason is not None

    # Timeout, invalid credentials, and provider outage
    for err in [TimeoutError("timed out"), PermissionError("401 invalid credentials"), ConnectionError("outage")]:
        fake_client = MagicMock()
        fake_client.responses.create = AsyncMock(side_effect=err)
        fake_ctx = MagicMock()
        fake_ctx.__aenter__ = AsyncMock(return_value=fake_client)
        fake_ctx.__aexit__ = AsyncMock(return_value=False)
        with patch("app.live_investigator.AsyncAdaption", return_value=fake_ctx):
            res = asyncio.run(svc.investigate_snapshot(snap, use_gemini=True))
        assert res.provider == "deterministic_baseline"
        assert res.fallback_reason is not None


def test_fallback_provider_attribution_for_gemini_and_adaption():
    snap = _sample_snapshot()

    # Gemini failure attributes to Gemini
    g_prov = LiveGeminiProvider(api_key="dummy-gemini-key")
    g_prov.generate_structured = AsyncMock(side_effect=ConnectionError("Gemini down"))
    g_svc = LiveInvestigationService(memory_store=None, provider=g_prov, timeout_seconds=1.0)
    g_res = asyncio.run(g_svc.investigate_snapshot(snap, use_gemini=True))
    assert g_res.provider == "deterministic_baseline"
    assert g_res.fallback_reason == "Gemini API unavailable: ConnectionError"

    # Adaption failure attributes to Adaption (never Gemini)
    a_prov = AdaptionInvestigationProvider(api_key="pt_test_dummy", model_id="stack/sentinel-investigator")
    a_prov.generate_structured = AsyncMock(side_effect=ConnectionError("Adaption down"))
    a_svc = LiveInvestigationService(memory_store=None, provider=a_prov, timeout_seconds=1.0)
    a_res = asyncio.run(a_svc.investigate_snapshot(snap, use_gemini=True))
    assert a_res.provider == "deterministic_baseline"
    assert a_res.fallback_reason == "Adaption API unavailable: ConnectionError"
    assert "Gemini" not in a_res.fallback_reason

    # Unconfigured Adaption provider attributes to Adaption
    a_unconf = AdaptionInvestigationProvider(api_key="", model_id="stack/sentinel-investigator")
    a_unconf_svc = LiveInvestigationService(memory_store=None, provider=a_unconf, timeout_seconds=1.0)
    a_unconf_res = asyncio.run(a_unconf_svc.investigate_snapshot(snap, use_gemini=True))
    assert a_unconf_res.provider == "deterministic_baseline"
    assert a_unconf_res.fallback_reason == "Adaption disabled or ADAPTION_API_KEY not configured"


