# Sentinel AI — Architecture & AI Design (`docs/ARCHITECTURE.md`)

This document describes both the **implemented and verified local/container architecture** and the **prepared (not yet deployed) Google Cloud Run architecture**.

---

## 1. Overall System Architecture (Implemented)

```mermaid
flowchart TD
  UI["Mission Control React UI (Vite + Tailwind)"] -->|"HTTP / WebSocket"| API["FastAPI Control Plane (uvicorn)"]
  Cust["CloudStore Storefront (/?view=customer)"] -->|"POST /api/customer/orders"| API
  API -->|"Control + Telemetry"| Mon["LiveLabMonitor + LiveAnomalyDetector"]
  API -->|"Synthetic 6-Node Sandbox"| Sim["ClusterSimulator (Separate Synthetic State)"]
  Mon -->|"Start / Stop / Restart"| Sup["ProcessSupervisor (Allowlisted Subprocesses)"]
  Sup -->|"127.0.0.1:8001"| Order["Demo Order API"]
  Sup -->|"127.0.0.1:8002"| Pay["Demo Payment Worker"]
  Mon -->|"Sanitized EvidenceSnapshot"| Inv["LiveInvestigationService (Gemini / Baseline)"]
  Inv -->|"Validated Proposal"| Pol["LiveSafetyPolicyEngine (Observe / Copilot / Autonomous)"]
  Pol -->|"Authorized Restart"| Sup
  API -->|"Archive + SHA-256 Chain"| DB["SQLite (sentinel_memory.db / /tmp)"]
```

---

## 2. Real Service Dependency Topology (Implemented)

```mermaid
flowchart LR
  Customer["Customer Orders (/api/customer/orders)"] -->|"HTTP POST"| OrderAPI["demo-order-api (127.0.0.1:8001)"]
  OrderAPI -->|"HTTP POST /charge"| PayWorker["demo-payment-worker (127.0.0.1:8002)"]
  ProbeOrder["LiveLabMonitor /healthz Probe"] -->|"GET"| OrderAPI
  ProbePay["LiveLabMonitor /healthz Probe"] -->|"GET"| PayWorker
```

---

## 3. Autonomous Recovery Workflow (Implemented)

```mermaid
flowchart TD
  Start["Controlled Worker Termination"] --> Probe["2 Consecutive Probe Failures"]
  Probe --> Detect["DETECTED (Incident Opened)"]
  Detect --> Inv["INVESTIGATING (EvidenceSnapshot + Gemini)"]
  Inv --> Val["INVESTIGATION_VALIDATED (Schema + Evidence IDs)"]
  Val --> Pol["POLICY_CHECKING (Independent Safety Engine)"]
  Pol -->|"OBSERVE"| Obs["BLOCKED (Observe Only)"]
  Pol -->|"COPILOT"| Cop["AWAITING_APPROVAL (TTL + Hash Bound)"]
  Pol -->|"AUTONOMOUS + Validated"| Exec["EXECUTING (Restart demo-payment-worker)"]
  Cop -->|"Operator Approves"| Exec
  Exec --> Ver["VERIFYING (3 Consecutive Health + Order Checks)"]
  Ver -->|"3/3 Pass"| Res["RESOLVED"]
  Ver -->|"Any Check Fails"| Esc["ESCALATED (Circuit Breaker Updated)"]
```

---

## 4. Gemini Evidence-Grounded Investigation (Implemented)

```mermaid
sequenceDiagram
  participant M as LiveLabMonitor
  participant S as Sanitizer & Snapshot Builder
  participant G as Gemini API (gemini-3.5-flash-lite)
  participant V as Strict Validator
  M->>S: Collect probes, transactions, sanitized logs, psutil metrics
  S->>S: Strip secrets, neutralize prompt injection, assign ev-* IDs
  S->>G: Send EvidenceSnapshot + LiveActionType schema
  G-->>V: Structured JSON proposal + cited ev-* IDs
  V->>V: Verify Pydantic schema, allowlisted target, and exact ev-* IDs
  alt Validation Passed
    V-->>M: Validated LiveInvestigationResult (provider=gemini)
  else API Error or Validation Rejected
    V-->>M: Explicit fallback (autonomous execution blocked; human review required)
  end
```

