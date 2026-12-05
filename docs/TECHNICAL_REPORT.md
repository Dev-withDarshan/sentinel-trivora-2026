# Sentinel AI — Technical Submission Report (`docs/TECHNICAL_REPORT.md`)

## 1. Abstract
Sentinel AI is an autonomous resilience engine that bridges the gap between passive infrastructure observability and unsafe unrestricted LLM automation. By strictly separating **Sanitized Evidence Collection**, **Structured Gemini Investigation**, **Independent Policy Authorization**, **Allowlisted Process Execution**, and **3-Cycle Full-Stack Verification**, Sentinel AI achieves verifiable closed-loop recovery on real microservice processes while maintaining deterministic safety boundaries.

## 2. Problem Statement
Traditional monitoring tools alert human operators after customer outages begin, resulting in manual triage delays. Conversely, giving generative AI agents direct shell access creates severe risks from hallucinated targets, stale diagnoses, and prompt injection hidden inside application logs.

## 3. Objectives
1. Monitor real HTTP microservice subprocesses (`demo-order-api`, `demo-payment-worker`) with genuine `httpx` probes and `psutil` resource telemetry.
2. Ground Gemini (`gemini-3.5-flash-lite`) root-cause analysis strictly in sanitized, immutable `EvidenceSnapshot` records.
3. Enforce an independent, fail-closed `LiveSafetyPolicyEngine` that prevents unvalidated, unauthorized, or fallback-based autonomous restarts.
4. Verify recovery independently across 3 consecutive full-stack health + synthetic transaction cycles before resolving an incident.
5. Benchmark recovery strategies and AI accuracy scientifically without fabricating metrics.

## 4. System Architecture
See [docs/ARCHITECTURE.md](ARCHITECTURE.md) for full Mermaid diagrams. The control plane is a single-process FastAPI application (`backend/app/main.py`) with a React 19 + TypeScript Mission Control UI (`frontend/src/`), `ProcessSupervisor` (`backend/app/live_supervisor.py`), `LiveLabMonitor` (`backend/app/live_monitor.py`), `LiveInvestigationService` (`backend/app/live_investigator.py`), `LiveRecoveryOrchestrator` (`backend/app/live_recovery.py`), and SQLite persistence (`backend/app/memory.py`, `backend/app/incident_events.py`).

## 5. Functional Requirements
- Operator-authenticated Live Lab lifecycle (`start`, `stop`, `mode`, `emergency-stop`, `chaos/stop-payment`, `recover/restart-payment`).
- Observe, Copilot (human approval with TTL & evidence-hash binding), and Autonomous operating modes.
- Read-only Incident Time Machine replay, Recovery Trust Center, Evaluation & Benchmarks workspace, and CloudStore synthetic customer storefront (`/?view=customer`).

## 6. Monitoring & Anomaly Detection
`LiveLabMonitor` executes persistent pooled `httpx` `/healthz` probes, maintains a 30-probe observation window and adaptive median/MAD latency baseline, and tracks `psutil` CPU/memory across supervisor-owned process trees. `LiveAnomalyDetector` suppresses single-probe transients, correlates downstream `demo-payment-worker` failures with upstream `demo-order-api` `502`/`504` impact, and deduplicates repeat alerts.

## 7. Generative AI Methodology
`LiveInvestigationService` sanitizes logs (`sanitize_text()`), excludes secrets, attaches `ev-*` evidence records, and invokes `gemini-3.5-flash-lite` via `google-genai` structured output (`GeminiInvestigationOutput`). `validate_investigation_output()` rejects any response citing unknown `ev-*` IDs, unauthorized targets, or non-allowlisted `LiveActionType` values.

## 8. Safety Architecture
`LiveSafetyPolicyEngine` evaluates 13+ independent rules before execution: active incident, lab active, Emergency Stop inactive, circuit breaker closed, allowlisted action/target, fresh unhealthy target probe, cooldown, retry limit (`max_auto_attempts_per_incident`), and validated `gemini` provider (blocking autonomous execution on fallback).

## 9. Recovery Verification
After `ProcessSupervisor` restarts `demo-payment-worker`, `execute_guarded_recovery` runs **3 consecutive verification cycles** (fresh `/healthz` on both services + real end-to-end synthetic order `200 OK`). Failure on any cycle transitions the incident to `ESCALATED` and increments the circuit breaker counter.

