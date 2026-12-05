# Sentinel AI — Evaluation, Security & Honesty Plan

This document details how we will resolve the 10 engineering, evaluation, and honesty gaps identified in Phase 02. *(Note: None of these changes have been implemented yet; they are scheduled for upcoming milestones.)*

1. **Eliminate Ground-Truth Label Leakage (`active_fault`):**
   - Remove all `svc.active_fault == ...` checks from `GeminiInvestigator._deterministic_fallback()` and ensure `DiagnosisResult` is derived strictly from observable metrics (CPU, memory, latency, error rate, health check status), sanitized logs, and dependency topology.
2. **Separate Evaluation Datasets & Runtime Investigation Inputs:**
   - Move evaluation scenarios into a dedicated `backend/eval_fixtures/` dataset containing pre-recorded or freshly generated observable telemetry/log snapshots, completely decoupled from chaos injection internals.
3. **Clear Differentiation Between Live Gemini & Deterministic Fallback:**
   - Surface explicit `model_used` badges (`gemini:gemini-2.5-flash` vs `sentinel-local-analyzer-v1`) on every incident card, evaluation report, and header status pill, and never present fallback output as live Gemini output.
4. **Actual Measured Recovery Times Instead of Hardcoded Manual MTTR:**
   - Record exact timestamps for `detected_at`, `action_started_at`, `verified_at`, and `resolved_at` per incident so `mttr_seconds` reflects real wall-clock recovery time. Replace any unmeasured baseline comparison with a clearly labeled, configurable benchmark assumption.
5. **Explicitly Labeled Configurable Downtime Cost Estimates:**
   - Move `manual_mttr_baseline_min` and `downtime_cost_per_min_usd` into `Settings` (`config.py`) with clear UI tooltips labeling them as *"Estimated (Configurable Benchmark)"* rather than observed financial savings.
6. **Independent Health Verification:**
   - For the Live Infrastructure Lab, require fresh `httpx` `GET /healthz` and `POST /orders` end-to-end checks against the real local HTTP services before transitioning an incident to `RESOLVED`.
7. **Authentication & Authorization for Sensitive Endpoints:**
   - Add an `X-Sentinel-Token` (configurable via `SENTINEL_OPERATOR_TOKEN` in `.env`) guard on `/api/incidents/{id}/approve`, `/api/incidents/{id}/reject`, `/api/mode`, `/api/chaos/inject`, and `/api/chaos/reset`, and restrict CORS origins via config.
8. **Append-Only vs. Tamper-Evident Audit Logging:**
   - Clearly document that current SQLite logging is append-only at the application layer. In the hardening milestone, add SHA-256 hash chaining (`prev_hash`, `entry_hash`) to `AuditEntry` so any tampering with `sentinel_memory.db` is detectable.
9. **Cloud Run Storage Persistence & Background Execution Limitations:**
   - Document that Cloud Run container filesystems are ephemeral (SQLite resets on cold start/scale-to-zero) and CPU is throttled when no requests are active unless `--no-cpu-throttling` or Cloud SQL/Firestore is used for production persistence.
10. **AI Service Unavailability, Quotas, Timeouts & Malformed Responses:**
    - Enforce explicit `timeout` on Gemini API calls, catch `429` quota/rate-limit errors and Pydantic `ValidationError` on malformed JSON, log a structured warning in the incident timeline, and gracefully degrade to the deterministic fallback without crashing the healing loop.
