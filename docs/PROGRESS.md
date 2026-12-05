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
3. **Phase 03 — Baseline Protection & Engineering Foundation** *(Current)*
   - Hardened `.gitignore`, froze `backend/requirements.lock.txt`, created `AGENTS.md`, and documented Live Infrastructure & Evaluation plans.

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
