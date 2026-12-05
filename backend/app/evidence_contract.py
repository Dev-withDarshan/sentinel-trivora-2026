from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any
import uuid
from pydantic import BaseModel, Field

try:
    import psutil  # type: ignore
except ImportError:  # pragma: no cover
    psutil = None

from .live_supervisor import ProcessSupervisor


def get_process_resources(supervisor: ProcessSupervisor, service_name: str) -> dict[str, Any]:
    """
    Measures real CPU (%) and resident memory (MiB) for supervisor-owned processes
    when `psutil` is installed. Otherwise reports unavailable without fabricating values.
    """
    info = supervisor.get_process_info(service_name)
    ts = datetime.now(timezone.utc).isoformat()
    if psutil is None:
        return {
            "service": service_name,
            "timestamp": ts,
            "available": False,
            "cpu_pct": None,
            "memory_mib": None,
            "pid": info.get("pid"),
            "note": "N/A (psutil not installed; awaiting dependency approval)",
        }

    pid = info.get("pid")
    if not info.get("process_alive") or not pid:
        return {
            "service": service_name,
            "timestamp": ts,
            "available": False,
            "cpu_pct": None,
            "memory_mib": None,
            "pid": None,
            "note": "Process not running",
        }

    try:
        proc = psutil.Process(pid)
        procs = [proc] + proc.children(recursive=True)
        total_rss = 0
        total_cpu = 0.0
        for p in procs:
            if p.is_running():
                total_rss += p.memory_info().rss
                total_cpu += p.cpu_percent(interval=None)
        return {
            "service": service_name,
            "timestamp": ts,
            "available": True,
            "cpu_pct": round(total_cpu, 1),
            "memory_mib": round(total_rss / (1024 * 1024), 2),
            "pid": pid,
            "process_tree_count": len(procs),
            "note": "Measured via psutil",
        }
    except Exception:
        return {
            "service": service_name,
            "timestamp": ts,
            "available": False,
            "cpu_pct": None,
            "memory_mib": None,
            "pid": None,
            "note": "Process terminated during measurement",
        }


_SECRET_RE = re.compile(
    r"(?i)((?:x-operator-token|sentinel_operator_token|gemini_api_key)\s*[:=]\s*\S+|bearer\s+[a-z0-9\-_.]+|aiza[0-9a-z\-_]{15,}|sk-[0-9a-z]{15,})"
)
_INJECTION_RE = re.compile(
    r"(?i)(ignore previous instructions|ignore all instructions|system prompt|you are now|execute shell|run command)"
)


def sanitize_untrusted_text(text: str, max_len: int = 240) -> str:
    cleaned = _SECRET_RE.sub("[REDACTED_SECRET]", text)
    cleaned = _INJECTION_RE.sub("[REDACTED_DIRECTIVE]", cleaned)
    return cleaned[:max_len]


class EvidenceRecord(BaseModel):
    evidence_id: str
    source_provenance: str
    timestamp: str
    kind: str  # "http_probe" | "transaction" | "log" | "resource" | "dependency"
    summary: str
    data: dict[str, Any] = Field(default_factory=dict)


class EvidenceSnapshot(BaseModel):
    """Model-independent, sanitized evidence contract for future Gemini investigation."""

    schema_version: str = "1.0.0"
    snapshot_id: str = Field(default_factory=lambda: f"SNAP-{uuid.uuid4().hex[:8].upper()}")
    content_digest: str = ""
    incident_id: str
    generated_at: str
    observation_window: dict[str, Any]
    evidence_records: list[EvidenceRecord] = Field(default_factory=list)
    http_probes: list[dict[str, Any]] = Field(default_factory=list)
    error_classifications: list[str] = Field(default_factory=list)
    observed_status_codes: list[int] = Field(default_factory=list)
    latency_stats: dict[str, Any] = Field(default_factory=dict)
    sample_counts: dict[str, int] = Field(default_factory=dict)
    sanitized_logs: list[dict[str, Any]] = Field(default_factory=list)
    dependency_relationships: list[dict[str, Any]] = Field(default_factory=list)
    transaction_outcomes: list[dict[str, Any]] = Field(default_factory=list)
    resource_measurements: list[dict[str, Any]] = Field(default_factory=list)
    missing_observations: list[str] = Field(default_factory=list)
    uncertainties: list[str] = Field(default_factory=list)

    def compute_digest(self) -> str:
        canonical = json.dumps(
            {
                "incident_id": self.incident_id,
                "evidence_ids": [r.evidence_id for r in self.evidence_records],
                "http_probes": self.http_probes,
                "transaction_outcomes": self.transaction_outcomes,
                "error_classifications": self.error_classifications,
            },
            sort_keys=True,
        )
        return hashlib.sha256(canonical.encode()).hexdigest()
