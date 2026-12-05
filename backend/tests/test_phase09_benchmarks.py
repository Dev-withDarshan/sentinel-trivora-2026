from __future__ import annotations

from pathlib import Path
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import main as app_main
from benchmark_runner import compute_strategy_summary


def test_compute_strategy_summary_excludes_failed_trials_from_durations():
    trials = [
        {
            "trial_id": "GEM-01",
            "strategy": "gemini_autonomous",
            "fault_to_detection_ms": 2500.0,
            "fault_to_resolution_ms": 9000.0,
            "customer_tx_success": 2,
            "customer_tx_failed": 1,
            "human_interventions": 0,
            "ai_provider": "gemini",
            "success": True,
        },
        {
            "trial_id": "GEM-02",
            "strategy": "gemini_autonomous",
            "fault_to_detection_ms": 2600.0,
            "fault_to_resolution_ms": None,
            "customer_tx_success": 1,
            "customer_tx_failed": 1,
            "human_interventions": 0,
            "ai_provider": "deterministic_baseline",
            "success": False,
        },
        {
            "trial_id": "GEM-03",
            "strategy": "gemini_autonomous",
            "fault_to_detection_ms": 2550.0,
            "fault_to_resolution_ms": 9600.0,
            "customer_tx_success": 2,
            "customer_tx_failed": 1,
            "human_interventions": 0,
            "ai_provider": "gemini",
            "success": True,
        },
    ]
    summary = compute_strategy_summary("gemini_autonomous", trials)
    assert summary["attempted_trials"] == 3
    assert summary["successful_trials"] == 2
    assert summary["failed_trials"] == 1
    assert summary["success_rate_pct"] == 66.7
    assert summary["mean_recovery_ms"] == 9300.0
    assert summary["median_recovery_ms"] == 9300.0
    assert summary["min_recovery_ms"] == 9000.0
    assert summary["max_recovery_ms"] == 9600.0
    assert summary["ai_api_requests"] == 2


def test_compute_strategy_summary_handles_missing_manual_trials():
    summary = compute_strategy_summary("manual_operator", [])
    assert summary["status"] == "not_executed_requires_human_operator"
    assert summary["attempted_trials"] == 0
    assert summary["mean_recovery_ms"] is None
    assert summary["success_rate_pct"] == 0.0


def test_phase09_artifacts_endpoint_serves_json_without_secrets():
    client = TestClient(app_main.app)
    res = client.get("/api/eval/phase09")
    assert res.status_code == 200
    body = res.json()
    assert "benchmark_summary" in body
    assert "ai_evaluation" in body
    assert "safety_evaluation" in body
    text = res.text
    assert "AIza" not in text
