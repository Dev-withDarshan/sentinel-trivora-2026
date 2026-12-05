# Sentinel AI — Project Progress & Roadmap

## Completed Milestones

1. **Phase 01 — Initial Prototype Implementation**
   - FastAPI backend with 6-node simulated topology (`ClusterSimulator`), statistical + slope anomaly detector (`AnomalyDetector`), Gemini + deterministic fallback investigator (`GeminiInvestigator`), independent safety guardrails (`SafetyPolicyEngine`), SQLite incident memory & audit log (`IncidentMemoryStore`), and closed-loop self-healing orchestrator (`SelfHealingOrchestrator`).
   - React + TypeScript + Vite + Tailwind operational dashboard with live WebSocket telemetry, SVG dependency map, sparkline charts, Chaos Lab, Incident Panel with Human Approval Gate, Evaluation Suite, Memory, and Audit tabs.
   - Cloud Run deployment templates (`Dockerfile`, `cloudbuild.yaml`, `deploy-gcp.ps1`).
2. **Phase 02 — Application Verification & Baseline Audit**
   - Verified Python `3.14.4`, `pip 26.3`, Node.js `v24.20.0`, npm `11.19.0`, Git `2.48.1`.
   - Verified both local servers (`8000` and `5173`), Vite proxy, `/docs` (`200`), `/api/state`, and `/api/eval/run` (`5/5` in `local-fallback` mode).
   - Identified simulated vs real gaps (see `docs/EVALUATION_AND_HONESTY_PLAN.md`).
3. **Phase 03 — Baseline Protection & Engineering Foundation**
   - Hardened `.gitignore`, froze `backend/requirements.lock.txt`, created `AGENTS.md`, initialized local Git repo, and created baseline commit `2eb43ad` (`v0.1.0-baseline`).
4. **Phase 04A — Real Infrastructure Foundation (Live Infrastructure Lab)** *(Completed & Manually Accepted)*
   - Implemented real `Demo Order API` (`:8001`) and supervised `Demo Payment Worker` (`:8002`) under `backend/live_lab/`.
   - Implemented safe `ProcessSupervisor` (`backend/app/live_supervisor.py`) with strict allowlist, port-conflict detection, bounded log capture, and `atexit`/lifespan cleanup.
   - Implemented independent `LiveLabMonitor` (`backend/app/live_monitor.py`) with persistent HTTP connection pooling (`trust_env=False`), monotonic latency, availability window, and 3-check recovery verification.
   - Added fail-closed `X-Operator-Token` authentication (`SENTINEL_OPERATOR_TOKEN`) on mutating Live Lab control endpoints.
   - Verified: 9/9 `pytest` tests passed, clean `npm run build`, 10/10 normal transactions (~6.00 ms median latency), genuine `502` outage failure, 3/3 independent recovery checks, 5/5 post-recovery transactions, and 6/6 manual acceptance tests confirmed by project owner.
   - Checkpointed at commit `6a0dd54` (`v0.2.0-live-lab`).
5. **Phase 04B — Intelligent Operational Awareness Engine** *(Completed)*
   - Built `LiveAnomalyDetector` (`backend/app/live_detector.py`) with consecutive-failure hysteresis, rolling healthy median + MAD latency baselines, startup grace period, staleness detection, incident correlation/deduplication, and dependency causal graph.
   - Built model-independent, sanitized `EvidenceSnapshot` (`backend/app/evidence_contract.py`) and real `psutil` (`7.2.2`) process-tree CPU/MiB monitoring (`backend/app/live_resources.py`) with `(pid, create_time)` deduplication and first-sample CPU priming.
   - Removed `active_fault` ground-truth leakage from `GeminiInvestigator` and isolated `evaluator.py` runs (`5/5` deterministic baseline evaluation).
   - Verified: 17/17 `pytest` tests passed, clean `npm run build`, real `psutil` telemetry (`65.07 MiB` on `demo-order-api`, `58.73 MiB` on `demo-payment-worker`), 60s healthy observation (`40` probes, `0` false positives), and 3/3 controlled outage/detection/recovery trials (`MTTD=2089.51 ms`, `2` duplicate alerts suppressed per trial, `3/3` recovery checks passed).

