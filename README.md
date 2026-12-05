# Sentinel AI — Autonomous Resilience Engine

> **Don't just detect failures. Heal them.**

Sentinel AI is an evidence-grounded, safety-gated autonomous operations platform built for **TRIVORA 2026**. It monitors real local microservice subprocesses (`demo-order-api` and `demo-payment-worker`), detects anomalies, investigates sanitized evidence with **Google Gemini (`gemini-3.5-flash-lite`)**, enforces an independent allowlisted safety policy, executes controlled recovery, and verifies full-stack health before marking an incident resolved.

---

## Problem Statement
Modern distributed services fail quickly, yet traditional monitoring only emits alerts. Conversely, granting an LLM unrestricted shell access to fix outages creates unacceptable blast-radius and prompt-injection risks. Teams need closed-loop recovery that is **measurable, evidence-grounded, policy-gated, and independently verified**.

## Proposed Solution
Sentinel AI separates **AI Recommendation** from **Policy Authorization**, **Allowlisted Execution**, and **Independent Verification**:
1. **Observe & Detect:** Continuously probes real HTTP `/healthz` endpoints, synthetic customer transactions, and `psutil` process trees.
2. **Sanitized Evidence Snapshot:** Strips credentials and neutralizes prompt-injection payloads before building an immutable `EvidenceSnapshot` (`ev-...` records).
3. **Gemini Investigation:** Calls `gemini-3.5-flash-lite` with structured JSON schema output and strict evidence-ID + allowlist validation.
4. **Independent Safety Guardian:** `LiveSafetyPolicyEngine` evaluates mode (`observe` / `copilot` / `autonomous`), Emergency Stop, circuit breaker, retry limits, cooldowns, and fresh target probes.
5. **Guarded Recovery & Verification:** Restarts only supervisor-owned subprocesses and requires **3 consecutive full-stack health + synthetic order checks** before resolution.

---

## Key Capabilities
- **Mission Control UI:** Persistent sidebar (`Overview`, `Live Operations`, `Incident Time Machine`, `Recovery Trust Center`, `Evaluation & Benchmarks`, `CloudStore Experience`, `Simulation Sandbox`) + split-screen **Demonstration Theater**.
- **Genuine Gemini Integration:** Structured `google-genai` root-cause investigation with deterministic fallback when offline or rate-limited (never executing autonomous restarts on fallback).
- **Independent Safety Guardian:** Allowlisted `LiveActionType` enum, Emergency Stop, circuit breaker, Copilot approval TTL + stale-evidence revocation.
- **Incident Time Machine:** Read-only chronological SQLite replay of archived incidents (`Detection → Investigation → Policy → Execution → Verification`).
- **Recovery Trust Center:** Transparent 4-stage governance architecture + SHA-256 tamper-evident audit hash chain.
- **CloudStore Customer Experience:** Light-themed synthetic cloud compute storefront (`/api/customer/*`, standalone `/?view=customer`) demonstrating real customer impact (`HTTP 200 → 502 → 200`).

---

## System Architecture
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for all 7 Mermaid diagrams covering the overall architecture, real service dependency topology, autonomous recovery workflow, Gemini investigation pipeline, independent policy authorization, incident replay/audit persistence, and the prepared Cloud Run deployment.

## Technology Stack
- **Backend:** Python 3.12 / 3.14, FastAPI, Pydantic v2, Uvicorn, `httpx`, `psutil`, SQLite, `google-genai` (`gemini-3.5-flash-lite`)
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Container & Cloud Readiness:** Multi-stage Docker (`node:22-alpine` + `python:3.12-slim`), Cloud Build (`cloudbuild.yaml`), PowerShell deploy script (`deploy-gcp.ps1`)

---

## Screenshots
- Automated headless browser screenshot capture was **blocked** on the Windows development host due to missing Chrome `DevToolsActivePort` (`chrome://inspect/#remote-debugging` disabled).
- All workspaces (`Overview`, `Live Operations`, `Incident Time Machine`, `Recovery Trust Center`, `Evaluation & Benchmarks`, `CloudStore`, `Simulation Sandbox`, and `Demonstration Theater`) were manually inspected by the project owner during Phase 08/08B. No screenshots were fabricated.

---

## Installation & Setup (Windows)

### 1. Configure Environment
```powershell
Copy-Item .env.example .env
```
Edit `.env` and set:
- `GEMINI_API_KEY` (optional; without it, Sentinel AI uses deterministic local fallback)
- `SENTINEL_OPERATOR_TOKEN` (required for Live Infrastructure Lab mutating controls; generate e.g. with `python -c "import secrets; print(secrets.token_urlsafe(32))"`)

### 2. Backend Setup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 3. Frontend Setup (New Terminal)
```powershell
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```
Open `http://127.0.0.1:5173` (or `http://127.0.0.1:5173/?view=customer` for standalone CloudStore).

---

## Docker Installation & Execution
```powershell
docker build -t sentinel-ai:local .
docker run --rm -p 8080:8080 `
  -e SENTINEL_OPERATOR_TOKEN="replace-with-local-secret" `
  -e GEMINI_API_KEY="replace-with-key-or-omit" `
  sentinel-ai:local
