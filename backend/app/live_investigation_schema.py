from __future__ import annotations

from enum import Enum
from typing import Any
from pydantic import BaseModel, Field

from .evidence_contract import EvidenceSnapshot

AUTHORIZED_LIVE_SERVICES = {"demo-order-api", "demo-payment-worker"}


class LiveActionType(str, Enum):
    RESTART_DEMO_PAYMENT_WORKER = "restart_demo_payment_worker"
    COLLECT_ADDITIONAL_EVIDENCE = "collect_additional_evidence"
    REQUEST_HUMAN_REVIEW = "request_human_review"
    NO_ACTION = "no_action"


class UncertaintyLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    INSUFFICIENT_EVIDENCE = "insufficient_evidence"


class GeminiInvestigationOutput(BaseModel):
    """Structured schema passed to Gemini SDK `response_schema`."""

    incident_summary: str
    observed_symptoms: list[str]
    likely_affected_component: str
    primary_root_cause_hypothesis: str
    supporting_evidence_ids: list[str]
    contradictory_evidence_ids: list[str] = Field(default_factory=list)
    alternative_hypotheses: list[str] = Field(default_factory=list)
    uncertainty_level: UncertaintyLevel
    uncertainty_explanation: str
    missing_evidence: list[str] = Field(default_factory=list)
    suggested_additional_observations: list[str] = Field(default_factory=list)
    customer_facing_impact: str
    proposed_recovery_action: LiveActionType
    recovery_target: str
    preconditions: list[str] = Field(default_factory=list)
    potential_risks: list[str] = Field(default_factory=list)
    expected_recovery_outcome: str
    independent_verification_requirements: list[str] = Field(default_factory=list)
    human_review_recommended: bool = True


class LiveInvestigationResult(BaseModel):
    """Application-verified investigation record attached to a LiveIncident."""

    investigation_id: str
    incident_id: str
    snapshot_id: str = ""
    snapshot_digest: str = ""
    recommendation_version: int = 1
    provider: str  # "gemini" | "deterministic_baseline" | "unavailable"
    model_id: str
    status: str  # "investigating" | "gemini_validated" | "deterministic_fallback" | "evidence_insufficient" | "validation_failed" | "unavailable"
    created_at: str
    latency_ms: float | None = None
    incident_summary: str
    observed_symptoms: list[str] = Field(default_factory=list)
    likely_affected_component: str
    primary_root_cause_hypothesis: str
    supporting_evidence_ids: list[str] = Field(default_factory=list)
    contradictory_evidence_ids: list[str] = Field(default_factory=list)
    alternative_hypotheses: list[str] = Field(default_factory=list)
    uncertainty_level: UncertaintyLevel
    uncertainty_explanation: str
    missing_evidence: list[str] = Field(default_factory=list)
    suggested_additional_observations: list[str] = Field(default_factory=list)
    customer_facing_impact: str
    proposed_recovery_action: LiveActionType
    recovery_target: str
    preconditions: list[str] = Field(default_factory=list)
    potential_risks: list[str] = Field(default_factory=list)
    expected_recovery_outcome: str
    independent_verification_requirements: list[str] = Field(default_factory=list)
    human_review_recommended: bool = True
    validation_passed: bool = False
    validation_errors: list[str] = Field(default_factory=list)
    fallback_reason: str | None = None
    retrieved_historical_incidents: list[dict[str, Any]] = Field(default_factory=list)


def validate_investigation_output(
    output: GeminiInvestigationOutput,
    snapshot: EvidenceSnapshot,
) -> tuple[bool, list[str]]:
    """
    Independent deterministic validation layer.
    Rejects fabricated evidence IDs, unauthorized services/targets, and unsupported actions.
    Note: Citation validation confirms IDs exist in the snapshot; it does not prove factual truth.
    """
    errors: list[str] = []
    valid_ids = {r.evidence_id for r in snapshot.evidence_records}

    if not output.incident_summary.strip():
        errors.append("incident_summary must not be empty.")
    if not output.primary_root_cause_hypothesis.strip():
        errors.append("primary_root_cause_hypothesis must not be empty.")

    if output.uncertainty_level != UncertaintyLevel.INSUFFICIENT_EVIDENCE and not output.supporting_evidence_ids:
        errors.append("supporting_evidence_ids must cite at least one snapshot evidence record.")

    for eid in output.supporting_evidence_ids:
        if eid not in valid_ids:
            errors.append(f"Fabricated or unknown supporting evidence ID: '{eid}'.")

    for eid in output.contradictory_evidence_ids:
        if eid not in valid_ids:
            errors.append(f"Fabricated or unknown contradictory evidence ID: '{eid}'.")

    if output.likely_affected_component not in (AUTHORIZED_LIVE_SERVICES | {"unknown", "none"}):
        errors.append(
            f"Unauthorized likely_affected_component: '{output.likely_affected_component}'."
        )

    if output.recovery_target not in (AUTHORIZED_LIVE_SERVICES | {"none", ""}):
        errors.append(f"Unauthorized recovery_target: '{output.recovery_target}'.")

    if output.proposed_recovery_action == LiveActionType.RESTART_DEMO_PAYMENT_WORKER:
        if output.recovery_target != "demo-payment-worker":
            errors.append("restart_demo_payment_worker must target 'demo-payment-worker'.")
        pay_probe = next(
            (p for p in snapshot.http_probes if p.get("service") == "demo-payment-worker"),
            None,
        )
        pay_failing = pay_probe is not None and not pay_probe.get("ok", True)
        tx_connect_err = any(
            not t.get("ok", True) and t.get("error_class") in ("payment_worker_unreachable", "connect_error", "timeout")
            for t in snapshot.transaction_outcomes
        )
        if not (pay_failing or tx_connect_err):
            errors.append(
                "Precondition failed: restart_demo_payment_worker requires observable payment-worker probe or downstream failure."
            )

    return (len(errors) == 0, errors)