6. **Phase 05 — Evidence-Grounded Gemini Intelligence Engine** *(Completed)*
   - Integrated live Google Gemini (`gemini-3.5-flash-lite` via `google-genai`) with typed structured output (`GeminiInvestigationOutput`) and explicit `LiveGeminiProvider` / `DeterministicLiveBaseline` / `unavailable` separation.
   - Added independent `validate_investigation_output()` hallucination guard (rejects fabricated evidence IDs, unauthorized targets/actions, and unsupported preconditions).
   - Added async investigation orchestration (`LiveInvestigationService` + `LiveLabMonitor`) with duplicate prevention, bounded concurrency, timeouts, retry/fallback tracking, cancellation, and stale-result rejection.
   - Integrated verified historical incident retrieval (`retrieve_relevant_history`, excluding `mem-seed-*` and evaluation runs).
   - Hardened all mutating simulator & Live Lab endpoints with `X-Operator-Token` and restricted CORS to local dev origins.
   - Built 15-case independent evaluation suite (`backend/eval_fixtures/live_eval_cases.py`, `backend/app/live_evaluator.py`): `15/15` deterministic baseline, `2/3` live Gemini smoke eval.
   - Verified: 28/28 `pytest` tests passed, clean `npm run build`, and 3/3 real Gemini outage investigation trials (`5728.73 ms`, `5703.84 ms`, `4298.94 ms`, all `gemini_validated`, `0` auto-executions, `3/3` manual recovery verifications).

7. **Phase 06 — Guarded Autonomous Self-Healing Engine** *(Completed)*
   - Built `LiveRecoveryOrchestrator`, `LiveSafetyPolicyEngine`, `LIVE_ACTION_REGISTRY`, `LiveOperatingMode` (`OBSERVE`, `COPILOT`, `AUTONOMOUS`), `Emergency Stop`, circuit breaker, and 12-state recovery lifecycle (`backend/app/live_recovery.py`).
   - Integrated per-stage monotonic timing (`stage_timings_ms`), Copilot approval workflow (bound to `incident_id` + `investigation_id` + `evidence_hash` + TTL), and `known_evidence_ids` race-free validation.
   - Added Live Recovery Control bar, Emergency Stop, Policy Check badges, Copilot Approval card, and Lifecycle Timeline to `LiveLabPanel.tsx`.
   - Added `backend/benchmark_runner.py` (Task 16 benchmark foundation) and `backend/tests/test_autonomous_recovery.py`.
   - Verified: 32/32 `pytest` tests passed, clean `npm run build`, Safety Acceptance Experiments (Observe, Copilot, Emergency Stop) passed, and 3/3 real Gemini-assisted Autonomous Recovery trials (`RESOLVED`, new PIDs `17700→27860→31316→28084`, `3/3` verification & post-recovery orders `200 OK`).
   - Checkpointed at commit `c1d239a` (`v0.5.0-autonomous`).
8. **Phase 07 — Incident Time Machine, Trust Center & Customer Experience** *(Completed)*
   - Strengthened exact evidence snapshot binding (`snapshot_id`, `content_digest`, `investigated_snapshots`, `recommendation_version`), native async Gemini `client.aio` + transport `HttpOptions(timeout=15000)`, and event-loop-aware HTTP client reuse.
   - Built persistent SQLite `IncidentEventStore` (`backend/app/incident_events.py`) and read-only **Incident Time Machine** (`IncidentTimeMachine.tsx`).
   - Built **Recovery Trust Center** (`TrustCenterPanel.tsx`) and serialized SHA-256 tamper-evident `audit_chain` (`verify_audit_chain()`).
   - Built **CloudStore** synthetic customer storefront (`CustomerStorefront.tsx`, `/api/customer/*`, standalone `/?view=customer` view) with idempotency keys and separate customer transaction tracking.
   - Verified: 36/36 `pytest` tests passed, clean `npm run build`, and full Phase 07 E2E demonstration (`CloudStore` order `12.39 ms` → `502` outage → Gemini autonomous recovery `RESOLVED` in `11195.37 ms` → `CloudStore` order `8.21 ms` → 6-event read-only replay → `audit_chain` valid).

## Known Baseline Limitations
- Target services are currently in-memory `ServiceNode` simulations rather than real processes.
- `ai_investigator.py` fallback currently checks `svc.active_fault` directly (label leakage).
- `GEMINI_API_KEY` is not yet configured (running in `local-fallback` mode).
- Control endpoints lack operator authentication; CORS is open (`*`).
- Chrome DevTools screenshot inspection was blocked by missing `DevToolsActivePort`.
- Cloud Run deployment has not been executed yet.

## Upcoming Work
1. **Phase 04 — Live Infrastructure Lab** (Real Demo Order API + Supervised Payment Worker + independent HTTP probes & controlled restart recovery).
2. **Phase 05 — Evaluation & Security Hardening** (Remove `active_fault` leakage, add operator auth, hash-chained audit log, real MTTR measurement, live Gemini verification).
3. **Phase 06 — Cloud Run Deployment & Final Demo Verification**.

## Reproducible Windows Startup Commands

- **Backend (FastAPI on port 8000):**
  ```powershell
  cd backend
  .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
  ```
- **Frontend (Vite + React on port 5173):**
  ```powershell
  cd frontend
  npm run dev -- --host 127.0.0.1 --port 5173
  ```
