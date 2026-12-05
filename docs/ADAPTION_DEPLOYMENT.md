# Sentinel AI — Adaption Labs Hosted Inference Stack (`docs/ADAPTION_DEPLOYMENT.md`)

**Branch:** `feature/adaption-cloud` | **SDK:** `adaption==0.20.0` | **Status:** Hosted Stack Active & Smoke-Tested (Advisory Integration Planned)

---

## 1. Deployed Hosted Stack Details
- **Stack Name:** `Sentinel Investigator`
- **Stack ID:** `89cb46a5-6a96-428b-bae0-3ab4a297d47c`
- **Hosted Model ID:** `stack/sentinel-investigator`
- **Underlying Hosted Model:** `deepseek-v4-flash` (`0.045` credits / 1M input tokens, `0.14` credits / 1M output tokens)
- **Status:** `active`
- **Safety Flags:** `tools=[]`, `agentic_memory=False`, `self_improvement=False`

---

## 2. Hosted Inference Smoke-Test Evidence (`docs/evidence/phase_13_adaption_smoke.json`)
- **Provider / Model Invoked:** `adaption_labs` / `stack/sentinel-investigator`
- **Latency:** `5413.51 ms` (`5.41 s`)
- **Token Usage:** `485` input (`256` cached), `600` output (`26` reasoning), `1085` total
- **Actual API Cost Reported:** `9.0530744e-05` credits (~`0.000091` credits; well under the 1-credit limit)
- **Validation Outcome:** `output_tokens` hit the `max_output_tokens=600` cap at character `2376`, truncating the 19-field JSON (`JSONDecodeError`). Sentinel's strict Pydantic/evidence validator caught the truncated payload cleanly and classified it as `schema_valid: false` (never passing malformed output to recovery).
- **Engineering Takeaway:** For full 19-field `GeminiInvestigationOutput` responses, `AdaptionInvestigationProvider` should use `max_output_tokens=1200` and concise instructions.

---

## 2B. Phase 13C Integration & Validation Results
- **Provider Implementation (`backend/app/live_investigator.py`):** Added `AdaptionInvestigationProvider` (`provider_name="adaption_cloud"`) with `GeminiInvestigationOutput.model_json_schema()` in instructions, `max_output_tokens=4096` (to accommodate `deepseek-v4-flash` internal reasoning tokens), `tools=[]`, `agentic_memory=False`, `self_improvement=False`, `store=False`, and `max_retries=0`. Gemini remains the default (`AI_PROVIDER=gemini`).
- **Advisory-Only Guard (`backend/app/live_recovery.py`):** `LiveSafetyPolicyEngine.evaluate()` blocks autonomous execution for `provider="adaption_cloud"`.
- **15-Case Matched Evaluation Progression (Failed Attempts Preserved):**
  - *Attempt 1 (`phase_13_adaption_eval_attempt1.json`, `max_output_tokens=1400`):* `2/15` (`13.3%`), `0.002524` credits (truncated by internal reasoning tokens).
  - *Attempt 2 (`phase_13_adaption_eval_attempt2.json`, `max_output_tokens=4096`, no JSON schema):* `2/15` (`13.3%`), `0.002953` credits (schema field mismatches).
  - *Attempt 3 (`phase_13_adaption_eval.json`, `max_output_tokens=4096` + `model_json_schema()`):* **`11/15` (`73.3%`)** — `3/4` on dev cases, `8/11` on held-out-split cases (note: Attempt 3 used configuration changes informed by Attempts 1–2 on the same 15-case dataset, so `8/11` is **not** an independent held-out evaluation). `13/15` responses were schema-valid API outputs; `2/15` (`02_downstream_connection_timeout`, `05_app_error_with_healthy_readiness`) were caught by deterministic validation and safely fell back to `request_human_review`.
- **Cumulative Reported Credits (Phase 13B + 13C):** `0.008856` credits (`9.053e-5` smoke + `0.002524` Attempt 1 + `0.002953` Attempt 2 + `0.003061` Attempt 3 + `0.000227` Live Lab `LIVE-INC-4AD346`) across `47` logged API calls (`+1` diagnostic call).
- **Integrated Live Lab Investigation (`phase_13_adaption_live_investigation.json`):** `LIVE-INC-4AD346` (`provider: adaption_cloud`, `validation_passed: True`, `supporting_evidence_ids: ['ev-probe-demo-payment-worker-828f0e']`, `latency_ms: 9323.91`, `cost: 0.000227` credits, `autonomous_blocked: True`).
- **Provider Switching & Scope:** Keep `AI_PROVIDER=gemini` (default) in `.env`; set `AI_PROVIDER=adaption` only for advisory-only cloud investigation. Both Autonomous and Copilot execution pathways reject `adaption_cloud` recommendations. The React/FastAPI application is not hosted on Adaption Labs; Section `5.2` remains subject to organizer confirmation.

---

## 3. Security, Privacy & Cost Controls
- **Authentication:** Requires `ADAPTION_API_KEY` in the gitignored root `.env` file (never committed to Git or logged).
- **Privacy:** Only sanitized synthetic/redacted `EvidenceSnapshot` records are sent; `tools=[]`, `agentic_memory=False`, `self_improvement=False`, and `store=False` are enforced on every request.
- **Cost Controls:** `AsyncAdaption(max_retries=0)` disables automatic retries; `timeout=30.0` bounds latency; `max_output_tokens` caps generation cost.
- **Availability Limitations:** Hosted API depends on external network reachability and complimentary credit balance; failures fall back to Sentinel's deterministic baseline and block autonomous execution.

---

## 4. Proposed Integration Plan (`InvestigationProviderProtocol`)
`backend/app/live_investigator.py` already defines `InvestigationProviderProtocol`:
```python
class InvestigationProviderProtocol(Protocol):
    async def generate_structured(self, prompt: str) -> tuple[GeminiInvestigationOutput, str]:
        ...
```
1. Preserve **Gemini (`gemini-3.5-flash-lite`) as the default provider**.
2. Add an isolated `AdaptionInvestigationProvider` enabled only when `AI_PROVIDER=adaption` and `ADAPTION_API_KEY` is configured.
3. Call `AsyncAdaption(max_retries=0).responses.create(model="stack/sentinel-investigator", ..., tools=[], agentic_memory=False, self_improvement=False, store=False, max_output_tokens=1200, timeout=30.0)`.
4. Reuse `GeminiInvestigationOutput` + `validate_investigation_output()` + `LiveSafetyPolicyEngine` + 3-cycle independent verification unchanged.
5. Operate in **advisory-only** mode (`OBSERVE` / `COPILOT`) until the Adaption provider passes the 15-case matched evaluation.

---

## 5. Stack Deactivation / Cleanup Instructions
To deactivate or delete the hosted stack at any time:
```python
from adaption import Adaption
client = Adaption()
client.stacks.update("89cb46a5-6a96-428b-bae0-3ab4a297d47c", status="inactive")
# Or delete permanently:
# client.stacks.delete("89cb46a5-6a96-428b-bae0-3ab4a297d47c")
```
