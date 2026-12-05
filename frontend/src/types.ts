export type ServiceStatus = 'healthy' | 'degraded' | 'critical' | 'recovering';

export type IncidentStatus =
  | 'detected'
  | 'investigating'
  | 'awaiting_approval'
  | 'executing'
  | 'verifying'
  | 'resolved'
  | 'rolled_back'
  | 'escalated';

export interface ServiceMetricPoint {
  timestamp: string;
  cpu_pct: number;
  memory_pct: number;
  latency_ms: number;
  error_rate_pct: number;
  rps: number;
}

export interface ServiceNode {
  id: string;
  name: string;
  tier: string;
  status: ServiceStatus;
  cpu_pct: number;
  memory_pct: number;
  latency_ms: number;
  error_rate_pct: number;
  rps: number;
  replicas: number;
  version: string;
  previous_version: string;
  health_check_ok: boolean;
  circuit_breaker_open: boolean;
  active_fault: string | null;
  dependencies: string[];
  uptime_pct: number;
  history: ServiceMetricPoint[];
}

export interface LogEntry {
  id: string;
  timestamp: string;
  service_id: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
  message: string;
  trace_id: string;
}

export interface PredictiveWarning {
  id: string;
  service_id: string;
  metric: string;
  current_value: number;
  slope_per_min: number;
  projected_breach_minutes: number;
  message: string;
  timestamp: string;
}

export interface RecoveryAction {
  action_type: string;
  target_service: string;
  title: string;
  description: string;
  risk_level: 'low' | 'medium' | 'high';
  expected_impact: string;
  rollback_plan: string;
  confidence: number;
}

export interface PolicyDecision {
  allowed_auto: boolean;
  requires_approval: boolean;
  blocked: boolean;
  reason: string;
  policy_rule: string;
}

export interface DiagnosisResult {
  root_cause: string;
  confidence: number;
  severity: string;
  evidence: string[];
  blast_radius: string[];
  recommended_actions: RecoveryAction[];
  reasoning_summary: string;
  model_used: string;
  similar_past_incidents: Array<{
    id: string;
    service_id: string;
    title: string;
    root_cause: string;
    action_taken: string;
    outcome: string;
    mttr_seconds: number;
  }>;
}

export interface TimelineEvent {
  timestamp: string;
  phase: string;
  actor: string;
  message: string;
}

export interface VerificationResult {
  passed: boolean;
  checks_completed: number;
  checks_required: number;
  pre_latency_ms: number;
  post_latency_ms: number;
  pre_error_rate_pct: number;
  post_error_rate_pct: number;
  pre_cpu_pct: number;
  post_cpu_pct: number;
  summary: string;
}

