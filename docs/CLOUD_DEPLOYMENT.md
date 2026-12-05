# Sentinel AI — Google Cloud Deployment Runbook (`docs/CLOUD_DEPLOYMENT.md`)

This runbook prepares **Sentinel AI** for a secure, single-instance **Google Cloud Run** demonstration deployment while keeping your local Windows environment and `.env` completely separate.

---

## 1. Proposed Single-Container Cloud Architecture
- **Ingress:** Cloud Run terminates HTTPS and routes traffic to `uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1`.
- **Single-Origin Serving:** FastAPI serves both the compiled React/Vite frontend (`frontend/dist`), REST APIs (`/api/*`), and WebSocket stream (`/ws/stream`) over the same origin using relative URLs.
- **Internal Subprocesses:** `ProcessSupervisor` spawns `demo-order-api` (`127.0.0.1:8001`) and `demo-payment-worker` (`127.0.0.1:8002`) inside the container. Neither internal port is exposed externally.
- **Cloud Security Defaults (`SENTINEL_ENV=cloud`):**
  - Swagger/ReDoc (`/docs`, `/redoc`, `/openapi.json`) are disabled.
  - Live Lab starts in **`observe`** mode (`emergency_stop: false`).
  - Operator authentication (`X-Operator-Token`) is required on all mutating endpoints.
  - Cloud Run ingress defaults to **IAM-authenticated** (`--no-allow-unauthenticated`).

---

## 2. Prerequisites & Tool Setup (Windows)
1. **Install Google Cloud CLI (`gcloud`):**
   - Download the official installer: https://cloud.google.com/sdk/docs/install-sdk#windows
   - Restart your terminal and verify: `gcloud --version`
2. **Authenticate & Select Project:**
   ```powershell
   gcloud auth login
   gcloud projects list
   gcloud config set project YOUR_PROJECT_ID
   ```
   > **Note on Google AI Studio vs. Google Cloud Billing:** Having a free-tier `GEMINI_API_KEY` from Google AI Studio does **not** automatically enable Cloud Run or Google Cloud billing. You must select or create a Google Cloud project with an active billing account (or Free Trial credits) to deploy Cloud Run, Cloud Build, Artifact Registry, and Secret Manager.
3. **Required Google Cloud APIs:**
   - `run.googleapis.com`
   - `cloudbuild.googleapis.com`
   - `artifactregistry.googleapis.com`
   - `secretmanager.googleapis.com`
4. **Required IAM Roles (for deployer):**
   - `roles/run.admin`, `roles/cloudbuild.builds.editor`, `roles/artifactregistry.admin`, `roles/secretmanager.admin`, `roles/iam.serviceAccountUser`.

---

## 3. Secret Management (Google Secret Manager)
Never bake `.env` into Docker images or pass secrets as Docker build arguments. Create two secrets in Google Secret Manager:
```powershell
# Store your Gemini API key (paste securely or pipe from a temporary variable without committing)
gcloud secrets create gemini-api-key --replication-policy="automatic"
# Add version interactively without echoing to git:
# $env:GEMINI_TMP | gcloud secrets versions add gemini-api-key --data-file=-

gcloud secrets create sentinel-operator-token --replication-policy="automatic"
# $env:TOKEN_TMP | gcloud secrets versions add sentinel-operator-token --data-file=-
```
Grant the Cloud Run runtime service account `roles/secretmanager.secretAccessor` on both secrets.

---

## 4. Build & Deployment Commands
Use the confirmation-gated PowerShell script [deploy-gcp.ps1](file:///c:/Users/gnavy/Documents/TRIVORA/sentinel-ai/deploy-gcp.ps1):
```powershell
.\deploy-gcp.ps1 -ProjectId "YOUR_PROJECT_ID" -Region "us-central1"
```
- By default, this deploys with `--no-allow-unauthenticated`, `--min-instances 0`, `--max-instances 1`, `--cpu 1`, `--memory 512Mi`, `--concurrency 20`.
- For continuous background monitoring during a live judge demo (preventing CPU throttling between requests), add `-InstanceBasedBilling` (passes `--no-cpu-throttling`).

---

## 5. Authenticated Access for You & Hackathon Judges
With `--no-allow-unauthenticated`, visitors need Cloud Run Invoker access:
- **Local Authenticated Proxy (Recommended for single operator/judge):**
  ```powershell
  gcloud run services proxy sentinel-ai --region=us-central1 --port=8080
  ```
  Then open `http://127.0.0.1:8080` in your browser.
- **Granting Specific Judges IAM Access:**
  ```powershell
  gcloud run services add-iam-policy-binding sentinel-ai `
    --region=us-central1 `
    --member="user:JUDGE_EMAIL" `
    --role="roles/run.invoker"
  ```

---

## 6. Smoke Test & Cloud Demonstration Steps
1. Verify `GET /api/health` returns `{"status": "ok"}`.
2. Verify `GET /docs` returns `404` (`SENTINEL_ENV=cloud`).
3. Open **Live Operations**, enter your `SENTINEL_OPERATOR_TOKEN`, click **Start Lab**, and confirm both internal subprocesses report `healthy`.
4. Open **Demonstration Theater** to demonstrate CloudStore customer checkout, controlled Payment Worker failure, Gemini investigation, guarded recovery, and 3-cycle verification.

---

## 7. Instance Lifecycle, Persistence & Cost Estimates
- **Ephemeral SQLite (`/tmp/sentinel_memory.db`):** Writable container storage on Cloud Run is in-memory/ephemeral; incident archives and hash-chained audits created during a cloud session do **not** survive container replacement or scale-to-zero restarts. Bundled experimental artifacts (`docs/evidence/phase_09_*.json`) are baked read-only into the image.
- **Single-Instance Caveat:** `--max-instances 1` limits steady-state concurrency to one container, though brief overlap can occur during rolling revision transitions. Do **not** mount SQLite on shared network filesystems (Cloud Storage FUSE).
- **Estimated Costs (us-central1, estimates only, subject to Google Cloud pricing):**
  - *Controlled 15-minute demo session:* ~\$0.01–\$0.05 (within Cloud Run / Build free tier if unused, otherwise negligible compute + ~5–20 free-tier Gemini calls).
  - *1 hour active (`1 vCPU`, `512Mi`, instance-based):* ~\$0.07–\$0.10/hr.
  - *24 hours continuous (`1 vCPU`, `512Mi`, instance-based):* ~\$1.70–\$2.40/day.
- **Budget Alerts:** Configure a Cloud Billing Budget alert (e.g., \$5 / \$10). Note that **budget alerts notify you only; they are NOT an automatic spending cap**.

---

## 8. Troubleshooting, Rollback & Cleanup
- **Rollback to previous revision:**
  ```powershell
  gcloud run revisions list --service=sentinel-ai --region=us-central1
  gcloud run services update-traffic sentinel-ai --region=us-central1 --to-revisions=REVISION_NAME=100
  ```
- **Delete all cloud resources after hackathon:**
  ```powershell
  gcloud run services delete sentinel-ai --region=us-central1
  gcloud artifacts repositories delete sentinel-ai --location=us-central1
  gcloud secrets delete gemini-api-key
  gcloud secrets delete sentinel-operator-token
  ```

---

## 9. Future Production Scaling Architecture
For multi-instance production beyond a hackathon demo: replace `/tmp` SQLite with **Cloud SQL for PostgreSQL** (incident store + audit chain), move `demo-order-api` and `demo-payment-worker` into independent Cloud Run services or Cloud Tasks workers, and use **Memorystore (Redis)** for distributed rate-limiting and WebSocket pub/sub.
