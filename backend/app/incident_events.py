from __future__ import annotations

import contextlib
from datetime import datetime, timezone
import json
import sqlite3
import threading
from typing import Any
import uuid


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class IncidentEventStore:
    """
    Persistent SQLite store for Live Infrastructure Lab incident records and chronological events.
    Powers the read-only Incident Time Machine across backend restarts.
    """

    MAX_INCIDENTS = 100
    MAX_EVENTS_PER_INCIDENT = 200

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self._lock = threading.Lock()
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
                CREATE TABLE IF NOT EXISTS live_incidents_archive (
                    incident_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    suspected_component TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    status TEXT NOT NULL,
                    lifecycle_state TEXT NOT NULL,
                    detected_at TEXT NOT NULL,
                    first_observed_failure_at TEXT NOT NULL,
                    resolved_at TEXT,
                    customer_impact TEXT NOT NULL,
                    provenance TEXT NOT NULL DEFAULT 'live_operational',
                    summary_json TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS incident_events (
                    event_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    seq_num INTEGER NOT NULL,
                    event_type TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    elapsed_ms REAL NOT NULL,
                    data_json TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_inc_events_inc_seq ON incident_events (incident_id, seq_num)"
            )
            conn.commit()

    def upsert_incident(
        self,
        incident_id: str,
        title: str,
        suspected_component: str,
        severity: str,
        status: str,
        lifecycle_state: str,
        detected_at: str,
        first_observed_failure_at: str,
        resolved_at: str | None,
        customer_impact: str,
        summary_data: dict[str, Any],
        provenance: str = "live_operational",
    ) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO live_incidents_archive (
                        incident_id, title, suspected_component, severity, status,
                        lifecycle_state, detected_at, first_observed_failure_at,
                        resolved_at, customer_impact, provenance, summary_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        incident_id,
                        title,
                        suspected_component,
                        severity,
                        status,
                        lifecycle_state,
                        detected_at,
                        first_observed_failure_at,
                        resolved_at,
                        customer_impact,
                        provenance,
                        json.dumps(summary_data),
                    ),
                )
                # Retention cap
                conn.execute(
                    """
                    DELETE FROM live_incidents_archive
                    WHERE incident_id NOT IN (
                        SELECT incident_id FROM live_incidents_archive
                        ORDER BY detected_at DESC LIMIT ?
                    )
                    """,
                    (self.MAX_INCIDENTS,),
                )
                conn.commit()

    def append_event(
        self,
        incident_id: str,
        event_type: str,
        data: dict[str, Any],
        first_observed_failure_at: str | None = None,
        timestamp: str | None = None,
    ) -> dict[str, Any]:
        ts = timestamp or _utc_now()
        elapsed_ms = 0.0
        if first_observed_failure_at:
            try:
                t0 = datetime.fromisoformat(first_observed_failure_at)
                t1 = datetime.fromisoformat(ts)
                elapsed_ms = round(max(0.0, (t1 - t0).total_seconds() * 1000.0), 2)
            except Exception:
                elapsed_ms = 0.0

        ev_id = f"EVT-{uuid.uuid4().hex[:8].upper()}"
        with self._lock:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT COALESCE(MAX(seq_num), 0) AS max_seq FROM incident_events WHERE incident_id = ?",
                    (incident_id,),
                ).fetchone()
                seq = int(row["max_seq"]) + 1
                if seq > self.MAX_EVENTS_PER_INCIDENT:
                    return {}
                conn.execute(
                    """
                    INSERT INTO incident_events (
                        event_id, incident_id, seq_num, event_type, timestamp, elapsed_ms, data_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (ev_id, incident_id, seq, event_type, ts, elapsed_ms, json.dumps(data)),
                )
                conn.commit()
        return {
            "event_id": ev_id,
            "incident_id": incident_id,
            "seq_num": seq,
            "event_type": event_type,
            "timestamp": ts,
            "elapsed_ms": elapsed_ms,
            "data": data,
        }

    def list_archived_incidents(self, limit: int = 30) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM live_incidents_archive ORDER BY detected_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            item["summary"] = json.loads(item.pop("summary_json", "{}"))
            out.append(item)
        return out

    def get_incident_replay(self, incident_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            inc_row = conn.execute(
                "SELECT * FROM live_incidents_archive WHERE incident_id = ?",
                (incident_id,),
            ).fetchone()
            if not inc_row:
                return None
            ev_rows = conn.execute(
                "SELECT * FROM incident_events WHERE incident_id = ? ORDER BY seq_num ASC",
                (incident_id,),
            ).fetchall()

        inc_dict = dict(inc_row)
        inc_dict["summary"] = json.loads(inc_dict.pop("summary_json", "{}"))
        events = []
        for er in ev_rows:
            ed = dict(er)
            ed["data"] = json.loads(ed.pop("data_json", "{}"))
            events.append(ed)

        return {
            "replay_mode": True,
            "read_only": True,
            "incident": inc_dict,
            "events": events,
            "total_events": len(events),
        }
