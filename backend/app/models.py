from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ServiceStatus(str, Enum):
    HEALTHY = "healthy"
    DEGRADED = "degraded"
    CRITICAL = "critical"
    RECOVERING = "recovering"


class ActionRiskLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class IncidentStatus(str, Enum):
    DETECTED = "detected"
    INVESTIGATING = "investigating"
    AWAITING_APPROVAL = "awaiting_approval"
    EXECUTING = "executing"
    VERIFYING = "verifying"
    RESOLVED = "resolved"
    ROLLED_BACK = "rolled_back"
    ESCALATED = "escalated"


class ActionType(str, Enum):
    SCALE_WORKERS = "scale_workers"
    FLUSH_CACHE = "flush_cache"
    ENABLE_CIRCUIT_BREAKER = "enable_circuit_breaker"
    RESTART_SERVICE = "restart_service"
    ROLLBACK_DEPLOYMENT = "rollback_deployment"
    RESET_DB_POOL = "reset_db_pool"


class ChaosType(str, Enum):
    MEMORY_LEAK = "memory_leak"
    DB_POOL_EXHAUSTION = "db_pool_exhaustion"
    BAD_DEPLOYMENT = "bad_deployment"
    TRAFFIC_SPIKE = "traffic_spike"
    AUTH_LATENCY = "auth_latency"


class ServiceMetricPoint(BaseModel):
    timestamp: str
    cpu_pct: float
    memory_pct: float
    latency_ms: float
    error_rate_pct: float
    rps: float


class ServiceNode(BaseModel):
    id: str
    name: str
    tier: str  # "edge" | "core" | "worker" | "data"
    status: ServiceStatus = ServiceStatus.HEALTHY
    cpu_pct: float = 22.0
    memory_pct: float = 38.0
    latency_ms: float = 24.0
    error_rate_pct: float = 0.1
    rps: float = 120.0
    replicas: int = 2
    version: str = "v2.4.1"
    previous_version: str = "v2.4.0"
    health_check_ok: bool = True
    circuit_breaker_open: bool = False
    active_fault: str | None = None
    dependencies: list[str] = Field(default_factory=list)
    uptime_pct: float = 99.98
    history: list[ServiceMetricPoint] = Field(default_factory=list)


class LogEntry(BaseModel):
    id: str
    timestamp: str
    service_id: str
    level: str  # "INFO" | "WARN" | "ERROR" | "CRITICAL"
    message: str
    trace_id: str


class PredictiveWarning(BaseModel):
    id: str
    service_id: str
    metric: str
    current_value: float
    slope_per_min: float
    projected_breach_minutes: float
    message: str
    timestamp: str


class RecoveryAction(BaseModel):
    action_type: ActionType
    target_service: str
    title: str
    description: str
    risk_level: ActionRiskLevel
    expected_impact: str
    rollback_plan: str
    confidence: float = 0.85


class PolicyDecision(BaseModel):
    allowed_auto: bool
    requires_approval: bool
    blocked: bool
    reason: str
    policy_rule: str


class DiagnosisResult(BaseModel):
    root_cause: str
    confidence: float
    severity: str  # "low" | "medium" | "high" | "critical"
    evidence: list[str]
    blast_radius: list[str]
    recommended_actions: list[RecoveryAction]
    reasoning_summary: str
    model_used: str
    similar_past_incidents: list[dict[str, Any]] = Field(default_factory=list)


class TimelineEvent(BaseModel):
    timestamp: str
    phase: str
    actor: str  # "detector" | "gemini-ai" | "safety-policy" | "healer" | "human" | "verifier"
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class VerificationResult(BaseModel):
    passed: bool
    checks_completed: int
    checks_required: int
    pre_latency_ms: float
    post_latency_ms: float
    pre_error_rate_pct: float
    post_error_rate_pct: float
    pre_cpu_pct: float
    post_cpu_pct: float
    summary: str


class Incident(BaseModel):
    id: str
    title: str
    service_id: str
    status: IncidentStatus
    severity: str
    anomaly_signals: list[str]
    created_at: str
    updated_at: str
    resolved_at: str | None = None
    diagnosis: DiagnosisResult | None = None
    selected_action: RecoveryAction | None = None
    policy_decision: PolicyDecision | None = None
    verification: VerificationResult | None = None
    attempts: int = 0
    timeline: list[TimelineEvent] = Field(default_factory=list)
    pre_metrics: dict[str, float] = Field(default_factory=dict)
    post_metrics: dict[str, float] = Field(default_factory=dict)


class AuditEntry(BaseModel):
    id: str
    timestamp: str
    incident_id: str | None = None
    actor: str
    action: str
    target: str
    outcome: str
    details: str


class AnalyticsSummary(BaseModel):
    total_incidents: int
    resolved_incidents: int
    auto_healed_count: int
    human_approved_count: int
    mttr_seconds: float
    estimated_downtime_prevented_min: float
    estimated_sla_saved_usd: float
    recovery_success_rate_pct: float
    ai_mode: str
    operation_mode: str


class EvalScenarioResult(BaseModel):
    scenario_name: str
    service_id: str
    expected_root_cause_keywords: list[str]
    expected_action: ActionType
    expected_requires_approval: bool
    actual_root_cause: str
    actual_action: ActionType | None
    actual_requires_approval: bool | None
    root_cause_matched: bool
    action_matched: bool
    policy_matched: bool
    evidence_count: int
    latency_ms: float
    passed: bool
