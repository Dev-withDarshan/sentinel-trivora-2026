from __future__ import annotations

from datetime import datetime, timezone
import threading
from typing import Any

try:
    import psutil  # type: ignore
except ImportError:  # pragma: no cover
    psutil = None

from .live_supervisor import ProcessSupervisor

# Cache psutil.Process objects keyed by (pid, create_time) to:
# 1. Prevent PID-reuse misattribution
# 2. Preserve cpu_percent(interval=None) state across non-blocking monitoring ticks
_proc_cache: dict[tuple[int, float], Any] = {}
_cache_lock = threading.Lock()


def clear_resource_cache() -> None:
    with _cache_lock:
        _proc_cache.clear()


def get_process_resources(supervisor: ProcessSupervisor, service_name: str) -> dict[str, Any]:
    """
    Measures real CPU (%) and resident memory (MiB) for supervisor-owned processes
    and their verified descendants using `psutil`.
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
            "tree_pids": [],
            "note": "N/A (psutil not installed)",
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
            "tree_pids": [],
            "note": "Process not running",
        }

    try:
        root = psutil.Process(pid)
        root_ct = root.create_time()
        raw_tree = [root] + root.children(recursive=True)
    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
        return {
            "service": service_name,
            "timestamp": ts,
            "available": False,
            "cpu_pct": None,
            "memory_mib": None,
            "pid": None,
            "tree_pids": [],
            "note": "Process unavailable or terminated during inspection",
        }

    # Deduplicate by (pid, create_time) so no process is counted twice
    seen_keys: set[tuple[int, float]] = set()
    total_rss = 0
    total_cpu = 0.0
    any_primed = False
    tree_pids: list[int] = []

    with _cache_lock:
        # Prune stale entries not running anymore
        for key in list(_proc_cache.keys()):
            if not _proc_cache[key].is_running():
                _proc_cache.pop(key, None)

        for p in raw_tree:
            try:
                ct = p.create_time()
                key = (p.pid, ct)
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                tree_pids.append(p.pid)

                cached = _proc_cache.get(key)
                if cached is None:
                    # Prime first CPU sample non-blockingly; delta available on next tick
                    p.cpu_percent(interval=None)
                    _proc_cache[key] = p
                else:
                    total_cpu += cached.cpu_percent(interval=None)
                    any_primed = True

                total_rss += p.memory_info().rss
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue

    if not tree_pids:
        return {
            "service": service_name,
            "timestamp": ts,
            "available": False,
            "cpu_pct": None,
            "memory_mib": None,
            "pid": None,
            "tree_pids": [],
            "note": "No accessible processes in owned tree",
        }

    cpu_val = round(total_cpu, 1) if any_primed else None
    mem_mib = round(total_rss / (1024 * 1024), 2)
    return {
        "service": service_name,
        "timestamp": ts,
        "available": True,
        "cpu_pct": cpu_val,
        "memory_mib": mem_mib,
        "pid": pid,
        "tree_pids": tree_pids,
        "process_tree_count": len(tree_pids),
        "note": (
            f"Measured via psutil (tree_pids={tree_pids})"
            if cpu_val is not None
            else f"Memory measured via psutil; priming first CPU delta (tree_pids={tree_pids})"
        ),
    }