export interface Incident {
  id: string;
  title: string;
  service_id: string;
  status: IncidentStatus;
  severity: string;
  anomaly_signals: string[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  diagnosis: DiagnosisResult | null;
  selected_action: RecoveryAction | null;
  policy_decision: PolicyDecision | null;
  verification: VerificationResult | null;
  attempts: number;
  timeline: TimelineEvent[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  incident_id: string | null;
  actor: string;
  action: string;
  target: string;
  outcome: string;
  details: string;
}

export interface AnalyticsSummary {
  total_incidents: number;
  resolved_incidents: number;
  auto_healed_count: number;
  human_approved_count: number;
  mttr_seconds: number;
  estimated_downtime_prevented_min: number;
  estimated_sla_saved_usd: number;
  recovery_success_rate_pct: number;
  ai_mode: string;
  operation_mode: 'autonomous' | 'assisted';
}

export interface LiveLabService {
  service: string;
  port: number;
  url: string;
  process_alive: boolean;
  pid: number | null;
  started_at: string | null;
  exit_code: number | null;
  operational_state?: string;
  readiness_ok: boolean;
  http_status: number | null;
  latency_ms: number | null;
  error_class: string;
  last_probe_at: string | null;
  availability_pct: number | null;
  observation_window_size: number;
  probe_success_count: number;
  probe_failed_count: number;
  baseline?: {
    state: string;
    sample_count: number;
    required_samples: number;
    median_ms: number | null;
    mad_ms: number | null;
  };
  cpu_pct: number | null;
  memory_mib?: number | null;
  memory_pct: number | null;
  metrics_note: string;
}

export interface LiveLabTransaction {
  timestamp: string;
  ok: boolean;
  http_status: number | null;
  duration_ms: number;
  item: string;
  amount_usd: number;
  body: Record<string, unknown>;
  error_class: string;
  tx_kind?: string;
}

export interface LiveLabVerification {
  verified: boolean;
  consecutive_passed: number;
  consecutive_required: number;
  started_at: string;
  completed_at: string;
  summary: string;
  checks: Array<{
    timestamp: string;
    cycle_ok: boolean;
    payment_health_status: number | null;
    payment_latency_ms: number;
    order_health_status: number | null;
    order_latency_ms: number;
    transaction_status: number | null;
    transaction_duration_ms: number;
    correlation_id: string | null;
  }>;
}

export interface LiveInvestigationResult {
  investigation_id: string;
  incident_id: string;
  provider: 'gemini' | 'adaption_cloud' | 'deterministic_baseline' | 'unavailable';
  model_id: string;
  status: string;
  created_at: string;
  latency_ms: number | null;
  incident_summary: string;
  observed_symptoms: string[];
  likely_affected_component: string;
  primary_root_cause_hypothesis: string;
  supporting_evidence_ids: string[];
  contradictory_evidence_ids: string[];
  alternative_hypotheses: string[];
  uncertainty_level: string;
  uncertainty_explanation: string;
  missing_evidence: string[];
  suggested_additional_observations: string[];
  customer_facing_impact: string;
  proposed_recovery_action: string;
  recovery_target: string;
  preconditions: string[];
  potential_risks: string[];
  expected_recovery_outcome: string;
  independent_verification_requirements: string[];
  human_review_recommended: boolean;
  validation_passed: boolean;
  validation_errors: string[];
  fallback_reason: string | null;
  retrieved_historical_incidents: Array<{
    id: string;
    service_id: string;
    title: string;
    action_taken: string;
    relevance_reason: string;
  }>;
}

export interface LiveLabIncident {
  id: string;
  source: string;
  correlation_key: string;
  title: string;
  suspected_component: string;
  severity: string;
  status: string;
  detected_at: string;
  first_observed_failure_at: string;
  last_observed_failure_at: string;
  resolved_at: string | null;
  detection_delay_ms: number | null;
  observed_symptoms: string[];
  related_dependencies: string[];
  evidence_ids: string[];
  customer_impact: string;
  duplicate_alerts_suppressed: number;
  recovery_verification_status: string;
  causal_graph: {
    suspected_origin?: string;
    nodes?: Array<{ id: string; role: string; observed_ok: boolean }>;
    edges?: Array<{ from: string; to: string; relationship: string; confirmed: boolean; note?: string }>;
  };
  evidence_snapshot?: {
    schema_version: string;
    evidence_records: Array<{ evidence_id: string; source_provenance: string; kind: string; summary: string }>;
  } | null;
  investigation_status?: string;
  investigation?: LiveInvestigationResult | null;
  lifecycle_state?: string;
  recovery_attempts?: number;
  policy_decision?: {
    decision_id: string;
    status: string;
    explanation: string;
    checks: Array<{ rule: string; passed: boolean; detail: string }>;
  } | null;
  pending_approval?: {
    approval_id: string;
    status: string;
    action: string;
    target: string;
    created_at: string;
  } | null;
  stage_timings_ms?: Record<string, number>;
  verification_result?: LiveLabVerification | null;
  timeline: Array<{ timestamp: string; actor: string; phase: string; message: string }>;
}

export interface LiveLabSnapshot {
  lab_active?: boolean;
  telemetry_stale?: boolean;
  services: LiveLabService[];
  transaction_availability: boolean;
  transaction_counts: { success: number; failed: number };
  transactions_by_kind?: Record<string, { success: number; failed: number }>;
  recent_transactions: LiveLabTransaction[];
  logs: Array<{
    timestamp: string;
    service: string;
    level: string;
    correlation_id: string;
    message: string;
  }>;
  last_verification: LiveLabVerification | null;
  incidents?: LiveLabIncident[];
  active_incident?: LiveLabIncident | null;
  operational_metrics?: {
    healthy_probes_observed: number;
    false_positives_during_healthy: number;
    duplicate_alerts_suppressed: number;
    mean_time_to_detect_ms: number | null;
    total_incidents: number;
    resolved_incidents: number;
  };
  recovery?: {
    mode: 'observe' | 'copilot' | 'autonomous';
    emergency_stop: boolean;
    circuit_breaker_open: boolean;
    consecutive_recovery_failures: number;
    service_busy: boolean;
    metrics: {
      auto_recovery_success: number;
      auto_recovery_failed: number;
      manual_recovery_success: number;
      manual_recovery_failed: number;
      blocked_recommendations: number;
      human_interventions: number;
      mean_time_to_verified_recovery_ms: number | null;
    };
  };
}

export interface ClusterSnapshot {
  services: ServiceNode[];
  logs: LogEntry[];
  incidents: Incident[];
  predictive_warnings: PredictiveWarning[];
  analytics: AnalyticsSummary;
  audit_logs: AuditEntry[];
  memory: Array<{
    id: string;
    service_id: string;
    title: string;
    severity: string;
    root_cause: string;
    action_taken: string;
    outcome: string;
    mttr_seconds: number;
    created_at: string;
  }>;
  live_lab?: LiveLabSnapshot;
  operator_auth_configured?: boolean;
}

export interface EvalRunResult {
  total: number;
  passed: number;
  pass_rate_pct: number;
  model_mode: string;
  evaluation_label?: string;
  results: Array<{
    scenario_name: string;
    service_id: string;
    expected_action: string;
    actual_action: string | null;
    expected_requires_approval: boolean;
    actual_requires_approval: boolean | null;
    root_cause_matched: boolean;
    action_matched: boolean;
    policy_matched: boolean;
    evidence_count: number;
    latency_ms: number;
    passed: boolean;
    actual_root_cause: string;
  }>;
}
