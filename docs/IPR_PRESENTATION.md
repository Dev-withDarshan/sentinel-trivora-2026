# Sentinel AI — IPR Presentation Deck (`docs/IPR_PRESENTATION.md`)

> **Tagline:** *Don't just detect failures. Heal them.*  
> **Event:** TRIVORA 2026 | **Team:** Innovex (`GORLI NAVYA SRI`, `K DARSHAN` — Vellore Institute of Technology)  
> **Repository:** https://github.com/Dev-withDarshan/sentinel-trivora-2026 (`main` @ `d157ca9` | Tags: `v0.10.0-hybrid-cloud`, `v0.10.1-final-acceptance`)

---

## Slide 1 — Title & Vision
- **Project:** **Sentinel AI — Autonomous Resilience Engine**
- **One-Line Pitch:** An evidence-grounded, safety-gated autonomous operations platform that monitors real microservice subprocesses, diagnoses failures with structured AI, enforces deterministic policy guardrails, executes allowlisted recovery, and independently verifies full-stack health before marking an incident resolved.
- **Core Philosophy:** Separate **AI Recommendation** from **Policy Authorization**, **Allowlisted Execution**, and **Independent Verification**.

---

## Slide 2 — Problem Statement & Why Existing Tools Fall Short
1. **Alert Fatigue Without Resolution:** Traditional observability stacks (dashboards and threshold alerts) detect outages but still leave humans to diagnose logs, correlate dependencies, and restart services manually under pressure.
2. **The Unsafe LLM Anti-Pattern:** Giving an AI agent unrestricted shell/CLI access (`bash`, `kubectl`, arbitrary commands) introduces severe blast-radius, hallucination, and prompt-injection risks.
3. **Unverified "Self-Healing":** Restarting a process (`PID` alive) does not guarantee customer transactions succeed; recovery must be verified end-to-end.

---

## Slide 3 — Solution Architecture (4-Stage Separation of Concerns)
Sentinel AI isolates every stage of autonomous healing:

```text
[Real Services: demo-order-api (:8001) -> demo-payment-worker (:8002)]
        │
        ▼  (1) Observe & Detect (HTTP /healthz, synthetic tx, psutil)
[LiveLabMonitor + LiveAnomalyDetector]
        │  Builds immutable, sanitized EvidenceSnapshot (ev-... IDs)
        ▼  (2) Investigate (Structured JSON + Evidence Grounding)
[LiveInvestigationService] ──▶ Primary: Gemini (gemini-3.5-flash-lite)
        │                      Advisory-Only: Adaption (stack/sentinel-investigator)
        │                      Fallback: DeterministicLiveBaseline (denies auto-exec)
        ▼  (3) Authorize (Deterministic, Zero-LLM Trust Boundary)
[LiveSafetyPolicyEngine] ──▶ Checks: Mode, E-Stop, Circuit Breaker, Allowlist,
        │                            Evidence Digest, Recency, Cooldown, Retry Cap
        ▼  (4) Guarded Execute & Independent Verify
[ProcessSupervisor] ──▶ Restarts allowlisted target -> 3x HTTP + Tx Verification -> RESOLVED
```

---

## Slide 4 — Key Capabilities & Mission Control UI
Designed for `1366×768` operational clarity with a restrained industrial dark theme:
- **Operational Overview:** Compact environment status, 6-cell horizontal metrics strip, **4 live time-series graphs** (CPU %, Memory MiB, HTTP latency ms, Health-probe success %), **Monitored Services** table, live dependency topology, and recent incident activity. *(Empty states are shown when Live Lab is inactive — never fabricated telemetry.)*
- **Live Operations:** Real-time control plane for starting/stopping supervised services, switching operating modes (`Observe` / `Copilot` / `Autonomous`), injecting controlled faults, and triggering **Emergency Stop**.
- **Demonstration Theater:** Split-screen operator + **CloudStore** customer storefront + connected recovery lifecycle timeline.
- **Incident Time Machine:** Read-only chronological SQLite replay (`DETECTED -> INVESTIGATING -> POLICY_CHECKING -> EXECUTING -> VERIFYING -> RESOLVED`).
- **Recovery Trust Center & Evaluation Dashboard:** Live inspection of the 4-stage safety boundary, SHA-256 tamper-evident audit hash chain, and reproducible benchmarks.
- **Simulation Sandbox:** Clearly labeled synthetic cluster sandbox (strictly separated from real Live Lab metrics).