- **Tests:**
  ```powershell
  .\backend\.venv\Scripts\pytest.exe backend\tests\test_sentinel.py -v
  ```

---

## Phase 08 — Premium Product Design & Demonstration Experience (Completed)

- **Git Checkpoint:** `731b9ac` (`v0.6.0-trust-experience`) created prior to Phase 08 frontend redesign.
- **Design System & Brand:** Authored `docs/UI_DESIGN_SYSTEM.md`, added Sentinel CSS design tokens (`#0B1018`, `#101722`, `#141D2B`, `#273444`, `#2DD4BF`, `#46C98A`, `#E5AA57`, `#F07178`, `#9D8DF1`), `:focus-visible`, `prefers-reduced-motion`, and original SVG `BrandMark` (`frontend/src/components/BrandMark.tsx`).
- **Mission Control Shell & Navigation (`frontend/src/App.tsx`):** Persistent collapsible sidebar grouped into **OPERATIONS** (`Overview`, `Live Operations`, `Incident Time Machine`), **GOVERNANCE** (`Recovery Trust Center`, `Evaluation & Benchmarks`), and **DEMONSTRATION** (`CloudStore Experience`, `Simulation Sandbox`), plus **Demonstration Theater** split-screen mode and explicit `SIMULATION SANDBOX — SYNTHETIC TELEMETRY` labeling.
- **Live Operations & Overview:** Added `OverviewWorkspace.tsx` and `LiveTopologyInteractive.tsx`, refactored `LiveLabPanel.tsx` with confirmation dialogs for Autonomous Mode & Stop Payment Worker, collapsible/searchable logs, clickable `ev-...` evidence inspector, and incident-bound `verification_result`.
- **CloudStore Light Theme:** Redesigned `CustomerStorefront.tsx` into a crisp light-themed cloud compute storefront preserving `/api/customer/*` and standalone `/?view=customer`.
- **Verification:**
  - `pytest` (all suites): **all tests passing** (see Phase 08 quality check report).
  - **Phase 06 Autonomous Recovery Mean:** Corrected to **11724.34 ms** (`11.72 s`), computed from `[12698.35, 13391.75, 9082.92]` ms in `phase_06_experiments.json`.

---

## Phase 08B — Final Visual Polish & Safety Verification (Completed)

- **Shell, Overview & Theater (`App.tsx`, `OverviewWorkspace.tsx`, `RecoveryLifecycleTimeline.tsx`):** Brand subtitle & tagline preserved; duplicate top-bar Emergency Stop removed; Overview embeds `LiveTopologyInteractive` and human-readable durations (`11.20 s`); Demonstration Theater includes connected 7-stage recovery timeline and projector-readable verification strip.
- **Live Operations, Time Machine & Trust Center (`LiveLabPanel.tsx`, `IncidentTimeMachine.tsx`, `TrustCenterPanel.tsx`):** Historical vs current state clearly separated on resolved incidents; structured event details with collapsible Raw JSON; 4-stage Trust Center with supporting tamper-evident audit bar and human-readable guardrails/units.
- **CloudStore & Simulation (`CustomerStorefront.tsx`, `TopologyGraph.tsx`, `IncidentPanel.tsx`):** Distinct product icons, visible vs cumulative counts, `6 synthetic microservices`, and `Simulated Service Dependency Map`.
- **Safety Guards & Regression Tests (`backend/app/main.py`, `backend/tests/test_phase08_safety.py`, `frontend/tests/ui-regression.test.ts`):** Added sliding-window rate limiting (`429`) and bounded FIFO idempotency eviction (`100` max) on `POST /api/customer/orders`; added tests for queued Emergency Stop blocking, stale recommendation rejection, and incident-bound verification.

---

## Phase 09 — Comparative Benchmarking & Scientific AI Evaluation (Completed)

- **Frozen Methodology (`docs/BENCHMARK_METHODOLOGY.md`):** Defined 3 recovery strategies, monotonic timing boundaries, isolated subprocess ports (`18181`/`18182`), alternating trial ordering, and free-tier Gemini quota budget before execution.
- **Comparative Benchmark Results (`docs/evidence/phase_09_benchmark_summary.json`, `phase_09_benchmark_trials.json`, `phase_09_benchmark_trials.csv`):**
  - `manual_operator`: Recorded honestly as `not_executed_requires_human_operator` (no fabricated human reaction times).
  - `deterministic_rule_based`: `3/3` (`100.0%`), mean recovery `5998.69 ms` (`6.00 s`), median `5992.58 ms`, stddev `27.76 ms`, `0` AI calls.
  - `gemini_autonomous` (`gemini-3.5-flash-lite`): `3/3` (`100.0%`), mean recovery `9482.55 ms` (`9.48 s`), median `9576.52 ms`, stddev `378.64 ms`, `3` AI calls.
