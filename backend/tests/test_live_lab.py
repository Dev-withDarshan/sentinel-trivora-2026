import asyncio
import socket
import sys
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import main as app_main
from app.config import settings
from app.live_monitor import LiveLabMonitor
from app.live_supervisor import PortInUseError, ProcessSupervisor, UnknownServiceError


@pytest.mark.asyncio
async def test_live_lab_end_to_end_lifecycle_failure_and_verified_recovery():
    """
    Genuine integration test on isolated ports (18001, 18002) verifying:
    - Real subprocess startup & duplicate-start idempotency
    - Real HTTP order transaction before failure
    - Stopping owned payment worker makes endpoint unreachable & Order API returns 502
    - Independent verification refuses success while worker is down
    - Restart spawns a fresh PID & independent verification passes 3 consecutive checks
    - Shutdown cleans up owned processes
    """
    sup = ProcessSupervisor(order_port=18001, payment_port=18002)
    mon = LiveLabMonitor(sup)

    try:
        # 1. Start both authorized demo services
        started = await sup.start_all()
        pid_order_1 = started["demo-order-api"]["pid"]
        pid_pay_1 = started["demo-payment-worker"]["pid"]
        assert pid_order_1 is not None
        assert pid_pay_1 is not None

        # Wait for HTTP readiness
        ready = False
        for _ in range(25):
            probes = await mon.probe_all()
            if probes["demo-order-api"]["ok"] and probes["demo-payment-worker"]["ok"]:
                ready = True
                break
            await asyncio.sleep(0.25)
        assert ready, f"Demo services failed to become ready: {probes}"

        # 11. Duplicate starts are safely handled
        dup = await sup.start_service("demo-payment-worker")
        assert dup["action"] == "already_running"
        assert dup["pid"] == pid_pay_1

        # 2. Real order request succeeds before failure injection
        tx_before = await mon.execute_synthetic_order(item="test-gpu-node", amount_usd=42.5)
        assert tx_before["ok"] is True
        assert tx_before["http_status"] == 200
        assert tx_before["body"]["payment"]["status"] == "authorized"

        # 3. Stop owned payment worker -> endpoint genuinely unreachable
        stop_res = await sup.stop_service("demo-payment-worker")
        assert stop_res["process_alive"] is False
        await asyncio.sleep(0.2)
        down_probes = await mon.probe_all()
        assert down_probes["demo-payment-worker"]["ok"] is False
        assert down_probes["demo-payment-worker"]["error_class"] == "connect_error"
        assert down_probes["demo-order-api"]["ok"] is True

        # 4. Order API detects downstream failure and returns 502
        tx_during_outage = await mon.execute_synthetic_order(item="test-gpu-node", amount_usd=42.5)
        assert tx_during_outage["ok"] is False
        assert tx_during_outage["http_status"] == 502
        assert tx_during_outage["error_class"] == "payment_worker_unreachable"

        # 10. Recovery verification refuses to report success when probes fail
        failed_verif = await mon.verify_recovery(consecutive_required=2, timeout_seconds=1.5)
        assert failed_verif["verified"] is False

        # 7 & 8. Restart owned payment worker -> fresh PID
        restart_res = await sup.restart_service("demo-payment-worker")
        pid_pay_2 = restart_res["pid"]
        assert pid_pay_2 is not None
        assert pid_pay_2 != pid_pay_1

        # 9. Independent recovery verification passes 3 consecutive full-stack checks
        await asyncio.sleep(0.5)
        passed_verif = await mon.verify_recovery(consecutive_required=3, timeout_seconds=10.0)
        assert passed_verif["verified"] is True
        assert passed_verif["consecutive_passed"] == 3

        # Regression check: consecutive orders reuse persistent HTTP pool with low latency (<1000ms)
        latencies = []
        for _ in range(5):
            r = await mon.execute_synthetic_order(item="cloud-compute-unit", amount_usd=25.0)
            assert r["ok"] is True
            latencies.append(r["duration_ms"])
        # Warmed calls (after first) should be well under 500ms on loopback
        assert min(latencies) < 500.0
    finally:
        # 12. Shutdown cleans up owned demo processes & HTTP client pool
        await mon.aclose()
        sup.stop_all_sync()
        assert sup.is_owned_running("demo-order-api") is False
        assert sup.is_owned_running("demo-payment-worker") is False


def test_supervisor_refuses_unknown_services_and_occupied_ports():
    sup = ProcessSupervisor(order_port=18011, payment_port=18012)
    with pytest.raises(UnknownServiceError):
        sup.start_service_sync("arbitrary-shell-cmd")

    # 5. Occupy port 18012 with an unrelated socket and verify PortInUseError without killing it
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 18012))
    sock.listen(1)
    try:
        with pytest.raises(PortInUseError):
            sup.start_service_sync("demo-payment-worker")
    finally:
        sock.close()


def test_operator_authentication_fail_closed_and_rejects_unauthorized():
    client = TestClient(app_main.app)
    orig_token = settings.sentinel_operator_token
    try:
        # Fail-closed when SENTINEL_OPERATOR_TOKEN is unset
        settings.sentinel_operator_token = ""
        r1 = client.post("/api/live-lab/start")
        assert r1.status_code == 503

        # Reject missing or invalid token when configured
        settings.sentinel_operator_token = "test-secret-token"
        r2 = client.post("/api/live-lab/start")
        assert r2.status_code == 403
        r3 = client.post(
            "/api/live-lab/chaos/stop-payment",
            headers={"X-Operator-Token": "wrong-token"},
        )
        assert r3.status_code == 403
        r4 = client.post(
            "/api/live-lab/recover/restart-payment",
            headers={"X-Operator-Token": "wrong-token"},
        )
        assert r4.status_code == 403
    finally:
        settings.sentinel_operator_token = orig_token