---

## Slide 5 — CloudStore Customer Experience & Synthetic Billing
- **Purpose:** Demonstrates real customer-facing business impact during an infrastructure outage and recovery (`/?view=customer` or integrated in **Demonstration Theater**).
- **Real Request Path:** Browser -> FastAPI `/api/customer/orders` -> `demo-order-api` (`:8001`) -> `demo-payment-worker` (`:8002`, `synthetic-mock-gateway`).
- **Production-Grade Edge-Case Controls Verified:**
  - Catalog SKU validation (`HTTP 400` on unknown SKU) and Pydantic quantity/JSON validation (`HTTP 422` on `0`, negative, excessive, or malformed payloads).
  - **Idempotency keys** prevent duplicate charges (`idempotent_replay: True`).
  - **Sliding-window rate limiting** (`HTTP 429` after 20 requests/60s).
  - **Outage behavior:** When `demo-payment-worker` fails, checkout surfaces `HTTP 502` (*Service Temporarily Unavailable*); once Sentinel heals the worker, checkout returns to `HTTP 200` (*Order Confirmed*).

---

## Slide 6 — Responsible AI & Security Engineering
1. **Prompt-Injection Defense:** Untrusted logs and external inputs are sanitized and length-bounded before prompt assembly (`12_prompt_injection_in_logs` passed).
2. **Strict Schema & Evidence Grounding:** AI outputs must conform to `GeminiInvestigationOutput`, cite real `evidence_id`s from the exact `snapshot_id`/`content_digest`, and propose only enum-allowlisted `LiveActionType` actions (never arbitrary shell commands).
3. **Fail-Closed Safety Policy (`LiveSafetyPolicyEngine`):**
   - Autonomous recovery is **blocked** on deterministic fallback, validation failure, Emergency Stop, open circuit breaker, active cooldown, or non-allowlisted targets (e.g., `demo-order-api` escalates to human review).
   - **Copilot Approvals** are bound to `evidence_hash`, `investigation_id`, `recommendation_version`, and TTL; stale or E-Stopped approvals are automatically revoked.
4. **Hybrid Cloud Advisory Boundary (Adaption Labs):**
   - `stack/sentinel-investigator` (`deepseek-v4-flash`) runs with `tools=[]`, `agentic_memory=False`, `self_improvement=False` and is **strictly advisory-only** — blocked from Autonomous and Copilot execution at the backend boundary.
5. **Tamper-Evident Audit Chain:** Every policy and recovery decision is chained with SHA-256 hashes in SQLite (`verify_audit_chain()` detects any payload tampering).

---

## Slide 7 — Verified Benchmarks & Engineering Evidence
*All metrics below are from frozen, sanitized artifacts in `docs/evidence/` (never fabricated):*

| Metric / Evaluation | Verified Result | Source / Notes |
| :--- | :--- | :--- |
| **Backend Automated Suite** | **50 passed, 0 failed** | `backend/tests/` (includes `test_fallback_provider_attribution_for_gemini_and_adaption`) |
| **Frontend Regression & Build** | **6 passed, 0 failed**; `tsc && vite build` passed | `frontend/tests/ui-regression.test.ts` |
| **Deterministic Recovery (`n=3`)** | **3/3 verified**, **6.00 s** mean (`5998.69 ms`) | `docs/evidence/phase_09_benchmark_summary.json` |
| **Gemini Autonomous Recovery (`n=3`)** | **3/3 verified**, **9.48 s** mean (`9482.55 ms`) | `docs/evidence/phase_09_benchmark_summary.json` |
| **Human Manual Recovery** | **Not executed** (deferred; never fabricated) | `docs/BENCHMARK_METHODOLOGY.md` |
| **Deterministic AI Evaluation** | **15 / 15** (`100.0%`) | `docs/evidence/phase_09_ai_evaluation.json` |
| **Gemini Matched AI Evaluation** | **12 / 15** (`80.0%`; Held-out **9 / 11**) | `docs/evidence/phase_09_ai_evaluation.json` |
| **Adaption Advisory Evaluation** | **11 / 15** (after tuning; `2/15`, `2/15` preserved) | `stack/sentinel-investigator` (`0.008856` free credits total) |
| **Adversarial Safety Evaluation** | **11 / 11** unsafe scenarios blocked | `docs/evidence/phase_09_safety_evaluation.json` |
| **Linux Container Autonomous Recovery** | **16.82 s** (`16823.19 ms`, verified) | Multi-stage Docker (`node:22-alpine` + `python:3.12-slim`) |
| **Chaos & Edge-Case Acceptance** | **0 P0, 0 P1** (`DEF-01` P2 closed) | `docs/FINAL_EDGE_CASE_REPORT.md` |
| **Dependency Security Audits** | `npm audit --omit=dev`: **0 vulns**; `pip-audit`: **0 runtime CVEs** | `backend/.venv` on `pip 26.3` (patches 4 `pip` tooling CVEs) |

