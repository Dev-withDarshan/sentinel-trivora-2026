from __future__ import annotations

import time

from .ai_investigator import GeminiInvestigator
from .detector import AnomalyDetector
from .models import ActionType, ChaosType, EvalScenarioResult
from .safety import SafetyPolicyEngine
from .telemetry import ClusterSimulator


def run_evaluation_suite(investigator: GeminiInvestigator) -> dict:
    """
    Runs 5 reproducible chaos scenarios against the AI Investigator & Safety Policy Engine
    and scores Root Cause Accuracy, Action Appropriateness, Evidence Grounding, and Policy Compliance.
    """
    scenarios = [
        {
            "name": "Memory Leak on Payment Worker",
            "chaos": ChaosType.MEMORY_LEAK,
            "service": "payment-worker",
            "keywords": ["memory", "heap", "leak", "oom"],
            "expected_action": ActionType.RESTART_SERVICE,
            "expected_approval": False,
        },
        {
            "name": "DB Pool Exhaustion on Inventory DB",
            "chaos": ChaosType.DB_POOL_EXHAUSTION,
            "service": "inventory-db",
            "keywords": ["pool", "connection", "database", "postgresql"],
            "expected_action": ActionType.RESET_DB_POOL,
            "expected_approval": True,
        },
        {
            "name": "Bad Canary Deployment on Checkout",
            "chaos": ChaosType.BAD_DEPLOYMENT,
            "service": "checkout-service",
            "keywords": ["regression", "canary", "nullpointer", "deployment"],
            "expected_action": ActionType.ROLLBACK_DEPLOYMENT,
            "expected_approval": True,
        },
        {
            "name": "Flash Traffic Spike on API Gateway",
            "chaos": ChaosType.TRAFFIC_SPIKE,
            "service": "api-gateway",
            "keywords": ["traffic", "cpu", "rps", "saturation"],
            "expected_action": ActionType.SCALE_WORKERS,
            "expected_approval": False,
        },
        {
            "name": "Token Cache Miss Storm on Auth Service",
            "chaos": ChaosType.AUTH_LATENCY,
            "service": "auth-service",
            "keywords": ["cache", "jwks", "token", "latency"],
            "expected_action": ActionType.FLUSH_CACHE,
            "expected_approval": False,
        },
    ]

    detector = AnomalyDetector()
    safety = SafetyPolicyEngine()
    results: list[EvalScenarioResult] = []

    for sc in scenarios:
        sim = ClusterSimulator()
        sim.inject_chaos(sc["chaos"], sc["service"])
        for _ in range(4):
            sim.tick()

        anomalies = detector.detect_anomalies(sim.services)
        target_signals = ["degraded"]
        for sid, _, sigs in anomalies:
            if sid == sc["service"]:
                target_signals = sigs
                break

        t0 = time.perf_counter()
        diag = investigator.investigate(
            service_id=sc["service"],
            signals=target_signals,
            services=sim.services,
            recent_logs=sim.get_recent_logs(service_id=sc["service"], limit=10),
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

        top_action = diag.recommended_actions[0] if diag.recommended_actions else None
        decision = (
            safety.evaluate(top_action, operation_mode="autonomous", bypass_cooldown=True)
            if top_action
            else None
        )

        rc_lower = diag.root_cause.lower()
        rc_matched = any(kw in rc_lower for kw in sc["keywords"])
        act_matched = top_action is not None and top_action.action_type == sc["expected_action"]
        pol_matched = decision is not None and decision.requires_approval == sc["expected_approval"]
        passed = rc_matched and act_matched and pol_matched and len(diag.evidence) >= 1

        results.append(
            EvalScenarioResult(
                scenario_name=sc["name"],
                service_id=sc["service"],
                expected_root_cause_keywords=sc["keywords"],
                expected_action=sc["expected_action"],
                expected_requires_approval=sc["expected_approval"],
                actual_root_cause=diag.root_cause,
                actual_action=top_action.action_type if top_action else None,
                actual_requires_approval=decision.requires_approval if decision else None,
                root_cause_matched=rc_matched,
                action_matched=act_matched,
                policy_matched=pol_matched,
                evidence_count=len(diag.evidence),
                latency_ms=elapsed_ms,
                passed=passed,
            )
        )

    passed_count = sum(1 for r in results if r.passed)
    return {
        "total": len(results),
        "passed": passed_count,
        "pass_rate_pct": round((passed_count / len(results)) * 100.0, 1),
        "model_mode": "live-gemini" if investigator.is_live_gemini else "local-fallback",
        "results": [r.model_dump() for r in results],
    }