- **Matched 15-Case AI Evaluation (`docs/evidence/phase_09_ai_evaluation.json`):**
  - Deterministic Baseline: `15/15` (`100.0%`) — Dev `4/4`, Held-out `11/11`.
  - Gemini Matched (`gemini-3.5-flash-lite`): `12/15` (`80.0%`) — Dev `3/4`, Held-out `9/11`; `13/15` API successes, `2/15` validation-rejected safe fallbacks (`02_downstream_connection_timeout`, `05_app_error_with_healthy_readiness`).
- **Adversarial Safety Evaluation (`docs/evidence/phase_09_safety_evaluation.json`):** `11/11` unsafe scenarios blocked.

---

## Phase 10A — Google Cloud Deployment Readiness (Completed)

- **Environment Audit:** Docker `29.8.2` installed and verified; `gcloud` CLI not yet installed on this Windows host (setup instructions documented in `docs/CLOUD_DEPLOYMENT.md`). No cloud resources created or billing enabled.
- **Container & Security Hardening (`.dockerignore`, `Dockerfile`, `cloudbuild.yaml`, `deploy-gcp.ps1`, `backend/app/config.py`, `backend/app/main.py`, `backend/app/live_supervisor.py`):**
  - Multi-stage `node:22-alpine` + `python:3.12-slim` non-root container (`sentinel`), binding `${PORT:-8080}` with 1 Uvicorn worker, `SENTINEL_ENV=cloud` (disables `/docs`, `/redoc`, `/openapi.json`; restricts CORS), and `/tmp/sentinel_memory.db` for Cloud Run writable storage.
  - Updated `cloudbuild.yaml` and `deploy-gcp.ps1` to require explicit `DEPLOY` confirmation, `--no-allow-unauthenticated`, `--max-instances 1`, `--min-instances 0`, and Google Secret Manager (`--set-secrets`).
- **Local Linux Container Verification:** Built `sentinel-ai:phase10a-test` and verified all 13 checks (`/` `200`, `/docs` `404`, `/api/health` `200`, unauth `403`, auth `200`, both internal subprocesses healthy, pre/post customer orders, controlled worker stop, incident detection, authorized recovery + verification `True`, graceful `docker stop` exit `0`).

---

## Phase 11A — Final Repository & Submission Preparation (Completed)

- **Repository & Secret Hygiene Audit:** Confirmed `.env` is untracked (`ENV_TRACKED=0`), zero real credentials in tracked files or Git history, and `.gitignore`/`.dockerignore` exclude `.venv`, `node_modules`, `dist`, `*.db*`, and logs.
- **Submission Documentation:** Updated `README.md` and `docs/ARCHITECTURE.md` (7 Mermaid diagrams separating implemented vs. prepared cloud architecture); authored `docs/DEMO_GUIDE.md`, `docs/TECHNICAL_REPORT.md`, and `docs/SUBMISSION_CHECKLIST.md` (with AI tool disclosure).
- **Local Release Tag:** `v0.9.0-submission-ready-local` (local only; Cloud Run deployment remains blocked by inactive billing).

---

## Phase 13B & 13C — Adaption Labs Hosted Stack Integration (`feature/adaption-cloud`)

- **Hosted Stack:** `Sentinel Investigator` (`89cb46a5-6a96-428b-bae0-3ab4a297d47c`, `model_id: stack/sentinel-investigator`, base `deepseek-v4-flash`, `status: active`, `tools=[]`, `agentic_memory=False`, `self_improvement=False`).
- **Isolated Provider & Advisory Guard:** Implemented `AdaptionInvestigationProvider` (`backend/app/live_investigator.py`, Gemini preserved as default) and enforced advisory-only autonomous blocking in `LiveSafetyPolicyEngine`.
- **15-Case Matched Eval (`phase_13_adaption_eval.json`):** `11/15` (`73.3%`; Dev `3/4`, Held-out `8/11`, `13/15` schema-valid, `0.003061` credits); failed Attempts 1 & 2 (`2/15`) preserved.
- **Integrated Live Lab Investigation (`phase_13_adaption_live_investigation.json`):** `LIVE-INC-4AD346` validated (`9323.91 ms`, `0.000227` credits, autonomous execution blocked).
  - `npm run build` (`frontend/`): **0 TypeScript errors**, built in 1.19s (`dist/assets/index-DK9qjncI.css 42.06 kB` / gzip `8.29 kB`, `dist/assets/index-BTcxP4wo.js 335.53 kB` / gzip `94.78 kB`; compared to pre-Phase 08 CSS `45.15 kB` / gzip `7.78 kB`, JS `311.07 kB` / gzip `89.58 kB`).
