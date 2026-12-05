from __future__ import annotations

import random
import uuid
from collections import deque

from .models import (
    ActionType,
    ChaosType,
    LogEntry,
    ServiceMetricPoint,
    ServiceNode,
    ServiceStatus,
    utc_now,
)


class ClusterSimulator:
    """Simulates a realistic 6-service cloud topology with live telemetry, logs, faults, and recovery."""

    def __init__(self) -> None:
        self.services: dict[str, ServiceNode] = self._build_topology()
        self.logs: deque[LogEntry] = deque(maxlen=250)
        self._fault_ticks: dict[str, int] = {}
        self._seed_initial_history()

    def _build_topology(self) -> dict[str, ServiceNode]:
        nodes = [
            ServiceNode(
                id="api-gateway",
                name="API Gateway",
                tier="edge",
                cpu_pct=24.0,
                memory_pct=34.0,
                latency_ms=18.0,
                error_rate_pct=0.1,
                rps=210.0,
                replicas=3,
                version="v3.1.0",
                previous_version="v3.0.9",
                dependencies=["auth-service", "checkout-service"],
            ),
            ServiceNode(
                id="auth-service",
                name="Auth Service",
                tier="core",
                cpu_pct=19.0,
                memory_pct=41.0,
                latency_ms=22.0,
                error_rate_pct=0.05,
                rps=160.0,
                replicas=2,
                version="v2.8.0",
                previous_version="v2.7.4",
                dependencies=["cache-redis", "inventory-db"],
            ),
            ServiceNode(
                id="checkout-service",
                name="Checkout Service",
                tier="core",
                cpu_pct=28.0,
                memory_pct=45.0,
                latency_ms=35.0,
                error_rate_pct=0.2,
                rps=95.0,
                replicas=2,
                version="v2.4.1",
                previous_version="v2.4.0",
                dependencies=["payment-worker", "inventory-db", "cache-redis"],
            ),
            ServiceNode(
                id="payment-worker",
                name="Payment Worker",
                tier="worker",
                cpu_pct=21.0,
                memory_pct=42.0,
                latency_ms=48.0,
                error_rate_pct=0.1,
                rps=45.0,
                replicas=2,
                version="v1.9.2",
                previous_version="v1.9.1",
                dependencies=["inventory-db"],
            ),
            ServiceNode(
                id="cache-redis",
                name="Redis Cache",
                tier="data",
                cpu_pct=14.0,
                memory_pct=52.0,
                latency_ms=4.0,
                error_rate_pct=0.0,
                rps=420.0,
                replicas=2,
                version="7.2.4",
                previous_version="7.2.3",
                dependencies=[],
            ),
            ServiceNode(
                id="inventory-db",
                name="Inventory PostgreSQL",
                tier="data",
                cpu_pct=31.0,
                memory_pct=58.0,
                latency_ms=14.0,
                error_rate_pct=0.02,
                rps=180.0,
                replicas=1,
                version="16.2",
                previous_version="16.1",
                dependencies=[],
            ),
        ]
        return {n.id: n for n in nodes}

    def _seed_initial_history(self) -> None:
        for _ in range(15):
            self.tick()

    def emit_log(self, service_id: str, level: str, message: str) -> LogEntry:
        entry = LogEntry(
            id=f"log-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now(),
            service_id=service_id,
            level=level,
            message=message,
            trace_id=f"tr-{uuid.uuid4().hex[:10]}",
        )
        self.logs.append(entry)
        return entry

    def inject_chaos(self, chaos_type: ChaosType, target_service: str | None = None) -> tuple[str, str]:
        mapping = {
            ChaosType.MEMORY_LEAK: ("payment-worker", "Unbounded heap allocation in PDF receipt worker"),
            ChaosType.DB_POOL_EXHAUSTION: ("inventory-db", "Connection pool exhausted (max_connections=100)"),
            ChaosType.BAD_DEPLOYMENT: ("checkout-service", "Canary v2.4.1 throwing NullPointerException in tax_calc"),
            ChaosType.TRAFFIC_SPIKE: ("api-gateway", "Sudden 4.5x flash-sale traffic surge"),
            ChaosType.AUTH_LATENCY: ("auth-service", "JWKS token verification timeout & cache miss storm"),
        }
        default_svc, desc = mapping[chaos_type]
        svc_id = target_service if target_service in self.services else default_svc
        svc = self.services[svc_id]
        svc.active_fault = chaos_type.value
        self._fault_ticks[svc_id] = 0
        if chaos_type == ChaosType.BAD_DEPLOYMENT:
            svc.version = "v2.4.2-canary"
        self.emit_log(svc_id, "WARN", f"[CHAOS_INJECTED] {chaos_type.value}: {desc}")
        return svc_id, desc

    def reset_all(self) -> None:
        fresh = self._build_topology()
        for sid, node in fresh.items():
            old_hist = self.services[sid].history[-10:]
            node.history = old_hist
            self.services[sid] = node
        self._fault_ticks.clear()
        self.emit_log("api-gateway", "INFO", "Cluster reset to nominal baseline state")

    def apply_recovery(self, service_id: str, action_type: ActionType) -> str:
        if service_id not in self.services:
            return f"Unknown service {service_id}"
        svc = self.services[service_id]
        svc.status = ServiceStatus.RECOVERING

        if action_type == ActionType.SCALE_WORKERS:
            svc.replicas = min(svc.replicas + 2, 8)
            svc.active_fault = None
            svc.cpu_pct = max(18.0, svc.cpu_pct * 0.45)
            svc.latency_ms = max(16.0, svc.latency_ms * 0.35)
            svc.error_rate_pct = 0.2
            svc.health_check_ok = True
            self.emit_log(service_id, "INFO", f"Scaled replicas to {svc.replicas}; load rebalanced")
            return f"Scaled {service_id} to {svc.replicas} replicas"

        if action_type == ActionType.RESTART_SERVICE:
            svc.active_fault = None
            svc.memory_pct = 36.0
            svc.cpu_pct = 20.0
            svc.latency_ms = 24.0
            svc.error_rate_pct = 0.1
            svc.health_check_ok = True
            self.emit_log(service_id, "INFO", f"Graceful rolling restart completed on {service_id}; heap cleared")
            return f"Restarted {service_id} and cleared heap memory"

        if action_type == ActionType.ROLLBACK_DEPLOYMENT:
            svc.active_fault = None
            svc.version = svc.previous_version
            svc.error_rate_pct = 0.15
            svc.latency_ms = 28.0
            svc.cpu_pct = 24.0
            svc.health_check_ok = True
            self.emit_log(service_id, "INFO", f"Rolled back {service_id} to stable {svc.version}")
            return f"Rolled back {service_id} to {svc.version}"

        if action_type == ActionType.RESET_DB_POOL:
            svc.active_fault = None
            svc.cpu_pct = 29.0
            svc.latency_ms = 15.0
            svc.error_rate_pct = 0.05
            svc.health_check_ok = True
            self.emit_log(service_id, "INFO", "Terminated idle DB connections and reset PgBouncer pool")
            return f"Reset database connection pool on {service_id}"

        if action_type == ActionType.FLUSH_CACHE:
            svc.active_fault = None
            svc.latency_ms = max(12.0, svc.latency_ms * 0.4)
            svc.error_rate_pct = 0.1
            svc.health_check_ok = True
            self.emit_log(service_id, "INFO", f"Flushed stale cache keys and re-warmed {service_id}")
            return f"Flushed stale cache and restored hit ratio for {service_id}"

        if action_type == ActionType.ENABLE_CIRCUIT_BREAKER:
            svc.circuit_breaker_open = True
            svc.error_rate_pct = max(0.5, svc.error_rate_pct * 0.3)
            svc.latency_ms = max(22.0, svc.latency_ms * 0.4)
            self.emit_log(service_id, "WARN", f"Circuit breaker enabled on {service_id} to shed failing upstream calls")
            return f"Enabled circuit breaker on {service_id}"

        return f"Executed {action_type.value} on {service_id}"

    def tick(self) -> None:
        now = utc_now()
        # First update baseline & active faults on each service
        for sid, svc in self.services.items():
            if svc.active_fault:
                self._fault_ticks[sid] = self._fault_ticks.get(sid, 0) + 1
                t = self._fault_ticks[sid]
                self._apply_fault_progression(svc, t)
            else:
                self._relax_to_baseline(svc)

        # Propagate downstream degradation along dependencies
        for sid, svc in self.services.items():
            if svc.active_fault or svc.circuit_breaker_open:
                continue
            for dep_id in svc.dependencies:
                dep = self.services.get(dep_id)
                if not dep:
                    continue
                if dep.status in (ServiceStatus.DEGRADED, ServiceStatus.CRITICAL):
                    svc.latency_ms = round(min(1800.0, svc.latency_ms + dep.latency_ms * 0.35), 1)
                    svc.error_rate_pct = round(min(45.0, svc.error_rate_pct + dep.error_rate_pct * 0.28), 2)
                    if random.random() < 0.35:
                        self.emit_log(
                            sid,
                            "WARN",
                            f"Upstream dependency {dep_id} slow/failing (lat={dep.latency_ms:.0f}ms, err={dep.error_rate_pct:.1f}%)",
                        )

        # Classify status & record history
        for sid, svc in self.services.items():
            if not svc.health_check_ok or svc.error_rate_pct >= 12.0 or svc.latency_ms >= 450.0 or svc.memory_pct >= 92.0:
                svc.status = ServiceStatus.CRITICAL
                svc.uptime_pct = round(max(91.0, svc.uptime_pct - 0.08), 2)
            elif svc.error_rate_pct >= 3.0 or svc.latency_ms >= 150.0 or svc.cpu_pct >= 80.0 or svc.memory_pct >= 80.0:
                svc.status = ServiceStatus.DEGRADED
                svc.uptime_pct = round(max(95.0, svc.uptime_pct - 0.02), 2)
            else:
                svc.status = ServiceStatus.HEALTHY
                svc.uptime_pct = round(min(99.99, svc.uptime_pct + 0.005), 2)

            point = ServiceMetricPoint(
                timestamp=now,
                cpu_pct=round(svc.cpu_pct, 1),
                memory_pct=round(svc.memory_pct, 1),
                latency_ms=round(svc.latency_ms, 1),
                error_rate_pct=round(svc.error_rate_pct, 2),
                rps=round(svc.rps, 1),
            )
            svc.history.append(point)
            if len(svc.history) > 60:
                svc.history = svc.history[-60:]

        # Periodic healthy INFO log so log stream feels alive
        if random.random() < 0.45:
            healthy_svcs = [s.id for s in self.services.values() if s.status == ServiceStatus.HEALTHY]
            if healthy_svcs:
                pick = random.choice(healthy_svcs)
                s = self.services[pick]
                self.emit_log(
                    pick,
                    "INFO",
                    f"GET /healthz 200 OK lat={s.latency_ms:.1f}ms cpu={s.cpu_pct:.1f}% mem={s.memory_pct:.1f}%",
                )

    def _relax_to_baseline(self, svc: ServiceNode) -> None:
        base_cpu = {"api-gateway": 24.0, "auth-service": 19.0, "checkout-service": 28.0, "payment-worker": 21.0, "cache-redis": 14.0, "inventory-db": 31.0}[svc.id]
        base_mem = {"api-gateway": 34.0, "auth-service": 41.0, "checkout-service": 45.0, "payment-worker": 42.0, "cache-redis": 52.0, "inventory-db": 58.0}[svc.id]
        base_lat = {"api-gateway": 18.0, "auth-service": 22.0, "checkout-service": 35.0, "payment-worker": 48.0, "cache-redis": 4.0, "inventory-db": 14.0}[svc.id]
        base_rps = {"api-gateway": 210.0, "auth-service": 160.0, "checkout-service": 95.0, "payment-worker": 45.0, "cache-redis": 420.0, "inventory-db": 180.0}[svc.id]

        svc.cpu_pct = round(svc.cpu_pct * 0.7 + (base_cpu + random.uniform(-2.5, 2.5)) * 0.3, 1)
        svc.memory_pct = round(svc.memory_pct * 0.7 + (base_mem + random.uniform(-1.5, 1.5)) * 0.3, 1)
        svc.latency_ms = round(svc.latency_ms * 0.65 + (base_lat + random.uniform(-3.0, 4.0)) * 0.35, 1)
        svc.error_rate_pct = round(max(0.0, svc.error_rate_pct * 0.6 + random.uniform(0.0, 0.25) * 0.4), 2)
        svc.rps = round(svc.rps * 0.7 + (base_rps + random.uniform(-12.0, 12.0)) * 0.3, 1)
        svc.health_check_ok = True

    def _apply_fault_progression(self, svc: ServiceNode, t: int) -> None:
        fault = svc.active_fault
        if fault == ChaosType.MEMORY_LEAK.value:
            svc.memory_pct = round(min(98.5, svc.memory_pct + random.uniform(4.5, 7.5)), 1)
            svc.cpu_pct = round(min(88.0, svc.cpu_pct + random.uniform(2.0, 4.5)), 1)
            svc.latency_ms = round(min(680.0, svc.latency_ms + random.uniform(22.0, 45.0)), 1)
            if svc.memory_pct > 85:
                svc.error_rate_pct = round(min(22.0, svc.error_rate_pct + 2.8), 2)
                self.emit_log(svc.id, "ERROR", f"GC pause exceeded 420ms; heap={svc.memory_pct:.1f}% OOM risk imminent")
            else:
                self.emit_log(svc.id, "WARN", f"Heap allocation rising steadily: memory={svc.memory_pct:.1f}%")

        elif fault == ChaosType.DB_POOL_EXHAUSTION.value:
            svc.cpu_pct = round(min(92.0, svc.cpu_pct + random.uniform(8.0, 14.0)), 1)
            svc.latency_ms = round(min(920.0, svc.latency_ms + random.uniform(90.0, 160.0)), 1)
            svc.error_rate_pct = round(min(32.0, svc.error_rate_pct + random.uniform(4.0, 7.5)), 2)
            svc.health_check_ok = t < 3
            self.emit_log(svc.id, "CRITICAL", "FATAL: remaining connection slots are reserved for superuser (pool 100/100)")

        elif fault == ChaosType.BAD_DEPLOYMENT.value:
            svc.error_rate_pct = round(min(38.0, svc.error_rate_pct + random.uniform(6.0, 11.0)), 2)
            svc.latency_ms = round(min(480.0, svc.latency_ms + random.uniform(35.0, 70.0)), 1)
            svc.cpu_pct = round(min(79.0, svc.cpu_pct + random.uniform(3.0, 6.0)), 1)
            self.emit_log(
                svc.id,
                "ERROR",
                f"HTTP 500 NullPointerException in {svc.version} calculate_tax() at checkout.py:142",
            )

        elif fault == ChaosType.TRAFFIC_SPIKE.value:
            svc.rps = round(min(980.0, svc.rps + random.uniform(110.0, 180.0)), 1)
            svc.cpu_pct = round(min(96.0, svc.cpu_pct + random.uniform(12.0, 18.0)), 1)
            svc.latency_ms = round(min(540.0, svc.latency_ms + random.uniform(55.0, 95.0)), 1)
            svc.error_rate_pct = round(min(14.0, svc.error_rate_pct + random.uniform(1.5, 3.0)), 2)
            self.emit_log(svc.id, "WARN", f"Worker queue depth critical: rps={svc.rps:.0f}, cpu={svc.cpu_pct:.1f}%")

        elif fault == ChaosType.AUTH_LATENCY.value:
            svc.latency_ms = round(min(620.0, svc.latency_ms + random.uniform(65.0, 110.0)), 1)
            svc.error_rate_pct = round(min(18.0, svc.error_rate_pct + random.uniform(2.5, 4.5)), 2)
            svc.cpu_pct = round(min(84.0, svc.cpu_pct + random.uniform(5.0, 9.0)), 1)
            self.emit_log(svc.id, "ERROR", "Redis token cache miss storm; fallback JWKS verification taking >450ms")

    def get_recent_logs(self, service_id: str | None = None, limit: int = 40) -> list[LogEntry]:
        items = list(self.logs)
        if service_id:
            items = [l for l in items if l.service_id == service_id]
        return items[-limit:][::-1]
