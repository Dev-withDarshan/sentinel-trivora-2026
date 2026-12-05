import asyncio
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import sys
import threading

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import main as app_main
from app.config import settings
from app.evidence_contract import EvidenceRecord, EvidenceSnapshot
from app.incident_events import IncidentEventStore
from app.live_detector import LiveIncident
from app.live_investigation_schema import LiveActionType, LiveInvestigationResult, UncertaintyLevel
from app.live_monitor import LiveLabMonitor
from app.live_recovery import LiveOperatingMode, LiveSafetyPolicyEngine
from app.live_supervisor import ProcessSupervisor
from app.memory import IncidentMemoryStore


def _snap(inc_id: str, ev_id: str) -> EvidenceSnapshot:
    s = EvidenceSnapshot(
        incident_id=inc_id,
        generated_at=datetime.now(timezone.utc).isoformat(),
        observation_window={"sample_counts": {"demo-payment-worker": 2}},
        evidence_records=[
            EvidenceRecord(
                evidence_id=ev_id,
                source_provenance="live_monitor:demo-payment-worker/healthz",
                timestamp=datetime.now(timezone.utc).isoformat(),
                kind="http_probe",
                summary="connect_error",
            )
        ],
        http_probes=[{"service": "demo-payment-worker", "ok": False, "error_class": "connect_error"}],
    )
    s.content_digest = s.compute_digest()
    return s


def test_exact_snapshot_binding_rejects_cross_investigation_citations():
    policy = LiveSafetyPolicyEngine()
    snap1 = _snap("INC-1", "ev-snap1")
    snap2 = _snap("INC-1", "ev-snap2")
    inc = LiveIncident(
        id="INC-1",
        correlation_key="live:demo-payment-worker:availability",
        title="Down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="open",
        detected_at=snap1.generated_at,
        first_observed_failure_at=snap1.generated_at,
        last_observed_failure_at=snap1.generated_at,
        customer_impact="Fail",
        evidence_snapshot=snap2,  # Newer telemetry arrived!
        investigated_snapshots={snap1.snapshot_id: snap1, snap2.snapshot_id: snap2},
    )
    # Valid citation against exact snap1 succeeds even though snap2 arrived concurrently
    inv_ok = LiveInvestigationResult(
        investigation_id="INV-1",
        incident_id="INC-1",
        snapshot_id=snap1.snapshot_id,
        snapshot_digest=snap1.content_digest,
        recommendation_version=1,
        provider="gemini",
        model_id="gemini-3.5-flash-lite",
        status="gemini_validated",
        created_at=snap1.generated_at,
        incident_summary="Down",
        likely_affected_component="demo-payment-worker",
        primary_root_cause_hypothesis="Stopped",
        supporting_evidence_ids=["ev-snap1"],
        uncertainty_level=UncertaintyLevel.LOW,
        uncertainty_explanation="Probe failed",
        customer_facing_impact="Fail",
        proposed_recovery_action=LiveActionType.RESTART_DEMO_PAYMENT_WORKER,
        recovery_target="demo-payment-worker",
        expected_recovery_outcome="Up",
        validation_passed=True,
    )
    d_ok = policy.evaluate(inc, inv_ok, LiveOperatingMode.AUTONOMOUS, False, True, {"ok": False}, False)
    assert d_ok.status == "allow"

    # Cross-investigation citation (ev-snap2 cited for investigation bound to snap1) MUST be rejected
    inv_cross = inv_ok.model_copy(update={"supporting_evidence_ids": ["ev-snap2"]})
    d_cross = policy.evaluate(inc, inv_cross, LiveOperatingMode.AUTONOMOUS, False, True, {"ok": False}, False)
    assert d_cross.status == "deny"


