# Sentinel AI — Reproducible Demonstration Guide (`docs/DEMO_GUIDE.md`)

Follow these step-by-step instructions to demonstrate Sentinel AI locally on Windows (or inside the local Docker container).

---

## 1. Start the Application
1. **Terminal 1 (Backend):**
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
2. **Terminal 2 (Frontend):**
   ```powershell
   cd frontend
   npm run dev -- --host 127.0.0.1 --port 5173
   ```
3. Open `http://127.0.0.1:5173` to enter **Mission Control**.

---

## 2. Live Autonomous Recovery Demonstration (Demonstration Theater)
1. Click **Demonstration Theater** in the top bar (splits the screen: **Live Operations** on the left, **CloudStore** on the right, **Connected Recovery Timeline** at the bottom).
2. In **Live Operations**, paste your `SENTINEL_OPERATOR_TOKEN` from `.env` into the **Operator Token** field.
3. Click **Start Lab** and wait ~3–5 seconds until both `demo-order-api` (`:8001`) and `demo-payment-worker` (`:8002`) show `healthy`.
4. **Before Outage (CloudStore, Right):** Select a compute package and click **Complete Demo Checkout** → observe **`Order Confirmed`** (`HTTP 200`).
5. **Enable Autonomous Mode:** Click **AUTONOMOUS** in the Mode selector and confirm the dialog.
6. **Inject Controlled Failure:** Click **Stop Payment Worker** and confirm the dialog.
7. **Observe Customer Impact:** Immediately click **Complete Demo Checkout** in CloudStore → observe **`Service Temporarily Unavailable`** (`HTTP 502` in Technical Details).
8. **Observe Closed-Loop Healing:**
   - Monitor detects 2 consecutive probe failures (`DETECTED`).
   - Gemini (`gemini-3.5-flash-lite`) investigates the sanitized `EvidenceSnapshot` (`INVESTIGATING` → `INVESTIGATION_VALIDATED`).
   - Independent `LiveSafetyPolicyEngine` authorizes `restart_demo_payment_worker` (`POLICY_CHECKING`).
   - `ProcessSupervisor` restarts `demo-payment-worker` (`EXECUTING`).
   - 3 consecutive health probes + synthetic order verify full-stack recovery (`VERIFYING` → `RESOLVED`).
9. **After Recovery (CloudStore, Right):** Click **Complete Demo Checkout** again → observe **`Order Confirmed`** (`HTTP 200`).

---

## 3. Explore Governance & Evaluation Workspaces
- **Incident Time Machine (Operations):** Select the resolved incident and use **Play / Pause / Next / Scrubber** to replay every timestamped stage with structured details (and optional `Raw JSON`).
- **Recovery Trust Center (Governance):** Inspect the 4-stage separation architecture, tamper-evident SHA-256 audit hash chain status, and allowlisted action registry.
- **Evaluation & Benchmarks (Governance):** Review the Phase 09 comparative recovery table, 15-case matched AI evaluation, and 11-scenario adversarial safety evaluation.

---

## 4. Safe Shutdown
1. Switch Live Lab back to **OBSERVE** mode.
2. Click **Stop Lab** to cleanly terminate `demo-order-api` and `demo-payment-worker`.
3. Press `Ctrl+C` in both terminal windows when finished.

---

## 5. Troubleshooting
- **Missing or invalid `X-Operator-Token`:** Copy the exact `SENTINEL_OPERATOR_TOKEN` value from your root `.env` file into the Operator Token field.
- **Gemini quota / rate-limit error:** Sentinel AI automatically transitions to deterministic fallback and **blocks autonomous execution** (requiring human review). Wait 60 seconds or use Copilot/Manual recovery.
- **Internet connectivity failure:** Live Lab monitoring, deterministic investigation, Copilot approval, and **Backup Historical Replay** continue to work offline.
- **Unavailable subprocesses (`PortInUseError`):** Ensure ports `8001` and `8002` are free before clicking **Start Lab**.
- **Failed recovery verification:** If the restarted worker fails 3 consecutive probes, Sentinel transitions to `ESCALATED` and trips the circuit breaker after repeated failures; inspect logs and click **Reset Circuit Breaker** once resolved.
- **Docker startup errors:** Ensure Docker Desktop is running (`docker info`) and ports `8080`/`18080` are not occupied.

---

## 6. Backup Demonstration (Offline / Quota-Exhausted Historical Replay)
If Gemini API quota or internet connectivity is unavailable during a live presentation:
1. Open **Operations → Incident Time Machine**.
2. Select an archived incident (e.g., `LIVE-INC-EF0858` from Phase 07) and step through the recorded timeline.
3. **Explicitly inform judges:** This is a **historical read-only replay** of an earlier verified incident stored in SQLite, not a live Gemini call.

## 7. Optional Advisory-Only Adaption Cloud Stack Demo (`feature/adaption-cloud`)
1. By default, Sentinel AI uses **Gemini (`AI_PROVIDER=gemini`)** for autonomous recovery.
2. To demonstrate the hosted Adaption Labs inference stack (`stack/sentinel-investigator`, `deepseek-v4-flash`) in **advisory-only** mode, set `AI_PROVIDER=adaption` and `ADAPTION_API_KEY` in `.env` and restart the backend.
3. Open **Governance → Recovery Trust Center** to view the hosted stack status and verified `LIVE-INC-4AD346` / `11/15` evidence. Both Autonomous and Copilot execution remain blocked for `adaption_cloud` recommendations; use **Manual Restart & Verify** as an independent operator action if needed. Switch back to `AI_PROVIDER=gemini` afterward.
