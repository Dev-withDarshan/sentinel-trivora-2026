from __future__ import annotations

import asyncio
import atexit
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time
from typing import Any

import psutil

BACKEND_DIR = Path(__file__).resolve().parent.parent
ALLOWED_SERVICES = ("demo-order-api", "demo-payment-worker")


class PortInUseError(RuntimeError):
    """Raised when a target port is already occupied by an unrelated process."""


class UnknownServiceError(ValueError):
    """Raised when an unallowlisted service name is requested."""


@dataclass
class ManagedProcess:
    name: str
    port: int
    process: subprocess.Popen[str]
    started_at: str
    reader_thread: threading.Thread | None = None


class ProcessSupervisor:
    """
    Safe subprocess supervisor for allowlisted Live Infrastructure Lab services.
    Never executes arbitrary commands or terminates processes it does not own.
    """

    def __init__(self, order_port: int = 8001, payment_port: int = 8002) -> None:
        self.order_port = order_port
        self.payment_port = payment_port
        self._processes: dict[str, ManagedProcess] = {}
        self._logs: deque[dict[str, Any]] = deque(maxlen=200)
        self._thread_lock = threading.Lock()
        self._async_lock = asyncio.Lock()
        self._atexit_registered = False

    def register_atexit(self) -> None:
        if not self._atexit_registered:
            atexit.register(self.stop_all_sync)
            self._atexit_registered = True

    @staticmethod
    def _is_port_open(port: int) -> bool:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.25)
            return sock.connect_ex(("127.0.0.1", port)) == 0

    def _service_port(self, name: str) -> int:
        if name == "demo-order-api":
            return self.order_port
        if name == "demo-payment-worker":
            return self.payment_port
        raise UnknownServiceError(f"Service '{name}' is not in allowlist {ALLOWED_SERVICES}")

    def _build_fixed_args(self, name: str) -> list[str]:
        if name == "demo-order-api":
            return [
                sys.executable,
                "-m",
                "live_lab.order_api",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.order_port),
                "--payment-url",
                f"http://127.0.0.1:{self.payment_port}",
            ]
        if name == "demo-payment-worker":
            return [
                sys.executable,
                "-m",
                "live_lab.payment_worker",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.payment_port),
            ]
        raise UnknownServiceError(f"Service '{name}' is not in allowlist {ALLOWED_SERVICES}")

    def _append_log(self, service: str, level: str, message: str, correlation_id: str = "-") -> None:
        self._logs.append(
            {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "service": service,
                "level": level,
                "correlation_id": correlation_id,
                "message": message[:300],
            }
        )

    def _stream_output(self, service: str, proc: subprocess.Popen[str]) -> None:
        if not proc.stdout:
            return
        try:
            for raw_line in proc.stdout:
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    parsed = json.loads(line)
                    if isinstance(parsed, dict) and "message" in parsed:
                        self._logs.append(parsed)
                        continue
                except Exception:
                    pass
                self._append_log(service, "INFO", line)
        except Exception:
            pass

    def is_owned_running(self, name: str) -> bool:
        mp = self._processes.get(name)
        return mp is not None and mp.process.poll() is None

    def get_process_info(self, name: str) -> dict[str, Any]:
        port = self._service_port(name)
        mp = self._processes.get(name)
        alive = mp is not None and mp.process.poll() is None
        return {
            "service": name,
            "port": port,
            "url": f"http://127.0.0.1:{port}",
            "process_alive": alive,
            "pid": mp.process.pid if alive and mp else None,
            "started_at": mp.started_at if alive and mp else None,
            "exit_code": mp.process.returncode if mp and not alive else None,
        }

    def start_service_sync(self, name: str) -> dict[str, Any]:
        if name not in ALLOWED_SERVICES:
            raise UnknownServiceError(f"Service '{name}' is not allowlisted")

        with self._thread_lock:
            port = self._service_port(name)
            existing = self._processes.get(name)
            if existing and existing.process.poll() is None:
                return {**self.get_process_info(name), "action": "already_running"}

            if self._is_port_open(port):
                raise PortInUseError(
                    f"Port 127.0.0.1:{port} is already occupied by an unrelated process; refusing to kill it."
                )

            args = self._build_fixed_args(name)
            creationflags = (
                getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                if sys.platform == "win32"
                else 0
            )
            proc = subprocess.Popen(
                args,
                cwd=str(BACKEND_DIR),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                shell=False,
                creationflags=creationflags,
                start_new_session=(sys.platform != "win32"),
            )
            mp = ManagedProcess(
                name=name,
                port=port,
                process=proc,
                started_at=datetime.now(timezone.utc).isoformat(),
            )
            reader = threading.Thread(
                target=self._stream_output,
                args=(name, proc),
                daemon=True,
                name=f"log-reader-{name}",
            )
            mp.reader_thread = reader
            self._processes[name] = mp
            reader.start()
            self._append_log("supervisor", "INFO", f"Started owned subprocess {name} pid={proc.pid} port={port}")
            return {**self.get_process_info(name), "action": "started"}

    def stop_service_sync(self, name: str) -> dict[str, Any]:
        if name not in ALLOWED_SERVICES:
            raise UnknownServiceError(f"Service '{name}' is not allowlisted")

        with self._thread_lock:
            mp = self._processes.get(name)
            if not mp or mp.process.poll() is not None:
                return {
                    "service": name,
                    "port": self._service_port(name),
                    "process_alive": False,
                    "pid": None,
                    "action": "already_stopped",
                }

            pid = mp.process.pid
            # Collect child processes (e.g. Windows venvlauncher.exe child python.exe)
            # before terminating the parent so no orphaned process holds the port.
            children: list[psutil.Process] = []
            try:
                children = psutil.Process(pid).children(recursive=True)
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                children = []

            mp.process.terminate()
            try:
                mp.process.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                mp.process.kill()
                mp.process.wait(timeout=2.0)

            for child in children:
                try:
                    if child.is_running():
                        child.terminate()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
            if children:
                _, alive = psutil.wait_procs(children, timeout=2.0)
                for child in alive:
                    try:
                        child.kill()
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass

            # Brief wait for OS socket release before returning
            deadline = time.monotonic() + 1.5
            while self._is_port_open(mp.port) and time.monotonic() < deadline:
                time.sleep(0.05)

            self._append_log("supervisor", "WARN", f"Stopped owned subprocess {name} pid={pid}")
            return {
                "service": name,
                "port": mp.port,
                "process_alive": False,
                "pid": None,
                "stopped_pid": pid,
                "action": "stopped",
            }

    def stop_all_sync(self) -> None:
        for name in ("demo-order-api", "demo-payment-worker"):
            try:
                self.stop_service_sync(name)
            except Exception:
                pass

    async def start_service(self, name: str) -> dict[str, Any]:
        async with self._async_lock:
            return await asyncio.to_thread(self.start_service_sync, name)

    async def stop_service(self, name: str) -> dict[str, Any]:
        async with self._async_lock:
            return await asyncio.to_thread(self.stop_service_sync, name)

    async def restart_service(self, name: str) -> dict[str, Any]:
        async with self._async_lock:
            await asyncio.to_thread(self.stop_service_sync, name)
            return await asyncio.to_thread(self.start_service_sync, name)

    async def start_all(self) -> dict[str, Any]:
        async with self._async_lock:
            pay = await asyncio.to_thread(self.start_service_sync, "demo-payment-worker")
            ord_api = await asyncio.to_thread(self.start_service_sync, "demo-order-api")
            return {"demo-payment-worker": pay, "demo-order-api": ord_api}

    async def stop_all(self) -> dict[str, Any]:
        async with self._async_lock:
            ord_res = await asyncio.to_thread(self.stop_service_sync, "demo-order-api")
            pay_res = await asyncio.to_thread(self.stop_service_sync, "demo-payment-worker")
            return {"demo-order-api": ord_res, "demo-payment-worker": pay_res}

    def get_logs(self, limit: int = 40) -> list[dict[str, Any]]:
        items = list(self._logs)
        return items[-limit:][::-1]