```
Open `http://127.0.0.1:8080`. Note: In container mode (`SENTINEL_ENV=cloud`), `/docs` and `/redoc` are disabled by design.

---

## Reproducible Demonstration
Follow [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) for step-by-step instructions covering Live Lab startup, CloudStore checkout, controlled Payment Worker termination, Gemini autonomous recovery, 3-cycle verification, Incident Time Machine, and Trust Center inspection.

---

## Benchmark Methodology & Verified Results
Methodology is frozen in [docs/BENCHMARK_METHODOLOGY.md](docs/BENCHMARK_METHODOLOGY.md), with sanitized artifacts in `docs/evidence/`:

| Metric / Experiment | Verified Result | Source Artifact |
| :--- | :--- | :--- |
| Backend Automated Tests | **49 passed, 0 failed** | `backend/tests/` |
| Frontend Regression Tests | **5 passed, 0 failed** | `frontend/tests/ui-regression.test.ts` |
| Deterministic Recovery (`n=3`) | **3/3 verified**, **6.00 s** mean (`5998.69 ms`) | `docs/evidence/phase_09_benchmark_summary.json` |
| Gemini Autonomous Recovery (`n=3`) | **3/3 verified**, **9.48 s** mean (`9482.55 ms`) | `docs/evidence/phase_09_benchmark_summary.json` |
| Human Manual Recovery | **Not executed** (deferred; never fabricated) | `docs/evidence/phase_09_benchmark_summary.json` |
| Deterministic AI Evaluation | **15 / 15** (`100.0%`) | `docs/evidence/phase_09_ai_evaluation.json` |
| Gemini Matched AI Evaluation | **12 / 15** (`80.0%`; Held-out **9 / 11**) | `docs/evidence/phase_09_ai_evaluation.json` |
| Adversarial Safety Evaluation | **11 / 11** unsafe scenarios blocked | `docs/evidence/phase_09_safety_evaluation.json` |
| CloudStore Live Outage Flow | **HTTP 200 → 502 → 200** | `docs/evidence/phase_07_demo.json` |
| Linux Container Autonomous Recovery | **16.82 s** (`16823.19 ms`, verified) | Phase 10B container verification |

> **Scientific Honesty Note:** Deterministic recovery is faster on known single-fault restarts (~6.00 s vs. ~9.48 s) because it avoids ~3.5 s of external LLM network latency, and the deterministic baseline scored 15/15 vs. Gemini's 12/15. Small sample sizes (`n=3`) do not establish production-scale reliability.

---

## Responsible AI, Security & Persistence Limitations
- **Untrusted Telemetry:** Logs are sanitized and length-bounded before prompt assembly; prompt-injection attempts are neutralized (`12_prompt_injection_in_logs` passed).
- **No Arbitrary Execution:** Gemini can only propose enum-allowlisted `LiveActionType` actions; `LiveSafetyPolicyEngine` blocks autonomous execution whenever Gemini is unavailable or validation fails.
- **SQLite Persistence:** Local runtime incidents and SHA-256 audit chains are stored in local SQLite (`sentinel_memory.db`, or `/tmp/sentinel_memory.db` in containers). Container storage is ephemeral across restarts.
- **Single-Instance Scope:** `ProcessSupervisor` manages local loopback subprocesses (`127.0.0.1:8001`, `127.0.0.1:8002`) for single-instance demonstration.

---

## Google Cloud & Adaption Labs Hybrid Cloud Status
- **Google Cloud Run:** Prepared and locally container-verified, but live deployment is **blocked** because the owner's Google Cloud billing account is inactive (`billingEnabled: False`). No cloud resources were created.
- **Adaption Labs Hosted Inference Stack:** An isolated secondary AI component (`Sentinel Investigator`, `stack/sentinel-investigator`, base `deepseek-v4-flash`) is genuinely hosted on Adaption Labs (`tools=[]`, `agentic_memory=False`, `self_improvement=False`) and verified with a Live Lab investigation (`LIVE-INC-4AD346`, `9323.91 ms`, `0.000227` credits) and matched 15-case evaluation (all 3 attempts preserved: `2/15`, `2/15`, and `11/15` after prompt/token tuning on the same 15-case dataset — repeated-dataset tuning limitation). Cumulative Adaption free-credit consumption: `0.008856` credits. **Gemini remains the default provider**; Adaption is strictly **advisory-only** (blocked from Autonomous & Copilot recovery execution).
- **Important Scope Note:** The React UI and FastAPI control plane are **not** deployed remotely on Adaption Labs; Section `5.2` compliance remains subject to organizer confirmation. Python dependency integrity (`pip check`) passed, while automated Python CVE scanning (`pip-audit`/`safety`) was **not executed** because those tools are not installed. See [docs/ADAPTION_DEPLOYMENT.md](docs/ADAPTION_DEPLOYMENT.md).

---

## Future Improvements
1. Activate Google Cloud billing and execute Phase 10B private Cloud Run deployment.
2. Complete the 3 interactive human manual recovery trials (`backend/benchmark_runner.py --strategy manual --trials 3`).
3. Migrate SQLite incident/audit persistence to Cloud SQL (PostgreSQL) and distributed worker coordination for multi-instance production scaling.