def test_audit_hash_chain_integrity_tamper_detection_and_concurrency(tmp_path):
    db_file = str(tmp_path / "audit_tamper.db")
    store = IncidentMemoryStore(db_file)

    # Concurrent appends across threads
    def _worker(n: int):
        for i in range(5):
            store.add_audit("operator", f"act_{n}_{i}", "target", "ok", f"detail {n}-{i}")

    threads = [threading.Thread(target=_worker, args=(t,)) for t in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    # Reopen DB and verify valid chain (20 entries)
    reopened = IncidentMemoryStore(db_file)
    ver = reopened.verify_audit_chain()
    assert ver["valid"] is True
    assert ver["total_chain_entries"] == 20

    # Tamper 1: Modify historical payload at seq 5
    with sqlite3.connect(db_file) as conn:
        conn.execute("UPDATE audit_chain SET payload_json = '{\"tampered\":true}' WHERE seq_num = 5")
        conn.commit()
    v_mod = reopened.verify_audit_chain()
    assert v_mod["valid"] is False
    assert v_mod["first_mismatch_seq"] == 5

    # Tamper 2: Delete middle entry on a fresh DB
    db2 = str(tmp_path / "audit_del.db")
    s2 = IncidentMemoryStore(db2)
    for i in range(5):
        s2.add_audit("op", "act", "t", "ok", f"d{i}")
    with sqlite3.connect(db2) as conn:
        conn.execute("DELETE FROM audit_chain WHERE seq_num = 3")
        conn.commit()
    v_del = s2.verify_audit_chain()
    assert v_del["valid"] is False
    assert v_del["first_mismatch_seq"] == 3


def test_incident_event_store_persistence_and_read_only_replay(tmp_path):
    db_file = str(tmp_path / "events.db")
    ev_store = IncidentEventStore(db_file)
    ev_store.upsert_incident(
        incident_id="LIVE-INC-R1",
        title="Worker down",
        suspected_component="demo-payment-worker",
        severity="critical",
        status="resolved",
        lifecycle_state="RESOLVED",
        detected_at="2026-12-05T10:00:02+00:00",
        first_observed_failure_at="2026-12-05T10:00:00+00:00",
        resolved_at="2026-12-05T10:00:12+00:00",
        customer_impact="Orders failed",
        summary_data={"ok": True},
    )
    ev_store.append_event("LIVE-INC-R1", "incident_detected", {"a": 1}, "2026-12-05T10:00:00+00:00", "2026-12-05T10:00:02+00:00")
    ev_store.append_event("LIVE-INC-R1", "investigation_completed", {"b": 2}, "2026-12-05T10:00:00+00:00", "2026-12-05T10:00:07+00:00")

    # Reopen across restart
    reopened = IncidentEventStore(db_file)
    replay = reopened.get_incident_replay("LIVE-INC-R1")
    assert replay is not None
    assert replay["replay_mode"] is True
    assert replay["read_only"] is True
    assert [e["seq_num"] for e in replay["events"]] == [1, 2]
    assert replay["events"][0]["elapsed_ms"] == 2000.0
    assert replay["events"][1]["elapsed_ms"] == 7000.0


def test_customer_orders_lifecycle_and_isolation(tmp_path):
    client = TestClient(app_main.app)
    orig_sup = app_main.live_supervisor
    orig_mon = app_main.live_monitor
    orig_tok = settings.sentinel_operator_token

    sup = ProcessSupervisor(order_port=18091, payment_port=18092)
    store = IncidentMemoryStore(str(tmp_path / "cust.db"))
    ev_store = IncidentEventStore(str(tmp_path / "cust.db"))
    mon = LiveLabMonitor(sup, memory_store=store, event_store=ev_store)
    app_main.live_supervisor = sup
    app_main.live_monitor = mon
    settings.sentinel_operator_token = "p7-op-secret"

    try:
        # Customer catalog works without operator token
        cat = client.get("/api/customer/catalog")
        assert cat.status_code == 200
        assert cat.json()["synthetic_demo"] is True

        # Start services as operator
        assert client.post("/api/live-lab/start", headers={"X-Operator-Token": "p7-op-secret"}).status_code == 200

        # Customer order succeeds when healthy (with idempotency check)
        o1 = client.post("/api/customer/orders", json={"product_id": "gpu-node-standard", "quantity": 2, "idempotency_key": "k1"})
        assert o1.status_code == 200
        assert o1.json()["ok"] is True
        o1_dup = client.post("/api/customer/orders", json={"product_id": "gpu-node-standard", "quantity": 2, "idempotency_key": "k1"})
        assert o1_dup.json().get("idempotent_replay") is True

        # Stop payment worker -> customer order genuinely fails (502)
        assert client.post("/api/live-lab/chaos/stop-payment", headers={"X-Operator-Token": "p7-op-secret"}).status_code == 200
        o_fail = client.post("/api/customer/orders", json={"product_id": "vector-db-cluster", "quantity": 1})
        assert o_fail.json()["ok"] is False
        assert o_fail.json()["http_status"] == 502

        # Customer transaction counts remain separate from operator/verification
        st = client.get("/api/customer/state").json()
        assert st["customer_transaction_counts"]["success"] == 1
        assert st["customer_transaction_counts"]["failed"] == 1

        # Replay endpoint is read-only and does not mutate infrastructure or invoke Gemini
        r_rep = client.get("/api/live-lab/replay/incidents")
        assert r_rep.status_code == 200
        assert r_rep.json()["read_only"] is True
    finally:
        sup.stop_all_sync()
        app_main.live_supervisor = orig_sup
        app_main.live_monitor = orig_mon
        settings.sentinel_operator_token = orig_tok
