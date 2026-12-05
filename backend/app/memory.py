from __future__ import annotations

import contextlib
import json
import sqlite3
import uuid
from typing import Any

from .models import AuditEntry, Incident, utc_now


class IncidentMemoryStore:
    """SQLite-backed operational knowledge base & immutable audit log."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self._init_db()

    @contextlib.contextmanager
    def _connect(self):
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS incident_memory (
                    id TEXT PRIMARY KEY,
                    service_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    anomaly_signals TEXT NOT NULL,
                    root_cause TEXT NOT NULL,
                    action_taken TEXT NOT NULL,
                    outcome TEXT NOT NULL,
                    mttr_seconds REAL NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_log (
                    id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    incident_id TEXT,
                    actor TEXT NOT NULL,
                    action TEXT NOT NULL,
                    target TEXT NOT NULL,
                    outcome TEXT NOT NULL,
                    details TEXT NOT NULL
                )
                """
            )
            conn.commit()
            self._seed_initial_memory(conn)

    def _seed_initial_memory(self, conn: sqlite3.Connection) -> None:
        count = conn.execute("SELECT COUNT(*) FROM incident_memory").fetchone()[0]
        if count > 0:
            return
        seeds = [
            (
                "mem-seed-1",
                "payment-worker",
                "Memory leak in payment-worker PDF receipt buffer",
                "high",
                json.dumps(["memory_pct > 85", "latency_ms > 250"]),
                "Unbounded heap buffer growth in payment-worker worker pool",
                "restart_service",
                "resolved",
                14.2,
                "2026-12-01T10:15:00+00:00",
            ),
            (
                "mem-seed-2",
                "api-gateway",
                "Flash traffic surge saturating api-gateway workers",
                "high",
                json.dumps(["rps > 400", "cpu_pct > 85", "latency_ms > 200"]),
                "Sudden burst in inbound checkout requests exceeding replica capacity",
                "scale_workers",
                "resolved",
                9.5,
                "2026-12-02T14:30:00+00:00",
            ),
            (
                "mem-seed-3",
                "checkout-service",
                "5xx regression after canary deployment",
                "critical",
                json.dumps(["error_rate_pct > 15", "http_500_spike"]),
                "Null pointer regression in v2.4.1 checkout tax calculator",
                "rollback_deployment",
                "resolved",
                18.0,
                "2026-12-03T08:45:00+00:00",
            ),
        ]
        conn.executemany(
            """
            INSERT INTO incident_memory (
                id, service_id, title, severity, anomaly_signals,
                root_cause, action_taken, outcome, mttr_seconds, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            seeds,
        )
        conn.commit()

    def record_incident_resolution(self, incident: Incident, mttr_seconds: float) -> None:
        root_cause = incident.diagnosis.root_cause if incident.diagnosis else incident.title
        action_taken = (
            incident.selected_action.action_type.value if incident.selected_action else "manual"
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO incident_memory (
                    id, service_id, title, severity, anomaly_signals,
                    root_cause, action_taken, outcome, mttr_seconds, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    incident.id,
                    incident.service_id,
                    incident.title,
                    incident.severity,
                    json.dumps(incident.anomaly_signals),
                    root_cause,
                    action_taken,
                    incident.status.value,
                    round(mttr_seconds, 2),
                    incident.created_at,
                ),
            )
            conn.commit()

    def find_similar(self, service_id: str, signals: list[str], limit: int = 3) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM incident_memory WHERE service_id = ? ORDER BY created_at DESC LIMIT ?",
                (service_id, limit),
            ).fetchall()
            if not rows:
                rows = conn.execute(
                    "SELECT * FROM incident_memory ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        results: list[dict[str, Any]] = []
        for r in rows:
            results.append(
                {
                    "id": r["id"],
                    "service_id": r["service_id"],
                    "title": r["title"],
                    "root_cause": r["root_cause"],
                    "action_taken": r["action_taken"],
                    "outcome": r["outcome"],
                    "mttr_seconds": r["mttr_seconds"],
                }
            )
        return results

    def add_audit(
        self,
        actor: str,
        action: str,
        target: str,
        outcome: str,
        details: str,
        incident_id: str | None = None,
    ) -> AuditEntry:
        entry = AuditEntry(
            id=f"aud-{uuid.uuid4().hex[:8]}",
            timestamp=utc_now(),
            incident_id=incident_id,
            actor=actor,
            action=action,
            target=target,
            outcome=outcome,
            details=details,
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO audit_log (id, timestamp, incident_id, actor, action, target, outcome, details)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry.id,
                    entry.timestamp,
                    entry.incident_id,
                    entry.actor,
                    entry.action,
                    entry.target,
                    entry.outcome,
                    entry.details,
                ),
            )
            conn.commit()
        return entry

    def list_audits(self, limit: int = 50) -> list[AuditEntry]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT ?", (limit,)
            ).fetchall()
        return [
            AuditEntry(
                id=r["id"],
                timestamp=r["timestamp"],
                incident_id=r["incident_id"],
                actor=r["actor"],
                action=r["action"],
                target=r["target"],
                outcome=r["outcome"],
                details=r["details"],
            )
            for r in rows
        ]

    def list_memory(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM incident_memory ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [dict(r) for r in rows]