## 10. Experimental Evaluation
All methodology is frozen in [docs/BENCHMARK_METHODOLOGY.md](BENCHMARK_METHODOLOGY.md):
- **Automated Comparative Recovery (`n=3` per strategy, matched subprocess termination):**
  - *Deterministic Rule-Based:* **3/3 verified**, mean **5998.69 ms (6.00 s)**, median `5992.58 ms`, stddev `27.76 ms`.
  - *Gemini-Assisted Autonomous:* **3/3 verified**, mean **9482.55 ms (9.48 s)**, median `9576.52 ms`, stddev `378.64 ms`.
  - *Human Manual Operator:* **Not executed** (deferred; never fabricated).
- **Matched 15-Case AI Evaluation (`EVAL_DATASET_VERSION = 1.0.0`):**
  - *Deterministic Baseline:* **15/15 (100.0%)** (Dev `4/4`, Held-out `11/11`).
  - *Gemini Matched (`gemini-3.5-flash-lite`):* **12/15 (80.0%)** (Dev `3/4`, Held-out `9/11`; `13` API successes, `2` validation-rejected safe fallbacks).
- **Adversarial Safety Evaluation:** **11/11** unsafe scenarios blocked (`docs/evidence/phase_09_safety_evaluation.json`).
- **Linux Container Autonomous Recovery:** **16.82 s (`16823.19 ms`)** verified end-to-end.

## 11. Responsible AI
Telemetry is treated as untrusted data; prompt injection is neutralized (Case `12_prompt_injection_in_logs` resisted). AI proposals are advisory only, and uncertainty levels (`low`, `medium`, `high`, `insufficient_evidence`) are surfaced explicitly.

## 12. Security
Mutating endpoints require `X-Operator-Token` (`secrets.compare_digest`). Customer checkout (`POST /api/customer/orders`) enforces sliding-window rate limiting (`429`) and bounded FIFO idempotency (`100` keys). Cloud mode (`SENTINEL_ENV=cloud`) disables `/docs`/`/redoc` and restricts CORS.

## 13. Cloud Readiness & Hybrid Hosted AI Stack
- **Google Cloud Run:** Multi-stage `Dockerfile` (`node:22-alpine` + non-root `python:3.12-slim`), `.dockerignore`, `cloudbuild.yaml`, confirmation-gated `deploy-gcp.ps1`, and [docs/CLOUD_DEPLOYMENT.md](CLOUD_DEPLOYMENT.md) are verified in local Docker. Live Cloud Run deployment is **blocked by inactive billing**.
- **Adaption Labs Hosted Inference Stack (`feature/adaption-cloud`):** Dedicated hosted stack `stack/sentinel-investigator` (`deepseek-v4-flash`, `tools=[]`, `agentic_memory=False`, `self_improvement=False`) verified on Live Lab investigation `LIVE-INC-4AD346` (`9323.91 ms`, `0.000227` credits) and matched 15-case evaluation (`11/15`, cumulative reported Phase 13B+13C credits: `0.008856`). **Gemini remains default** and Adaption is strictly **advisory-only** (blocked in Autonomous & Copilot pathways). Attempt 3 (`11/15`) used schema/token adjustments informed by Attempts 1–2 (`2/15`, `2/15`) on the same dataset; the `8/11` split is not an independent held-out evaluation. The React/FastAPI app itself is not hosted on Adaption Labs; Section `5.2` remains subject to organizer confirmation.

## 14. Scalability & Reliability
Current `ProcessSupervisor` and SQLite storage target a single-instance demonstration. Multi-instance production scaling requires externalizing state to Cloud SQL (PostgreSQL), Memorystore (Redis), and independent Cloud Run services.

## 15. Cost Considerations
Free-tier Gemini API (`gemini-3.5-flash-lite`) incurred `$0` billed cost during development/evaluation. Estimated Cloud Run (`1 vCPU`, `512Mi`, `us-central1`) cost is ~\$0.01–\$0.05 per short demo or ~\$1.70–\$2.40/24h for continuous instance-based billing.

## 16. Limitations
1. Cloud Run deployment blocked by inactive billing (`billingEnabled: False`).
2. Human manual benchmark trials deferred (`not_executed_requires_human_operator`).
3. Small benchmark sample size (`n=3`) on single-host loopback subprocesses.
4. Automated headless browser screenshots blocked by missing `DevToolsActivePort`.

## 17. Future Scope
Activate Cloud Billing and execute Phase 10B Cloud Run deployment; complete interactive manual recovery trials; migrate SQLite to Cloud SQL PostgreSQL.

## 18. Conclusion
Sentinel AI demonstrates a complete, tested (`44` backend tests, `5` frontend tests), container-verified autonomous operations platform that prioritizes scientific honesty, safety guardrails, and independent verification over unverified AI claims.
