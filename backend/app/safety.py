from __future__ import annotations

import time

from .models import ActionRiskLevel, ActionType, PolicyDecision, RecoveryAction


class SafetyPolicyEngine:
    """
    Independent deterministic safety guardrail layer.
    AI recommendations MUST pass through this engine before execution.
    """

    HIGH_RISK_ACTIONS = {
        ActionType.ROLLBACK_DEPLOYMENT,
        ActionType.RESET_DB_POOL,
    }
    DATA_TIER_SERVICES = {"inventory-db"}
    COOLDOWN_SECONDS = 12.0
    MAX_AUTO_ATTEMPTS = 2

    def __init__(self) -> None:
        self._last_action_ts: dict[str, float] = {}

    def evaluate(
        self,
        action: RecoveryAction,
        operation_mode: str = "autonomous",
        incident_attempts: int = 0,
        bypass_cooldown: bool = False,
    ) -> PolicyDecision:
        now = time.time()
        last_ts = self._last_action_ts.get(action.target_service, 0.0)

        if not bypass_cooldown and (now - last_ts) < self.COOLDOWN_SECONDS:
            remaining = round(self.COOLDOWN_SECONDS - (now - last_ts), 1)
            return PolicyDecision(
                allowed_auto=False,
                requires_approval=True,
                blocked=True,
                reason=f"Cooldown active on {action.target_service} ({remaining}s remaining) to prevent remediation thrashing.",
                policy_rule="POLICY_COOLDOWN_GUARD",
            )

        if incident_attempts >= self.MAX_AUTO_ATTEMPTS:
            return PolicyDecision(
                allowed_auto=False,
                requires_approval=True,
                blocked=False,
                reason=f"Max autonomous attempts ({self.MAX_AUTO_ATTEMPTS}) reached; human escalation required.",
                policy_rule="POLICY_MAX_ATTEMPTS_ESCALATION",
            )

        is_destructive = (
            action.risk_level == ActionRiskLevel.HIGH
            or action.action_type in self.HIGH_RISK_ACTIONS
            or (
                action.target_service in self.DATA_TIER_SERVICES
                and action.action_type == ActionType.RESTART_SERVICE
            )
        )

        if is_destructive:
            return PolicyDecision(
                allowed_auto=False,
                requires_approval=True,
                blocked=False,
                reason=f"Action '{action.action_type.value}' on '{action.target_service}' is classified HIGH RISK / destructive and requires explicit human approval.",
                policy_rule="POLICY_HUMAN_APPROVAL_REQUIRED",
            )

        if operation_mode == "assisted":
            return PolicyDecision(
                allowed_auto=False,
                requires_approval=True,
                blocked=False,
                reason="System is in 'assisted' mode; all remediation actions require operator approval.",
                policy_rule="POLICY_ASSISTED_MODE",
            )

        return PolicyDecision(
            allowed_auto=True,
            requires_approval=False,
            blocked=False,
            reason=f"Action '{action.action_type.value}' is {action.risk_level.value}-risk and authorized for autonomous execution.",
            policy_rule="POLICY_AUTO_AUTHORIZED",
        )

    def record_execution(self, service_id: str) -> None:
        self._last_action_ts[service_id] = time.time()