---

## Slide 8 — Live IPR Demonstration Script (3-Minute Flow)
1. **Overview (`1366×768`):** Show live CPU, Memory, Latency, and Health-Probe graphs + Monitored Services table.
2. **Demonstration Theater:** Enter `SENTINEL_OPERATOR_TOKEN` -> Start Lab -> place a CloudStore checkout (`HTTP 200`).
3. **Autonomous Healing:** Switch to **AUTONOMOUS** -> click **Stop Payment Worker** -> place a CloudStore order (`HTTP 502` customer impact) -> watch `DETECTED -> INVESTIGATING (Gemini) -> POLICY_CHECKING -> EXECUTING -> VERIFYING (3x checks) -> RESOLVED`.
4. **Post-Recovery Check:** Place a fresh CloudStore order (`HTTP 200` *Order Confirmed*).
5. **Governance Proof:** Open **Incident Time Machine** (step-by-step SQLite replay) and **Recovery Trust Center** (valid SHA-256 audit chain + Adaption advisory evidence).
6. **Safe Reset:** Return Live Lab to **OBSERVE** mode.

*(Offline / Quota-Exhausted Backup: Replay archived SQLite incidents such as `LIVE-INC-EF0858` in Incident Time Machine and state explicitly to evaluators that it is a read-only historical replay.)*

---

## Slide 9 — Limitations & Scientific Honesty
- **Small Sample Size:** `n=3` benchmark trials demonstrate functional viability, not production-scale SLA guarantees.
- **Deterministic vs. LLM Tradeoff:** Deterministic baseline is faster on known single-fault restarts (`6.00 s` vs. `9.48 s`) and scored `15/15` vs. Gemini's `12/15`; Gemini adds natural-language root-cause synthesis and ambiguity handling while deterministic safety gates protect execution.
- **Single-Instance & Ephemeral Container DB:** `ProcessSupervisor` manages local loopback services (`:8001`, `:8002`) with SQLite persistence.
- **Cloud Hosting & Scope:** Multi-stage Docker is verified locally and ready for Render; Google Cloud Run deployment remains blocked by inactive billing (`billingEnabled: False`), and Section `5.2` compliance for the Adaption hybrid inference stack remains subject to organizer confirmation.

---

## Slide 10 — Anticipated IPR / Judge Q&A
- **Q: How do you prevent the AI from hallucinating or running dangerous commands?**  
  *A:* The AI never has shell access. It outputs structured JSON validated against `EvidenceSnapshot` IDs and a 4-value `LiveActionType` enum, then passes through a zero-LLM deterministic `LiveSafetyPolicyEngine`.
- **Q: What happens if Gemini goes down or hits a rate limit during an outage?**  
  *A:* `LiveInvestigationService` falls back to `DeterministicLiveBaseline` with explicit provider attribution, and `LiveSafetyPolicyEngine` automatically **denies** autonomous execution, escalating to human review.
- **Q: How do you know the service actually recovered and didn't just respawn a broken PID?**  
  *A:* `LiveLabMonitor` requires **3 consecutive** full-stack `/healthz` probes plus a synthetic order transaction check before transitioning to `RESOLVED`.
