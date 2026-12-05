"""
Sentinel AI — Reproducible Benchmark Foundation (Phase 06 Task 16).

Compares identical fault conditions (`demo-payment-worker` termination) across:
1. Manual Operator Recovery (includes configurable/measured operator wait)
2. Deterministic Rule-Based Recovery
3. Gemini-Assisted Autonomous Recovery

Note: Deterministic recovery may be faster for simple known faults because it
does not incur external LLM network latency (~4-5s). Full comparative
benchmarking across multiple fault classes is scheduled for a future milestone.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))

from app.live_detector import LiveDetectorConfig
from app.live_monitor import LiveLabMonitor
from app.live_recovery import LiveOperatingMode, LiveRecoveryOrchestrator, RecoveryLimitsConfig
from app.live_supervisor import ProcessSupervisor
from app.memory import IncidentMemoryStore


async def run_deterministic_baseline_trial() -> dict:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
        store = IncidentMemoryStore(f"{tmpdir}/bench.db")
        sup = ProcessSupervisor(order_port=18081, payment_port=18082)
        mon = LiveLabMonitor(
            sup,
            detector_config=LiveDetectorConfig(startup_grace_seconds=0.0, consecutive_failure_threshold=2),
            memory_store=store,
        )
        mon.recovery = LiveRecoveryOrchestrator(
            sup,
            memory_store=store,
            limits=RecoveryLimitsConfig(service_cooldown_seconds=0.0),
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

            t_fault = time.monotonic()
            mon.detector.record_experimental_fault_timestamp_for_benchmark_only()
            await sup.stop_service("demo-payment-worker")
            await asyncio.sleep(0.2)
            await mon.run_cycle()
            await mon.run_cycle()
            inc = next(iter(mon.detector.incidents.values()))
            det_ms = round((time.monotonic() - t_fault) * 1000.0, 2)

            res = await mon.recovery.execute_guarded_recovery(
                monitor=mon,
                inc=inc,
                actor="benchmark-deterministic",
                is_autonomous=False,
            )
            total_ms = round((time.monotonic() - t_fault) * 1000.0, 2)
            return {
                "mode": "deterministic_rule_based_baseline",
                "fault_to_detection_ms": det_ms,
                "fault_to_verified_resolution_ms": total_ms,
                "verified": res["verification"]["verified"],
            }
        finally:
            await mon.aclose()
            sup.stop_all_sync()


if __name__ == "__main__":
    out = asyncio.run(run_deterministic_baseline_trial())
    print(json.dumps(out, indent=2))
