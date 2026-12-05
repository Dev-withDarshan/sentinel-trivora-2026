from __future__ import annotations

import math
import uuid

from .models import PredictiveWarning, ServiceNode, ServiceStatus, utc_now


class AnomalyDetector:
    """Statistical + threshold anomaly detector with predictive trend warnings."""

    def detect_anomalies(self, services: dict[str, ServiceNode]) -> list[tuple[str, str, list[str]]]:
        """Returns list of (service_id, severity, signals) for anomalous services."""
        anomalies: list[tuple[str, str, list[str]]] = []

        for sid, svc in services.items():
            signals: list[str] = []

            if not svc.health_check_ok:
                signals.append("health_check_failed")
            if svc.error_rate_pct >= 3.0:
                signals.append(f"error_rate={svc.error_rate_pct:.1f}%")
            if svc.latency_ms >= 160.0:
                signals.append(f"latency={svc.latency_ms:.0f}ms")
            if svc.cpu_pct >= 82.0:
                signals.append(f"cpu={svc.cpu_pct:.1f}%")
            if svc.memory_pct >= 82.0:
                signals.append(f"memory={svc.memory_pct:.1f}%")

            # Statistical Z-score check on latency over recent baseline
            if len(svc.history) >= 8:
                baseline = [p.latency_ms for p in svc.history[-10:-1]]
                mean = sum(baseline) / len(baseline)
                var = sum((x - mean) ** 2 for x in baseline) / len(baseline)
                std = math.sqrt(var)
                if std > 1.0 and (svc.latency_ms - mean) / std > 3.0 and svc.latency_ms > 90.0:
                    sig = f"latency_zscore={(svc.latency_ms - mean) / std:.1f}σ"
                    if sig not in signals:
                        signals.append(sig)

            if signals:
                severity = (
                    "critical"
                    if svc.status == ServiceStatus.CRITICAL or not svc.health_check_ok or svc.error_rate_pct >= 12.0
                    else "high"
                    if len(signals) >= 2 or svc.latency_ms >= 300.0
                    else "medium"
                )
                anomalies.append((sid, severity, signals))

        return anomalies

    def detect_predictive_warnings(self, services: dict[str, ServiceNode]) -> list[PredictiveWarning]:
        """Detects upward trends before a hard critical threshold is breached."""
        warnings: list[PredictiveWarning] = []
        now = utc_now()

        for sid, svc in services.items():
            if len(svc.history) < 5:
                continue
            recent = svc.history[-5:]
            mem_deltas = [recent[i].memory_pct - recent[i - 1].memory_pct for i in range(1, len(recent))]
            avg_mem_slope_per_tick = sum(mem_deltas) / len(mem_deltas)

            if avg_mem_slope_per_tick >= 2.0 and 55.0 <= svc.memory_pct < 92.0:
                ticks_to_95 = max(1.0, (95.0 - svc.memory_pct) / avg_mem_slope_per_tick)
                mins = round((ticks_to_95 * 1.5) / 60.0, 1)
                warnings.append(
                    PredictiveWarning(
                        id=f"pred-{sid}-mem",
                        service_id=sid,
                        metric="memory_pct",
                        current_value=svc.memory_pct,
                        slope_per_min=round(avg_mem_slope_per_tick * 40.0, 1),
                        projected_breach_minutes=max(0.2, mins),
                        message=f"Memory leak trend on {sid}: {svc.memory_pct:.1f}% (+{avg_mem_slope_per_tick:.1f}%/tick), OOM projected in ~{max(0.2, mins)}m",
                        timestamp=now,
                    )
                )

            lat_deltas = [recent[i].latency_ms - recent[i - 1].latency_ms for i in range(1, len(recent))]
            avg_lat_slope = sum(lat_deltas) / len(lat_deltas)
            if avg_lat_slope >= 18.0 and 90.0 <= svc.latency_ms < 450.0:
                ticks_to_500 = max(1.0, (500.0 - svc.latency_ms) / avg_lat_slope)
                mins = round((ticks_to_500 * 1.5) / 60.0, 1)
                warnings.append(
                    PredictiveWarning(
                        id=f"pred-{sid}-lat-{uuid.uuid4().hex[:4]}",
                        service_id=sid,
                        metric="latency_ms",
                        current_value=svc.latency_ms,
                        slope_per_min=round(avg_lat_slope * 40.0, 1),
                        projected_breach_minutes=max(0.2, mins),
                        message=f"Latency creep on {sid}: {svc.latency_ms:.0f}ms, SLA breach (>500ms) projected in ~{max(0.2, mins)}m",
                        timestamp=now,
                    )
                )

        return warnings
