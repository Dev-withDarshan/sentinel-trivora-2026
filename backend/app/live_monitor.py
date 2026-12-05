from __future__ import annotations

import asyncio
from collections import deque
from datetime import datetime, timezone
import time
from typing import Any

import httpx

from .live_supervisor import ProcessSupervisor


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class LiveLabMonitor:
    """
    Independent HTTP probe monitor & recovery verifier for the Live Infrastructure Lab.
    Uses monotonic clocks and real HTTP requests; never fabricates CPU/memory values.
    """

    OBSERVATION_WINDOW_PROBES = 30

    def __init__(self, supervisor: ProcessSupervisor) -> None:
        self.supervisor = supervisor
        self._probe_history: dict[str, deque[dict[str, Any]]] = {
            "demo-order-api": deque(maxlen=self.OBSERVATION_WINDOW_PROBES),
            "demo-payment-worker": deque(maxlen=self.OBSERVATION_WINDOW_PROBES),
        }
        self._probe_counts: dict[str, dict[str, int]] = {
            "demo-order-api": {"success": 0, "failed": 0},
            "demo-payment-worker": {"success": 0, "failed": 0},
        }
        self._tx_counts = {"success": 0, "failed": 0}
        self._tx_history: deque[dict[str, Any]] = deque(maxlen=25)
        self._last_verification: dict[str, Any] | None = None
        self._client: httpx.AsyncClient | None = None

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                trust_env=False,
                timeout=httpx.Timeout(timeout=5.0, connect=1.5),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def probe_service(self, name: str) -> dict[str, Any]:
        info = self.supervisor.get_process_info(name)
        url = f"{info['url']}/healthz"
        ts = _utc_now()
        t0 = time.perf_counter()
        client = self._get_client()
        probe_timeout = httpx.Timeout(timeout=2.0, connect=1.0)

        try:
            resp = await client.get(url, timeout=probe_timeout)
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            ok = resp.status_code == 200
            result = {
                "timestamp": ts,
                "http_status": resp.status_code,
                "latency_ms": latency_ms,
                "ok": ok,
                "error_class": "ok" if ok else "http_error",
            }
        except (httpx.ConnectError, httpx.ConnectTimeout):
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            result = {
                "timestamp": ts,
                "http_status": None,
                "latency_ms": latency_ms,
                "ok": False,
                "error_class": "connect_error",
            }
        except httpx.TimeoutException:
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            result = {
                "timestamp": ts,
                "http_status": None,
                "latency_ms": latency_ms,
                "ok": False,
                "error_class": "timeout",
            }

        # Only count probes once a service has ever been started, or if probes fail after start
        if info["process_alive"] or len(self._probe_history[name]) > 0:
            self._probe_history[name].append(result)
            if result["ok"]:
                self._probe_counts[name]["success"] += 1
            else:
                self._probe_counts[name]["failed"] += 1

        return result

    async def probe_all(self) -> dict[str, dict[str, Any]]:
        ord_res, pay_res = await asyncio.gather(
            self.probe_service("demo-order-api"),
            self.probe_service("demo-payment-worker"),
        )
        return {"demo-order-api": ord_res, "demo-payment-worker": pay_res}

    async def execute_synthetic_order(
        self, item: str = "cloud-compute-unit", amount_usd: float = 25.0
    ) -> dict[str, Any]:
        order_info = self.supervisor.get_process_info("demo-order-api")
        url = f"{order_info['url']}/orders"
        ts = _utc_now()
        t0 = time.perf_counter()

        client = self._get_client()
        order_timeout = httpx.Timeout(timeout=5.0, connect=1.5)
        try:
            resp = await client.post(
                url,
                json={"item": item, "amount_usd": amount_usd},
                timeout=order_timeout,
            )
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            body = resp.json()
            ok = resp.status_code == 200
            record = {
                "timestamp": ts,
                "ok": ok,
                "http_status": resp.status_code,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": body,
                "error_class": "ok" if ok else body.get("detail", {}).get("error", "http_error"),
            }
        except httpx.TimeoutException:
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            record = {
                "timestamp": ts,
                "ok": False,
                "http_status": None,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": {"error": "order_api_timeout"},
                "error_class": "timeout",
            }
        except httpx.ConnectError:
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            record = {
                "timestamp": ts,
                "ok": False,
                "http_status": None,
                "duration_ms": duration_ms,
                "item": item,
                "amount_usd": amount_usd,
                "body": {"error": "order_api_unreachable"},
                "error_class": "connect_error",
            }

        if record["ok"]:
            self._tx_counts["success"] += 1
        else:
            self._tx_counts["failed"] += 1
        self._tx_history.append(record)
        return record

    async def verify_recovery(
        self, consecutive_required: int = 3, timeout_seconds: float = 10.0
    ) -> dict[str, Any]:
        """
        Independent recovery verification:
        Requires `consecutive_required` consecutive cycles where:
        1. Fresh Payment Worker GET /healthz == 200
        2. Fresh Order API GET /healthz == 200
        3. Fresh real synthetic POST /orders == 200
        """
        started_at = _utc_now()
        deadline = time.monotonic() + timeout_seconds
        consecutive_ok = 0
        checks: list[dict[str, Any]] = []

        while time.monotonic() < deadline and consecutive_ok < consecutive_required:
            pay_probe = await self.probe_service("demo-payment-worker")
            ord_probe = await self.probe_service("demo-order-api")
            tx_res = await self.execute_synthetic_order(item="recovery-probe-order", amount_usd=1.0)

            cycle_ok = bool(pay_probe["ok"] and ord_probe["ok"] and tx_res["ok"])
            checks.append(
                {
                    "timestamp": _utc_now(),
                    "cycle_ok": cycle_ok,
                    "payment_health_status": pay_probe["http_status"],
                    "payment_latency_ms": pay_probe["latency_ms"],
                    "order_health_status": ord_probe["http_status"],
                    "order_latency_ms": ord_probe["latency_ms"],
                    "transaction_status": tx_res["http_status"],
                    "transaction_duration_ms": tx_res["duration_ms"],
                    "correlation_id": (
                        tx_res.get("body", {}).get("correlation_id")
                        if isinstance(tx_res.get("body"), dict)
                        else None
                    ),
                }
            )
            if cycle_ok:
                consecutive_ok += 1
            else:
                consecutive_ok = 0

            if consecutive_ok < consecutive_required and time.monotonic() < deadline:
                await asyncio.sleep(0.4)

        verified = consecutive_ok >= consecutive_required
        report = {
            "verified": verified,
            "consecutive_passed": consecutive_ok,
            "consecutive_required": consecutive_required,
            "started_at": started_at,
            "completed_at": _utc_now(),
            "checks": checks,
            "summary": (
                f"Recovery independently verified ({consecutive_ok}/{consecutive_required} consecutive full-stack HTTP + transaction checks passed)."
                if verified
                else f"Recovery verification FAILED ({consecutive_ok}/{consecutive_required} consecutive checks passed within {timeout_seconds}s)."
            ),
        }
        self._last_verification = report
        return report

    def get_snapshot(self) -> dict[str, Any]:
        services_out: list[dict[str, Any]] = []
        for name in ("demo-order-api", "demo-payment-worker"):
            info = self.supervisor.get_process_info(name)
            hist = list(self._probe_history[name])
            latest = hist[-1] if hist else None
            avail_pct = (
                round((sum(1 for h in hist if h["ok"]) / len(hist)) * 100.0, 1)
                if hist
                else None
            )
            services_out.append(
                {
                    **info,
                    "readiness_ok": latest["ok"] if latest else False,
                    "http_status": latest["http_status"] if latest else None,
                    "latency_ms": latest["latency_ms"] if latest else None,
                    "error_class": latest["error_class"] if latest else "not_probed",
                    "last_probe_at": latest["timestamp"] if latest else None,
                    "availability_pct": avail_pct,
                    "observation_window_size": len(hist),
                    "probe_success_count": self._probe_counts[name]["success"],
                    "probe_failed_count": self._probe_counts[name]["failed"],
                    "cpu_pct": None,
                    "memory_pct": None,
                    "metrics_note": "CPU/Memory unavailable (not measured in local subprocess mode)",
                }
            )

        last_tx = self._tx_history[-1] if self._tx_history else None
        tx_avail = bool(last_tx["ok"]) if last_tx else services_out[0]["readiness_ok"] and services_out[1]["readiness_ok"]

        return {
            "services": services_out,
            "transaction_availability": tx_avail,
            "transaction_counts": dict(self._tx_counts),
            "recent_transactions": list(self._tx_history)[-10:][::-1],
            "logs": self.supervisor.get_logs(limit=40),
            "last_verification": self._last_verification,
        }
