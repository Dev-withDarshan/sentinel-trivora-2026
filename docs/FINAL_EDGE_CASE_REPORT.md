# Sentinel AI — Final Chaos Engineering & Edge-Case Acceptance Report

- **Release:** `v0.10.1-final-acceptance` (preserving `v0.10.0-hybrid-cloud`)
- **Post-Fix Automated Suite:** **50 backend tests passed**, **5 frontend tests passed**, production build (`tsc && vite build`) passed, `pip check` passed
- **Machine-Readable Results:** [docs/evidence/final_edge_case_results.json](evidence/final_edge_case_results.json)

---

## Executive Summary

All 10 chaos engineering and edge-case acceptance checks were executed against isolated environments, temporary SQLite databases, and mocked AI transport failures. Following the initial acceptance run, **DEF-01 (P2)** was resolved with a minimal provider-attribution fix in [live_investigator.py](../backend/app/live_investigator.py) and a dedicated regression test in [test_phase13_adaption.py](../backend/tests/test_phase13_adaption.py), and **DEF-02 (P3)** was reviewed against all four `pip` CVEs.

- **P0 (Critical Security/Safety) Defects:** **0**
- **P1 (Major Demonstration) Defects:** **0**
- **P2 Defects:** **0 open** (`DEF-01` **CLOSED**)
- **P3 Defects:** **1 tooling note** (`DEF-02`: `pip 26.0.1` in fresh Python 3.14 `ensurepip` venvs; `backend/.venv` is already on patched `pip 26.3`, and **0 CVEs** exist in runtime dependencies)

---

## Test Results Summary

| Test | Area | Execution Type | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| TEST 01 | Clean Installation | Genuine E2E (local temp clone) | **PASS** | Cloned `8db5996`, `pip install` & `npm ci` exited `0`, `:18010` & `:15173` HTTP `200`, missing keys enter `local-fallback` + `observe` |
| TEST 02 | Network & AI Outage | Mocked transport + unit regression | **PASS** | `DEF-01` fixed; Gemini & Adaption failures now attribute accurately and all 6 outage/error cases return `deterministic_baseline` + `deny` |
| TEST 03 | Recovery Interruption | Mixed (real SQLite/WS + mocked restart) | **PASS** | Refresh preservation, WS reconnect, E-Stop during investigation/queued approval, crash recovery, re-failure, & escalation/circuit breaker |
| TEST 04 | Multiple Failure Conditions | Mocked provider + real detector/policy | **PASS** | Payment worker allowed, Order API escalated (`deny`), dual-outage bounded, `503` readiness detected, high-latency & flapping hysteresis, `COOLDOWN_EXPIRED` |
| TEST 05 | Customer Edge Cases | Real FastAPI validation + mocked downstream order | **PASS** | Invalid SKU (`400`), `0`/`-3`/`999`/malformed (`422`), idempotent replay, rapid orders, `502` payload during outage, `429` rate limit, `403` on management |
| TEST 06 | Data & State Resilience | Genuine temp SQLite | **PASS** | Auto-init missing DB, explicit `sqlite3.DatabaseError` on corrupt DB, write-error propagation, `100`-incident cap, SHA-256 tamper detection, reload |
| TEST 07 | Bounded Load & Monitoring | Real HTTP/WS + mocked downstream order | **PASS** | `15` `/api/health` polls (max `5.71 ms`) + `10` synthetic orders (`130.82 ms` total), WebSocket stream stable |
| TEST 08 | Security Dependency Check | Genuine `npm audit` & `pip-audit` | **PASS** | `npm audit --omit=dev`: **0** vulnerabilities (34 prod deps). `pip-audit`: **0** runtime app CVEs; `pip` CVEs reviewed (`backend/.venv` on `26.3`) |
| TEST 09 | UI Acceptance | Unit tests + build + HTTP `200` (headless browser blocked) | **PARTIAL** | `5/5` frontend regression tests, `tsc && vite build`, & `http://127.0.0.1:5173` HTTP `200` verified; automated headless Chrome inspection blocked on host |
| TEST 10 | Final Demo Readiness | Genuine local endpoints + existing verified evidence | **PASS** | `DEMO_GUIDE.md` endpoints, `LIVE-INC-4AD346` Adaption evidence, `17` archived replay incidents, valid SHA-256 audit chain, `observe` mode |

---

## Defect Closure & CVE Review

