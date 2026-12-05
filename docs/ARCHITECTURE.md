# Sentinel AI — Architecture & AI Design

## 1. Closed-Loop Self-Healing Architecture

```
ClusterSimulator (6 Services, Logs, Dependency Propagation)
        │
        ▼ (1.5s Telemetry Tick + WebSocket Broadcast)
AnomalyDetector (Z-Score + Thresholds + Predictive Slope)
        │
        ▼ (Correlated Root Anomaly)
GeminiInvestigator (Log Sanitization + Memory Lookup + Gemini Structured JSON / Fallback)
        │
        ▼ (DiagnosisResult + Ranked RecoveryActions)
SafetyPolicyEngine (Independent Guardrails: Risk Tier, Cooldown, Max Retries)
        ├── LOW RISK (Autonomous) ──► Execute Recovery Action
        └── HIGH RISK / Assisted  ──► Human Approval Gate (UI) ──► Execute / Reject
                                              │
                                              ▼
                                 Post-Recovery Verifier (SLA Check)
                                              │
                                              ▼
                                 IncidentMemoryStore (SQLite) + Audit Log
```

## 2. Generative AI Integration & Safeguards

- **Model**: `gemini-2.5-flash` via `google-genai` SDK using `response_schema` for strict Pydantic-validated JSON output.
- **Prompt-Injection Defense**: Operational logs are untrusted data; `GeminiInvestigator.sanitize_text()` strips override directives and bounds length before prompt assembly.
- **Independent Safety Layer**: The AI never executes actions directly. Every proposed `RecoveryAction` is evaluated by `SafetyPolicyEngine` (`backend/app/safety.py`) which enforces:
  - High-risk actions (`rollback_deployment`, `reset_db_pool`) always require human approval.
  - Per-service cooldowns prevent remediation thrashing.
  - Max autonomous attempts (`2`) escalate to on-call engineers if verification fails.
- **Reproducible Evaluation**: `backend/app/evaluator.py` benchmarks 5 deterministic chaos scenarios against the investigation and policy pipeline.

## 3. Google Cloud Architecture & Cost Decisions

- **Single-Container Cloud Run (`Dockerfile`)**: Multi-stage build compiles the React/Vite bundle into `frontend/dist` and serves both the FastAPI REST/WebSocket API and static UI from one `uvicorn` process on port `8080`.
- **Cost Efficiency**: Configured with `--min-instances 0`, `--max-instances 3`, `512Mi` RAM, and `1 vCPU`, keeping idle cost at `$0` while scaling automatically during demos or traffic bursts.

## 4. Phase 06 — Guarded Autonomous Live Recovery (`live_recovery.py`)

```
LiveAnomalyDetector (DETECTED)
        │
        ▼
LiveInvestigationService (Gemini / Deterministic Fallback + Evidence Validator)
        │
        ▼
LiveSafetyPolicyEngine (Independent 13+ Rule Check: Mode, E-Stop, Circuit Breaker, Fresh Probe, Cooldown)
        ├── OBSERVE  ──► BLOCKED (Monitoring & investigation only)
        ├── COPILOT  ──► AWAITING_APPROVAL (Bound to incident + investigation + evidence_hash + TTL)
        └── AUTONOMOUS ► EXECUTING (ProcessSupervisor.restart_service) ──► VERIFYING (3/3 HTTP+Txns) ──► RESOLVED / ESCALATED
```

## 5. Phase 07 — Time Machine, Trust Center & CloudStore

- **Incident Event Store (`backend/app/incident_events.py`)**: Persists `live_incidents_archive` and chronological `incident_events` in SQLite for read-only **Incident Time Machine** replay across restarts.
- **Tamper-Evident Audit Chain (`backend/app/memory.py`)**: `audit_chain` table stores serialized SHA-256 hash-chained records (`seq_num`, `prev_hash`, `entry_hash`), verified via `GET /api/audit/verify`.
- **CloudStore Customer Demo (`frontend/src/components/CustomerStorefront.tsx`)**: Strictly scoped synthetic storefront (`/api/customer/*`, also accessible standalone at `/?view=customer`) with zero operator privileges.

## 6. Phase 09 — Comparative Benchmarking & Matched AI Evaluation

- **Benchmark Runner (`backend/benchmark_runner.py`, `docs/BENCHMARK_METHODOLOGY.md`)**: Executes isolated, matched `demo-payment-worker` termination trials across `deterministic_rule_based`, `gemini_autonomous`, and interactive `manual_operator` strategies without contaminating operational SQLite memory.
- **Matched AI Evaluation (`backend/app/live_evaluator.py`, `backend/eval_fixtures/live_eval_cases.py`)**: Evaluates deterministic and Gemini investigators on identical 15-case (`dev` + `held_out`) evidence snapshots, separating raw model recommendations from independent validation and final safety outcomes, served to the UI via `GET /api/eval/phase09`.

## 7. Phase 10A — Cloud Run Deployment Readiness

- **Hardened Single-Container Build (`Dockerfile`, `.dockerignore`)**: Multi-stage `node:22-alpine` + non-root `python:3.12-slim` image running 1 Uvicorn worker bound to `${PORT:-8080}` with `SENTINEL_ENV=cloud`, `/docs` disabled, restricted CORS, and `/tmp/sentinel_memory.db`.
- **IAM & Secret Governance (`deploy-gcp.ps1`, `cloudbuild.yaml`, `docs/CLOUD_DEPLOYMENT.md`)**: Enforces `--no-allow-unauthenticated`, `--max-instances 1`, `--min-instances 0`, and Google Secret Manager injection for `GEMINI_API_KEY` and `SENTINEL_OPERATOR_TOKEN`.
