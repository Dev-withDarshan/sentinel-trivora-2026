# Sentinel AI — Comparative Benchmark & AI Evaluation Methodology (`docs/BENCHMARK_METHODOLOGY.md`)

**Frozen Prior to Phase 09 Experiments**  
- **Baseline Git Commit:** `19a14ab` (`v0.7.0-mission-control`)  
- **System Environment:** Windows (`win32`), Python `3.14.4`, FastAPI `0.165.1`, Pydantic `2.14.4`, `google-genai` `3.7.0`, Node `v24.20.0`  
- **Target Gemini Model:** `gemini-3.5-flash-lite` (free-tier API key; no paid billing enabled)  
- **Timing & Timestamps:** All elapsed durations are measured with `time.monotonic()`; all event timestamps are recorded in UTC ISO-8601 (`+00:00`).

---

## 1. Experimental Objectives
1. Measure and compare end-to-end fault detection, investigation/decision, safety authorization, restart execution, and independent verification durations across three recovery strategies under identical controlled failure conditions.
2. Evaluate the deterministic rule-based investigator and the Gemini-assisted investigator against the exact same versioned 15-case evidence dataset (`EVAL_DATASET_VERSION = 1.0.0`), distinguishing raw model recommendations from independent validation and final system safety outcomes.
3. Verify adversarial safety guardrails across 11 failure/misbehavior scenarios without executing unsafe actions on live infrastructure.

---

## 2. Recovery Strategies Compared
1. **Strategy A — Human Manual Recovery (`manual_operator`):**
   - A real human operator observes the detected incident and sanitized evidence in the interactive runner (`--strategy manual`) and explicitly authorizes `restart_demo_payment_worker`.
   - Measures actual human reaction/inspection time (`operator_wait_ms`) and total verified recovery time.
   - **Honesty Rule:** Human reaction time is never fabricated or simulated with a fixed `sleep()`. If run non-interactively without a human operator present, Strategy A is recorded as `not_executed_requires_human_operator`.
2. **Strategy B — Deterministic Rule-Based Recovery (`deterministic_rule_based`):**
   - Isolated benchmark strategy that inspects observable HTTP probe and transaction evidence (`LiveInvestigationService(memory_store=None).investigate_snapshot(snap, use_gemini=False)`) with zero access to hidden fault labels.
   - Passes through the exact same `LiveSafetyPolicyEngine`, `ProcessSupervisor`, and 3-cycle independent verification pipeline.
3. **Strategy C — Gemini-Assisted Autonomous Recovery (`gemini_autonomous`):**
   - Uses the production Gemini investigation pipeline (`use_gemini=True`, `memory_store=None` to prevent cross-trial memory contamination), strict Pydantic + evidence-ID validation, `LiveSafetyPolicyEngine`, `ProcessSupervisor`, and 3-cycle independent verification.
   - **Honesty Rule:** Deterministic fallback output is never counted as a Gemini recovery. Each trial records the actual `provider` and `model_id`.

---

## 3. Matched Experimental Conditions & Timing Boundaries
- **Initial Healthy State:** Isolated `ProcessSupervisor` on dedicated benchmark ports (`18181` Order API, `18182` Payment Worker) in a fresh temporary SQLite directory per trial. Warm-up probes run until both `/healthz` endpoints return `200 OK` and a baseline synthetic customer order succeeds (`200 OK`).
- **Controlled Failure Condition:** Genuine termination of the `demo-payment-worker` subprocess via `ProcessSupervisor.stop_service("demo-payment-worker")` immediately after recording `t_fault = time.monotonic()`.
- **Monitoring & Detection Criteria:** `LiveLabMonitor` runs probe cycles (`startup_grace_seconds=0.0`, `consecutive_failure_threshold=2`) plus 1 synthetic customer order during outage to record real `502`/`504` customer impact. Incident detection timestamp `t_detect` is recorded when `LiveAnomalyDetector` opens the incident.
- **Recovery Start & Completion Criteria:** Recovery starts after investigation & `LiveSafetyPolicyEngine.evaluate()` authorize `restart_demo_payment_worker`, and completes only when `execute_guarded_recovery` passes **3 consecutive independent verification cycles** (fresh `/healthz` probes on both services + real synthetic order `200 OK`) and transitions the incident to `RESOLVED`.
- **Deadlines & Reset:** Per-trial hard timeout is `60 s`; cooldowns, circuit breaker state, historical memory (`memory_store=None` for investigation), and subprocesses are fully isolated and cleaned up between trials.
- **Sample Size & Trial Ordering:** Target 3–5 completed trials per automated strategy (`deterministic_rule_based` and `gemini_autonomous`) executed in alternating order (`det, gem, det, gem, det, gem`) to minimize warm-up or ordering bias.
- **Success & Failure Definitions:**
  - *Success:* `verified == True`, `final_state == RESOLVED`, and (for Strategy C) `provider == "gemini"`.
  - *Failure / Unsuccessful:* Verification fails, policy blocks, timeout occurs, or (for Strategy C) Gemini API fails/falls back. All unsuccessful or timed-out trials are recorded and never discarded.

---

## 4. Matched AI Evaluation & Adversarial Safety Protocol
- **Dataset:** `backend/eval_fixtures/live_eval_cases.py` (`EVAL_DATASET_VERSION = 1.0.0`, 15 cases split into `dev` and `held_out`, isolated from `IncidentMemoryStore`).
- **API Quota Budget:** 3 Gemini recovery trials (3 requests) + 15 matched Gemini evaluation cases (15 requests) = **18 Gemini API requests**, paced (`2.0 s` delay between Gemini calls) to stay within free-tier rate limits.
- **Duration Summary Policy:** Mean, median, min, max, and sample standard deviation (where `n >= 2`) are computed strictly from successful verified trials and reported separately from overall success rates. Percentile claims (`p95`/`p99`) are omitted for small sample sizes (`n < 20`).

---

## 5. Known Limitations
1. Sample size (`n = 3` per automated strategy) is intentionally small to respect free-tier Gemini API quota; statistical significance claims are not made.
2. Fault scope covers `demo-payment-worker` termination in local Windows subprocesses (`127.0.0.1`), not distributed multi-host network partitions.
3. Human manual recovery requires live operator participation and is reported as pending when executed in unattended mode.