### DEF-01 (P2 — CLOSED): Provider Attribution on Fallback
- **Original Observation:** When `AdaptionInvestigationProvider` raised `ConnectionError` during TEST 02, `LiveInvestigationService` selected `deterministic_baseline` and `LiveSafetyPolicyEngine` denied autonomous execution, but `fallback_reason` reported `"Gemini API unavailable: ConnectionError"`.
- **Minimal Fix:** Updated `LiveInvestigationService.investigate_snapshot` in [live_investigator.py](../backend/app/live_investigator.py) to format `fallback_reason` using `provider_name` (`"Adaption"` vs `"Gemini"` and `ADAPTION_API_KEY` vs `GEMINI_API_KEY`) without altering any authorization or fallback behavior.
- **Verification:** Added `test_fallback_provider_attribution_for_gemini_and_adaption` in [test_phase13_adaption.py](../backend/tests/test_phase13_adaption.py); all **50 backend tests** passed (`0 failed`).

### DEF-02 (P3 — Tooling Review): `pip` CVEs in Clean-Install Venv
`pip-audit` reported **0 vulnerabilities** across all Sentinel AI runtime dependencies, and **4 CVEs** (8 advisory entries) in `pip 26.0.1` (bundled by Python `3.14.4` `ensurepip` during the clean-install test):

| CVE | Advisory IDs | Affected Versions | Patched Version | Status in `backend/.venv` |
| :--- | :--- | :--- | :--- | :--- |
| `CVE-2026-3219` | `PYSEC-2026-2875` / `GHSA-58qw-9mgm-455v` | `< 26.1` | `26.1` | Patched (`pip 26.3` installed) |
| `CVE-2026-6357` | `PYSEC-2026-2876` / `GHSA-jp4c-xjxw-mgf9` | `< 26.1` | `26.1` | Patched (`pip 26.3` installed) |
| `CVE-2026-8643` | `PYSEC-2026-196` / `GHSA-wf93-45jw-7689` | `< 26.1.2` | `26.1.2` | Patched (`pip 26.3` installed) |
| `CVE-2026-13346` | `PYSEC-2026-3721` / `GHSA-qwm4-qh6w-59xr` | `< 26.2` | `26.2.0` | Patched (`pip 26.3` installed) |

No broad dependency upgrades were performed; `python -m pip check` passed with `No broken requirements found.`

---

## Preserved Failed Attempts (Audit Integrity)
1. **Initial TEST 02 pre-fix run:** Recorded `DEF-01` (`Adaption` failure misattributed to `"Gemini API unavailable: ConnectionError"`), preserved in [final_edge_case_results.json](evidence/final_edge_case_results.json).
2. **Initial chaos harness iterations:** Earlier test-script iterations failed against production contracts (`ProcessSupervisor` port arguments, `confirm_autonomous=True` requirement, `GeminiInvestigationOutput` required fields, `IncidentEventStore` method names, `LiveDetectorConfig.consecutive_failure_threshold`, `audit_chain` column names, and `COOLDOWN_EXPIRED` rule naming) before aligning to actual backend interfaces.
3. **Initial `pip-audit` isolated venv attempt:** Failed on transient PyPI `ReadTimeoutError` / `getaddrinfo failed` before succeeding in the clean-install isolated venv.

---

## Manual UI Acceptance Checklist (TEST 09)
Automated headless Chrome inspection remains **BLOCKED** on this Windows host (`DevToolsActivePort` unavailable). Before judging:
1. Open `http://127.0.0.1:5173` and verify sidebar navigation across **Overview**, **Live Operations**, **Incident Time Machine**, **Recovery Trust Center**, **Evaluation & Benchmarks**, **CloudStore Experience**, **Simulation Sandbox**, and **Demonstration Theater**.
2. Confirm **Emergency Stop** is visible in the top bar and **Operator Token** gates mutating Live Lab controls.
3. Confirm **Recovery Trust Center** displays `gemini` as active provider and `stack/sentinel-investigator` (`LIVE-INC-4AD346`) as advisory-only.
4. Confirm `http://127.0.0.1:5173/?view=customer` renders standalone CloudStore with synthetic-demo labeling.

---

## Remaining Limitations
- React UI and FastAPI control plane run locally; Google Cloud Run deployment remains blocked by inactive billing (`billingEnabled: False`).
- Section `5.2` compliance for the Adaption Labs hybrid inference stack (`stack/sentinel-investigator`) remains subject to organizer confirmation.
- Automated headless browser visual verification is blocked on this host (mitigated by `5/5` frontend regression tests, production build, HTTP `200` verification, and manual checklist).
- Human manual recovery trials (`n=3`) remain intentionally deferred.
