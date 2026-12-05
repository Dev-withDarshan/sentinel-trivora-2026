from __future__ import annotations

import asyncio
from pathlib import Path
import sys
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import main as app_main
from app.live_detector import LiveIncident
from app.live_investigation_schema import LiveActionType
from app.live_recovery import (
    LiveOperatingMode,
    LiveRecoveryOrchestrator,
    PendingApproval,
    RecoveryLifecycleState,
)
from app.live_supervisor import ProcessSupervisor


def test_emergency_stop_blocks_queued_autonomous_and_copilot_recovery():
    coord = LiveRecoveryOrchestrator(
        supervisor=ProcessSupervisor(order_port=18001, payment_port=18002)
    )

    class DummyMonitor:
        lab_active = True

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-1"

    monitor = DummyMonitor()
    inc = LiveIncident(
        id="LIVE-INC-QUEUE-1",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
    )

    # Queue a pending Copilot approval
    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    app = PendingApproval(
        approval_id="APR-TEST-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-1",
        investigation_id="INV-1",
        recommendation_version=1,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    inc.pending_approval = app.model_dump()

    # Activate Emergency Stop while recovery is queued
    coord.set_emergency_stop(True, actor="test-operator")

    assert coord.emergency_stop is True
    assert app.status == "revoked"

    # Queued autonomous recovery must be blocked before execution
    result = asyncio.run(
        coord.execute_guarded_recovery(
            monitor=monitor,
            inc=inc,
            actor="autonomous-coordinator",
            is_autonomous=True,
        )
    )
    assert result["executed"] is False
    assert "Emergency Stop" in result["reason"]
    assert inc.lifecycle_state != RecoveryLifecycleState.EXECUTING.value
    assert inc.recovery_attempts == 0


def test_customer_order_rate_limiting():
    app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
    app_main._CUSTOMER_IDEMPOTENCY.clear()


def test_stale_recommendation_rejected_on_approve():
    coord = LiveRecoveryOrchestrator(
        supervisor=ProcessSupervisor(order_port=18001, payment_port=18002)
    )

    class DummyMonitor:
        lab_active = True

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-new"

    inc = LiveIncident(
        id="LIVE-INC-STALE-1",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
    )
    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    app = PendingApproval(
        approval_id="APR-STALE-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-old",
        investigation_id="INV-1",
        recommendation_version=1,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    inc.pending_approval = app.model_dump()

    class DummyDetector:
        incidents = {inc.id: inc}

    DummyMonitor.detector = DummyDetector()

    try:
        asyncio.run(coord.approve_pending(DummyMonitor(), inc.id, approval_id="APR-STALE-1"))
        raise AssertionError("Expected ValueError for stale evidence hash")
    except ValueError as exc:
        assert "stale" in str(exc).lower()
        assert app.status == "revoked"


def test_verification_results_remain_strictly_incident_bound():
    inc_a = LiveIncident(
        id="LIVE-INC-A",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="resolved",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
        verification_result={"verified": True, "summary": "Verified for A"},
    )
    inc_b = LiveIncident(
        id="LIVE-INC-B",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="New outage",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:05:00Z",
        first_observed_failure_at="2026-12-05T12:05:00Z",
        last_observed_failure_at="2026-12-05T12:05:00Z",
        customer_impact="Payment processing unavailable",
    )
    assert inc_a.verification_result is not None
    assert inc_a.verification_result["summary"] == "Verified for A"
    assert inc_b.verification_result is None
    mock_tx = {
        "timestamp": "2026-12-05T12:00:00Z",
        "ok": True,
        "http_status": 200,
        "duration_ms": 5.0,
        "item": "gpu-node-standard x1",
        "amount_usd": 45.0,
        "body": {"status": "ok"},
        "error_class": "",
    }
    client = TestClient(app_main.app)
    with patch.object(
        app_main.live_monitor,
        "execute_synthetic_order",
        new=AsyncMock(return_value=mock_tx),
    ):
        for i in range(app_main._CUSTOMER_RATE_LIMIT_MAX):
            res = client.post(
                "/api/customer/orders",
                json={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"rl-{i}"},
            )
            assert res.status_code == 200

        blocked = client.post(
            "/api/customer/orders",
            json={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": "rl-overflow"},
        )
        assert blocked.status_code == 429
    app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
    app_main._CUSTOMER_IDEMPOTENCY.clear()


def test_stale_recommendation_rejected_on_approve():
    coord = LiveRecoveryOrchestrator(
        supervisor=ProcessSupervisor(order_port=18001, payment_port=18002)
    )

    class DummyMonitor:
        lab_active = True

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-new"

    inc = LiveIncident(
        id="LIVE-INC-STALE-1",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
    )
    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    app = PendingApproval(
        approval_id="APR-STALE-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-old",
        investigation_id="INV-1",
        recommendation_version=1,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    inc.pending_approval = app.model_dump()

    class DummyDetector:
        incidents = {inc.id: inc}

    DummyMonitor.detector = DummyDetector()

    try:
        asyncio.run(coord.approve_pending(DummyMonitor(), inc.id, approval_id="APR-STALE-1"))
        raise AssertionError("Expected ValueError for stale evidence hash")
    except ValueError as exc:
        assert "stale" in str(exc).lower()
        assert app.status == "revoked"


def test_verification_results_remain_strictly_incident_bound():
    inc_a = LiveIncident(
        id="LIVE-INC-A",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="resolved",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
        verification_result={"verified": True, "summary": "Verified for A"},
    )
    inc_b = LiveIncident(
        id="LIVE-INC-B",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="New outage",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:05:00Z",
        first_observed_failure_at="2026-12-05T12:05:00Z",
        last_observed_failure_at="2026-12-05T12:05:00Z",
        customer_impact="Payment processing unavailable",
    )
    assert inc_a.verification_result is not None
    assert inc_a.verification_result["summary"] == "Verified for A"
    assert inc_b.verification_result is None


def test_customer_idempotency_storage_is_bounded():
    app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
    app_main._CUSTOMER_IDEMPOTENCY.clear()


def test_stale_recommendation_rejected_on_approve():
    coord = LiveRecoveryOrchestrator(
        supervisor=ProcessSupervisor(order_port=18001, payment_port=18002)
    )

    class DummyMonitor:
        lab_active = True

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-new"

    inc = LiveIncident(
        id="LIVE-INC-STALE-1",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
    )
    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    app = PendingApproval(
        approval_id="APR-STALE-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-old",
        investigation_id="INV-1",
        recommendation_version=1,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    inc.pending_approval = app.model_dump()

    class DummyDetector:
        incidents = {inc.id: inc}

    DummyMonitor.detector = DummyDetector()

    try:
        asyncio.run(coord.approve_pending(DummyMonitor(), inc.id, approval_id="APR-STALE-1"))
        raise AssertionError("Expected ValueError for stale evidence hash")
    except ValueError as exc:
        assert "stale" in str(exc).lower()
        assert app.status == "revoked"


def test_verification_results_remain_strictly_incident_bound():
    inc_a = LiveIncident(
        id="LIVE-INC-A",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="resolved",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
        verification_result={"verified": True, "summary": "Verified for A"},
    )
    inc_b = LiveIncident(
        id="LIVE-INC-B",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="New outage",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:05:00Z",
        first_observed_failure_at="2026-12-05T12:05:00Z",
        last_observed_failure_at="2026-12-05T12:05:00Z",
        customer_impact="Payment processing unavailable",
    )
    assert inc_a.verification_result is not None
    assert inc_a.verification_result["summary"] == "Verified for A"
    assert inc_b.verification_result is None
    mock_tx = {
        "timestamp": "2026-12-05T12:00:00Z",
        "ok": True,
        "http_status": 200,
        "duration_ms": 4.2,
        "item": "gpu-node-standard x1",
        "amount_usd": 45.0,
        "body": {"status": "ok"},
        "error_class": "",
    }
    client = TestClient(app_main.app)
    total_keys = app_main._MAX_CUSTOMER_IDEMPOTENCY + 5
    with patch.object(
        app_main.live_monitor,
        "execute_synthetic_order",
        new=AsyncMock(return_value=mock_tx),
    ):
        for i in range(total_keys):
            app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
            res = client.post(
                "/api/customer/orders",
                json={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"k-{i}"},
            )
            assert res.status_code == 200

        assert len(app_main._CUSTOMER_IDEMPOTENCY) == app_main._MAX_CUSTOMER_IDEMPOTENCY
        assert "k-0" not in app_main._CUSTOMER_IDEMPOTENCY
        assert f"k-{total_keys - 1}" in app_main._CUSTOMER_IDEMPOTENCY

        # Verify newest key replays idempotently
        app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
        replay = client.post(
            "/api/customer/orders",
            json={
                "product_id": "gpu-node-standard",
                "quantity": 1,
                "idempotency_key": f"k-{total_keys - 1}",
            },
        )
        assert replay.status_code == 200
        assert replay.json().get("idempotent_replay") is True

    app_main._CUSTOMER_ORDER_TIMESTAMPS.clear()
    app_main._CUSTOMER_IDEMPOTENCY.clear()


def test_stale_recommendation_rejected_on_approve():
    coord = LiveRecoveryOrchestrator(
        supervisor=ProcessSupervisor(order_port=18001, payment_port=18002)
    )

    class DummyMonitor:
        lab_active = True

        @staticmethod
        def _evidence_hash(_inc):
            return "hash-new"

    inc = LiveIncident(
        id="LIVE-INC-STALE-1",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
    )
    coord.set_mode(LiveOperatingMode.COPILOT, actor="test")
    app = PendingApproval(
        approval_id="APR-STALE-1",
        incident_id=inc.id,
        action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        target="demo-payment-worker",
        evidence_hash="hash-old",
        investigation_id="INV-1",
        recommendation_version=1,
        created_at="2026-12-05T12:00:00Z",
        expires_at="2099-12-05T12:00:00Z",
        expires_at_mono=999999999.0,
    )
    coord.pending_approvals[inc.id] = app
    inc.pending_approval = app.model_dump()

    class DummyDetector:
        incidents = {inc.id: inc}

    DummyMonitor.detector = DummyDetector()

    try:
        asyncio.run(coord.approve_pending(DummyMonitor(), inc.id, approval_id="APR-STALE-1"))
        raise AssertionError("Expected ValueError for stale evidence hash")
    except ValueError as exc:
        assert "stale" in str(exc).lower()
        assert app.status == "revoked"


def test_verification_results_remain_strictly_incident_bound():
    inc_a = LiveIncident(
        id="LIVE-INC-A",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="Payment worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="resolved",
        detected_at="2026-12-05T12:00:00Z",
        first_observed_failure_at="2026-12-05T12:00:00Z",
        last_observed_failure_at="2026-12-05T12:00:00Z",
        customer_impact="Payment processing unavailable",
        verification_result={"verified": True, "summary": "Verified for A"},
    )
    inc_b = LiveIncident(
        id="LIVE-INC-B",
        source="live_lab",
        correlation_key="demo-payment-worker:down",
        title="New outage",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at="2026-12-05T12:05:00Z",
        first_observed_failure_at="2026-12-05T12:05:00Z",
        last_observed_failure_at="2026-12-05T12:05:00Z",
        customer_impact="Payment processing unavailable",
    )
    assert inc_a.verification_result is not None
    assert inc_a.verification_result["summary"] == "Verified for A"
    assert inc_b.verification_result is None
