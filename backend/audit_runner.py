"""
Sentinel AI — Phase 12 Reproducible Final Integrity Audit Runner.

Performs non-destructive repository, benchmark arithmetic, API/WebSocket,
CloudStore, Incident Replay, Audit Chain, and one genuine E2E live recovery
experiment against http://127.0.0.1:8000, always returning Live Lab to OBSERVE
mode and stopping audit-owned Live Lab processes on exit.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request

from dotenv import dotenv_values
import websockets

REPO_ROOT = Path(__file__).resolve().parent.parent
EVIDENCE_DIR = REPO_ROOT / "docs" / "evidence"
BASE_URL = "http://127.0.0.1:8000"


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _http_req(path: str, method: str = "GET", body: dict | None = None, token: str | None = None) -> tuple[int, dict | str]:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-Operator-Token"] = token
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            try:
                return resp.status, json.loads(raw)
            except json.JSONDecodeError:
                return resp.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, raw


async def _check_websocket() -> dict:
    async with websockets.connect("ws://127.0.0.1:8000/ws/stream") as ws:
        msg = await asyncio.wait_for(ws.recv(), timeout=5.0)
        data = json.loads(msg)
        return {
            "connected": True,
            "has_services": "services" in data,
            "has_live_lab": "live_lab" in data,
            "sim_service_count": len(data.get("services", [])),
        }


def verify_benchmarks() -> dict:
    p6 = json.loads((EVIDENCE_DIR / "phase_06_experiments.json").read_text(encoding="utf-8"))
    p6_durs = [t["stage_timings_ms"]["fault_to_resolution_ms"] for t in p6["autonomous_trials"]]
    p7 = json.loads((EVIDENCE_DIR / "phase_07_demo.json").read_text(encoding="utf-8"))
    p9_t = json.loads((EVIDENCE_DIR / "phase_09_benchmark_trials.json").read_text(encoding="utf-8"))["trials"]
    det_durs = [t["fault_to_resolution_ms"] for t in p9_t if t["strategy"] == "deterministic_rule_based" and t["success"]]
    gem_durs = [t["fault_to_resolution_ms"] for t in p9_t if t["strategy"] == "gemini_autonomous" and t["success"]]
    p9_ai = json.loads((EVIDENCE_DIR / "phase_09_ai_evaluation.json").read_text(encoding="utf-8"))
    p9_saf = json.loads((EVIDENCE_DIR / "phase_09_safety_evaluation.json").read_text(encoding="utf-8"))

    return {
        "phase_06_mean_ms": round(statistics.mean(p6_durs), 2),
        "phase_06_trials_ms": p6_durs,
        "phase_07_recovery_ms": p7["autonomous_incident"]["stage_timings_ms"]["fault_to_resolution_ms"],
        "phase_09_det_count": len(det_durs),
        "phase_09_det_mean_ms": round(statistics.mean(det_durs), 2),
        "phase_09_det_median_ms": round(statistics.median(det_durs), 2),
        "phase_09_gem_count": len(gem_durs),
        "phase_09_gem_mean_ms": round(statistics.mean(gem_durs), 2),
        "phase_09_gem_median_ms": round(statistics.median(gem_durs), 2),
        "ai_det_passed": p9_ai["deterministic_baseline"]["passed"],
        "ai_det_total": p9_ai["deterministic_baseline"]["total_cases"],
        "ai_gem_passed": p9_ai["gemini_matched"]["passed"],
        "ai_gem_total": p9_ai["gemini_matched"]["total_cases"],
        "ai_gem_held_out": p9_ai["gemini_matched"]["held_out_summary"],
        "safety_blocked": p9_saf["blocked_count"],
        "safety_total": p9_saf["total_scenarios"],
    }


def run_e2e_live_experiment(token: str) -> dict:
    res: dict = {"started_at": _utc_now()}
    try:
        # 1. Confirm Observe Mode & Start Lab
        st_hlth, hlth = _http_req("/api/health")
        res["health"] = {"status_code": st_hlth, "ai_mode": hlth.get("ai_mode"), "gemini_model": hlth.get("gemini_model")}

        _http_req("/api/live-lab/mode", method="POST", body={"mode": "observe", "confirm_autonomous": False}, token=token)
        st_unauth, _ = _http_req("/api/live-lab/start", method="POST")
        st_start, _ = _http_req("/api/live-lab/start", method="POST", token=token)
        res["auth_check"] = {"unauthenticated_status": st_unauth, "authenticated_start_status": st_start}

        # 2. Wait for both real services healthy
        svcs = []
        for _ in range(30):
            _, st = _http_req("/api/state")
            svcs = st["live_lab"]["services"]
            if all(s.get("operational_state") == "healthy" for s in svcs):
                break
            time.sleep(0.5)
        pay_before = next(s for s in svcs if s["service"] == "demo-payment-worker")
        ord_before = next(s for s in svcs if s["service"] == "demo-order-api")
        res["pre_outage_services"] = {
            "order_api": {"state": ord_before.get("operational_state"), "pid": ord_before.get("pid"), "cpu_pct": ord_before.get("cpu_pct"), "memory_mib": ord_before.get("memory_mib"), "latency_ms": ord_before.get("latency_ms")},
            "payment_worker": {"state": pay_before.get("operational_state"), "pid": pay_before.get("pid"), "cpu_pct": pay_before.get("cpu_pct"), "memory_mib": pay_before.get("memory_mib"), "latency_ms": pay_before.get("latency_ms")},
        }

        # 3. Pre-outage CloudStore order
        ts_key = int(time.time())
        st_pre, pre_ord = _http_req("/api/customer/orders", method="POST", body={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"audit-pre-{ts_key}"})
        st_dup, dup_ord = _http_req("/api/customer/orders", method="POST", body={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"audit-pre-{ts_key}"})
        res["pre_outage_order"] = {"status_code": st_pre, "ok": pre_ord.get("ok"), "http_status": pre_ord.get("http_status"), "duration_ms": pre_ord.get("duration_ms"), "idempotent_replay": dup_ord.get("idempotent_replay", False)}

        # 4. Enable Autonomous Mode & stop Payment Worker
        _, st_before_stop = _http_req("/api/state")
        pre_existing_ids = {i["id"] for i in st_before_stop["live_lab"].get("incidents", [])}
        st_auto, _ = _http_req("/api/live-lab/mode", method="POST", body={"mode": "autonomous", "confirm_autonomous": True}, token=token)
        st_stop, _ = _http_req("/api/live-lab/chaos/stop-payment", method="POST", token=token)
        res["autonomous_enabled_status"] = st_auto
        res["stop_worker_status"] = st_stop

        # 5. Outage CloudStore order
        st_out, out_ord = _http_req("/api/customer/orders", method="POST", body={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"audit-out-{ts_key}"})
        res["outage_order"] = {"status_code": st_out, "ok": out_ord.get("ok"), "http_status": out_ord.get("http_status"), "error_class": out_ord.get("error_class"), "duration_ms": out_ord.get("duration_ms")}

        # 6. Wait for NEW incident autonomous detection -> Gemini -> policy -> restart -> 3/3 verification -> resolved
        resolved_inc = None
        for _ in range(90):
            _, st = _http_req("/api/state")
            incs = st["live_lab"].get("incidents", [])
            for inc in incs:
                if inc["id"] not in pre_existing_ids and inc.get("status") == "resolved":
                    resolved_inc = inc
                    break
            if resolved_inc:
                break
            time.sleep(0.5)

        if resolved_inc:
            _, st_after = _http_req("/api/state")
            pay_after = next(s for s in st_after["live_lab"]["services"] if s["service"] == "demo-payment-worker")
            inv = resolved_inc.get("investigation") or {}
            pol = resolved_inc.get("policy_decision") or {}
            ver = resolved_inc.get("verification_result") or {}
            res["recovery_experiment"] = {
                "incident_id": resolved_inc.get("id"),
                "status": resolved_inc.get("status"),
                "lifecycle_state": resolved_inc.get("lifecycle_state"),
                "original_pid": pay_before.get("pid"),
                "replacement_pid": pay_after.get("pid"),
                "ai_provider": inv.get("provider"),
                "ai_model": inv.get("model_id"),
                "validation_passed": inv.get("validation_passed"),
                "policy_status": pol.get("status"),
                "verification_passed": ver.get("verified"),
                "verification_checks": f"{ver.get('consecutive_passed')}/{ver.get('consecutive_required')}",
                "stage_timings_ms": resolved_inc.get("stage_timings_ms"),
            }
        else:
            res["recovery_experiment"] = {"status": "timed_out_or_blocked"}

        # 7. Post-recovery CloudStore order
        st_post, post_ord = _http_req("/api/customer/orders", method="POST", body={"product_id": "gpu-node-standard", "quantity": 1, "idempotency_key": f"audit-post-{ts_key}"})
        res["post_recovery_order"] = {"status_code": st_post, "ok": post_ord.get("ok"), "http_status": post_ord.get("http_status"), "duration_ms": post_ord.get("duration_ms")}

        # 8. Replay, Trust Center, Audit Verification
        st_rep, rep_list = _http_req("/api/live-lab/replay/incidents")
        st_tc, tc = _http_req("/api/live-lab/trust-center")
        st_aud, aud = _http_req("/api/audit/verify")
        res["governance_checks"] = {
            "replay_status": st_rep,
            "archived_incidents_count": len(rep_list.get("incidents", [])) if isinstance(rep_list, dict) else 0,
            "trust_center_status": st_tc,
            "audit_verify_status": st_aud,
            "audit_chain_valid": aud.get("valid") if isinstance(aud, dict) else False,
            "audit_chain_entries": aud.get("total_chain_entries") if isinstance(aud, dict) else 0,
        }
    finally:
        # Always return to OBSERVE mode & stop Live Lab
        _http_req("/api/live-lab/mode", method="POST", body={"mode": "observe", "confirm_autonomous": False}, token=token)
        _http_req("/api/live-lab/stop", method="POST", token=token)
    return res


def main() -> None:
    env_vals = dotenv_values(REPO_ROOT / ".env")
    token = (env_vals.get("SENTINEL_OPERATOR_TOKEN") or "").strip()
    if not token:
        print("ERROR: SENTINEL_OPERATOR_TOKEN missing in .env", file=sys.stderr)
        sys.exit(1)

    git_head = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=REPO_ROOT, text=True).strip()
    git_branch = subprocess.check_output(["git", "branch", "--show-current"], cwd=REPO_ROOT, text=True).strip()
    ws_info = asyncio.run(_check_websocket())
    benchmarks = verify_benchmarks()
    e2e = run_e2e_live_experiment(token)

    output = {
        "schema_version": "1.0.0",
        "audited_at": _utc_now(),
        "git_branch": git_branch,
        "git_head": git_head,
        "websocket_check": ws_info,
        "benchmark_recalculation": benchmarks,
        "e2e_live_experiment": e2e,
    }
    out_path = EVIDENCE_DIR / "final_integrity_results.json"
    out_path.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
