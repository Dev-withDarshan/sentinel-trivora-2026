# Sentinel AI — Autonomous Resilience Engine

> **Don't just detect failures. Heal them.**
> Built for **TRIVORA 2026: Project Sentinel**.

## Overview

Sentinel AI is an AI-powered Autonomous Operations & Self-Healing System. It continuously monitors a multi-service cloud topology, detects anomalies and predictive failure trends, investigates root causes using **Google Gemini** (`google-genai`) with structured JSON outputs, enforces an **independent Safety Policy Engine** (with Human-in-the-Loop approval for destructive actions), executes safe recovery workflows, verifies post-recovery health, and learns from past incidents.

## Key Features

- **Live Service Monitoring & Telemetry**: Real-time WebSocket stream of CPU, memory, latency, error rate, RPS, health checks, and structured logs across 6 interconnected services (`api-gateway`, `auth-service`, `checkout-service`, `payment-worker`, `cache-redis`, `inventory-db`).
- **Interactive Service Dependency Map**: Visual topology with live health rings, cascading fault propagation, and blast-radius highlighting.
- **Intelligent Anomaly & Predictive Detection**: Z-score + threshold anomaly detection plus linear-slope predictive warnings (e.g., memory leak OOM projection).
- **Gemini-Powered Root Cause Analysis**: Structured JSON diagnosis (`root_cause`, `confidence`, `evidence`, `blast_radius`, `recommended_actions`) with prompt-injection sanitization and automatic deterministic local fallback when `GEMINI_API_KEY` is unset.
- **Independent Safety Policy Engine & Human Approval**: Low-risk actions (`scale_workers`, `flush_cache`, `restart_service`) auto-execute in Autonomous mode; high-risk/destructive actions (`rollback_deployment`, `reset_db_pool`) always require explicit operator approval.
- **Controlled Chaos Engineering Lab**: One-click fault injection (`Memory Leak`, `Traffic Spike`, `Cache Storm`, `Bad Canary Deployment`, `DB Pool Exhaustion`).
- **Post-Recovery Health Verification**: Verifies SLA restoration (pre vs post latency, error rate, CPU) before marking an incident `RESOLVED`.
- **Incident Intelligence Memory & Audit Trail**: SQLite-backed knowledge base for similar-incident retrieval and immutable audit logging.
- **Reproducible AI Evaluation Suite**: 5 standardized chaos benchmarks scored for Root Cause Accuracy, Action Selection, Evidence Grounding, and Policy Compliance.

## Quick Start (Local)

### 1. Backend (FastAPI)

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

*(Optional)* Copy `.env.example` to `.env` and add `GEMINI_API_KEY=...` to enable live Gemini 2.5 Flash investigation. Without it, Sentinel AI runs seamlessly using its deterministic local analyzer.

### 2. Frontend (React + TypeScript + Vite + Tailwind)

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`.

### 3. Run Tests & AI Evaluation

```powershell
.\backend\.venv\Scripts\pytest.exe backend\tests\test_sentinel.py -v
```

## Google Cloud Run Deployment

```powershell
.\deploy-gcp.ps1 -ProjectId "YOUR_GCP_PROJECT_ID" -GeminiApiKey "YOUR_KEY"
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system architecture, AI design, and cloud cost analysis.
