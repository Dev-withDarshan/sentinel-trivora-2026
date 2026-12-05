# Sentinel AI — Live Infrastructure Lab Plan

> **Goal:** Preserve the existing 6-node `ClusterSimulator` for broad topology visualization while adding a **separate, real Live Infrastructure Lab** composed of genuine local HTTP processes, real inter-service requests, real log files, real fault injection, and independent HTTP recovery verification.

---

## 1. Hybrid Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Sentinel AI Control Plane                       │
│  FastAPI (:8000) + WebSocket Stream + SafetyPolicyEngine + AI Engine    │
├──────────────────────────────┬──────────────────────────────────────────┤
│   Simulated Cluster (6-node) │       Live Infrastructure Lab (Real)     │
│   ClusterSimulator           │  ┌────────────────┐  HTTP  ┌───────────┐ │
│   (Topology & Cascade Demo)  │  │ Demo Order API │ ─────► │ Payment   │ │
│                              │  │ (:8001)        │        │ Worker    │ │
│                              │  └────────────────┘        │ (:8002)   │ │
│                              │         ▲                  └───────────┘ │
│                              │         │ Real HTTP Probes & Txns        │
│                              │  LiveLabMonitor + ProcessSupervisor      │
└──────────────────────────────┴──────────────────────────────────────────┘
```

### Components
1. **Demo Order API (`backend/live_lab/order_api.py`, port `8001`)**:
   - Minimal FastAPI service exposing `GET /healthz` and `POST /orders`.
   - When `POST /orders` is called, it makes a real `httpx` HTTP request to the Payment Worker (`http://127.0.0.1:8002/charge`) and records actual response status and round-trip latency.
   - Writes structured request/error logs to an isolated log buffer/file (`live_lab_order.log`).
2. **Demo Payment Worker (`backend/live_lab/payment_worker.py`, port `8002`)**:
   - Separate supervised Python OS subprocess (`subprocess.Popen` using the project `.venv` Python).
   - Exposes `GET /healthz`, `POST /charge`, and an optional controlled fault mode (e.g., slow response / HTTP 500 or process termination).
   - Writes real uvicorn/application logs to `live_lab_payment.log`.
3. **Process Supervisor (`backend/app/live_supervisor.py`)**:
   - Owns the exact `Popen` handle / PID of the Payment Worker and Order API.
   - Enforces a strict **allowlist** of supervised process names (`demo-order-api`, `demo-payment-worker`).
   - Can **only** start, stop, or restart those known supervised child processes—never arbitrary OS PIDs or shell commands.
   - Registers `atexit` and FastAPI lifespan shutdown hooks to terminate child processes cleanly on exit (Windows & Linux compatible).

---

## 2. Measured Telemetry vs. Simulated Telemetry

- The UI and `/api/state` will return a dedicated `live_lab` section **strictly separated** from `services` (the 6-node simulator), labeled **"Live Infrastructure Lab (Measured)"** vs. **"Cluster Topology (Simulated)"**.
- **Measured metrics** collected by `LiveLabMonitor` every 2 seconds:
  - Actual `GET http://127.0.0.1:8001/healthz` and `GET http://127.0.0.1:8002/healthz` HTTP status codes and response times (ms).
  - Real synthetic `POST /orders` probe transactions measuring end-to-end latency, HTTP 2xx success count, and HTTP 5xx / `ConnectError` / `ReadTimeout` failure counts.
  - Real log lines emitted by `order_api` and `payment_worker`.

---

## 3. Controlled Failure Injection & Safe Recovery

- **Controlled Failure Injection (Authorized Demo Worker Only):**
  1. **Worker Crash / Unavailability:** Supervisor terminates only its own `demo-payment-worker` child process (`proc.terminate()`).
  2. **Latency / Timeout Degradation:** Chaos controller sends an authenticated control call to `payment_worker` (or starts it with `--delay-ms 2500`) to simulate downstream timeouts.
  3. **Bad Config / 500 Error:** Chaos controller switches `payment_worker` into returning HTTP 500 on `/charge`.
- **Zero Label Leakage:** The chaos controller records the action in the audit log for operator visibility, **never** passing the fault name or label to `AnomalyDetector` or `GeminiInvestigator`.
- **Safe Recovery:**
  - `SafetyPolicyEngine` validates the proposed allowlisted `ActionType` (e.g. `restart_live_worker` or `reset_live_worker_config`).
  - `ProcessSupervisor` restarts only the known `demo-payment-worker` process and waits for socket readiness.
- **Independent Verification:**
  - After recovery, the verifier executes **fresh independent HTTP `GET /healthz` probes** on both `:8001` and `:8002` **plus** a real end-to-end `POST http://127.0.0.1:8001/orders` transaction check. Recovery is marked `RESOLVED` only if all independent HTTP checks return `200 OK` within SLA latency.

---

## 4. Observable-Only AI Diagnosis (Distinguishing Failure Modes)

Without seeing any injected fault label, `GeminiInvestigator` (and its fallback) will classify failures using **only observable evidence**:
- **Service Unavailability (Process Down):** `payment_worker` `/healthz` fails with `ConnectError` / connection refused, while `order_api` `/healthz` returns `200` and `/orders` returns `502/503` with `ConnectError` in logs.
- **Connection Failures (Network / Port Mismatch):** `order_api` logs `ConnectError` / `ConnectionRefusedError` to `:8002`, even if a process exists or port is misconfigured.
- **Timeouts / Slow Downstream:** `payment_worker` `/healthz` succeeds or responds slowly, while `POST /orders` fails with `ReadTimeout` or latency exceeds SLA threshold (`>1500ms`).
- **Configuration / Application 5xx Errors:** Both `/healthz` endpoints return `200 OK`, TCP connection succeeds quickly, but `POST /orders` returns HTTP `500` with application error logs from `payment_worker`.

---

## 5. Windows Compatibility & Linux/Cloud Run Strategy

- **Windows Development:** Uses `sys.executable` (the `.venv` Python) with `subprocess.Popen` and `CREATE_NEW_PROCESS_GROUP` / clean `terminate()` + `wait(timeout=3)` + `kill()` fallback—no POSIX-only signals (`SIGKILL`) or Docker-in-Docker required.
- **Linux & Google Cloud Run:** In a single Cloud Run container, `uvicorn` runs the main control plane on `$PORT` (`8080`), while `ProcessSupervisor` spawns `order_api` (`127.0.0.1:8001`) and `payment_worker` (`127.0.0.1:8002`) as loopback child processes inside the same container—requiring zero extra cloud services, zero Kubernetes complexity, and staying within the `512Mi` / `1 vCPU` Cloud Run tier.