---

## 5. Independent Recovery Authorization (Implemented)

```mermaid
flowchart TD
  Prop["AI Proposal (Read-Only Recommendation)"] --> EStop{"Emergency Stop Inactive?"}
  EStop -->|"No"| Deny["DENY ALL"]
  EStop -->|"Yes"| CB{"Circuit Breaker Closed?"}
  CB -->|"No"| Deny
  CB -->|"Yes"| Allowlist{"Action & Target Allowlisted?"}
  Allowlist -->|"No"| Deny
  Allowlist -->|"Yes"| Probe{"Fresh Probe Confirms Unhealthy?"}
  Probe -->|"No"| Deny
  Probe -->|"Yes"| Mode{"Operating Mode?"}
  Mode -->|"OBSERVE"| Deny
  Mode -->|"COPILOT"| Hold["HOLD FOR OPERATOR APPROVAL"]
  Mode -->|"AUTONOMOUS"| GemCheck{"provider == gemini & Validated?"}
  GemCheck -->|"No"| Deny
  GemCheck -->|"Yes"| Allow["ALLOW AUTHORIZED RESTART"]
```

---

## 6. Incident Replay & Audit Persistence (Implemented)

```mermaid
flowchart LR
  Lifecycle["Incident Lifecycle Events"] -->|"Chronological Append"| Events["incident_events (SQLite)"]
  Lifecycle -->|"Snapshot Archive"| Archive["live_incidents_archive (SQLite)"]
  Governance["Auth, Policy, & Recovery Decisions"] -->|"SHA-256(prev_hash + payload)"| Chain["audit_chain (SQLite)"]
  Events -->|"Read-Only GET /api/live-lab/replay/*"| TM["Incident Time Machine UI"]
  Chain -->|"GET /api/audit/verify"| TC["Recovery Trust Center UI"]
```

---

## 7. Proposed Google Cloud Deployment (PREPARED — NOT DEPLOYED)

> **Status:** Container image verified locally (`sentinel-ai:phase10a-test`), deployment scripts and runbook prepared; **live Cloud Run deployment is blocked because the owner's Cloud Billing account is inactive.**

```mermaid
flowchart TD
  User["Operator / Judge Browser"] -->|"gcloud run services proxy (IAM Auth)"| CR["Cloud Run Service: sentinel-ai (PREPARED - NOT DEPLOYED)"]
  SM["Google Secret Manager (GEMINI_API_KEY, SENTINEL_OPERATOR_TOKEN)"] -->|"Runtime Secrets"| CR
  AR["Artifact Registry (us-central1 Docker Image)"] -->|"Image Pull"| CR
  subgraph Container["Single Linux Container (python:3.12-slim, Non-Root, 1 Uvicorn Worker)"]
    FE["Compiled React UI (frontend/dist)"]
    BE["FastAPI Control Plane (:8080, /docs disabled)"]
    O["demo-order-api (127.0.0.1:8001)"]
    P["demo-payment-worker (127.0.0.1:8002)"]
    TMP["Ephemeral SQLite (/tmp/sentinel_memory.db)"]
  end
  CR --- Container
```

---

## 8. Hybrid Cloud AI Architecture — Adaption Labs Hosted Stack (`feature/adaption-cloud`)

- **Hosted Component:** `Sentinel Investigator` (`stack/sentinel-investigator`, base `deepseek-v4-flash`, `tools=[]`, `agentic_memory=False`, `self_improvement=False`) hosted on Adaption Labs.
- **Default & Safety Boundary:** `AI_PROVIDER=gemini` remains the default. When `AI_PROVIDER=adaption` is configured, `AdaptionInvestigationProvider` (`provider="adaption_cloud"`) uses the exact same `GeminiInvestigationOutput` schema and `validate_investigation_output()` validator, while `LiveSafetyPolicyEngine` and `approve_pending()` enforce **advisory-only** status (blocking both Autonomous and Copilot recovery execution). The React UI and FastAPI control plane remain local/containerized, not hosted on Adaption Labs.
