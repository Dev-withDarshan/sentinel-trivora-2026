from __future__ import annotations

import argparse
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import os
import time
import uuid

from fastapi import FastAPI, HTTPException
import httpx
from pydantic import BaseModel, Field
import uvicorn

STARTED_AT = datetime.now(timezone.utc).isoformat()
PAYMENT_URL = os.environ.get("LIVE_LAB_PAYMENT_URL", "http://127.0.0.1:8002")

_http_client: httpx.AsyncClient | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _http_client
    _http_client = httpx.AsyncClient(
        trust_env=False,
        timeout=httpx.Timeout(timeout=5.0, connect=1.5),
        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
    )
    try:
        yield
    finally:
        if _http_client is not None:
            await _http_client.aclose()
            _http_client = None


app = FastAPI(title="Demo Order API", version="1.0.0", lifespan=lifespan)


class OrderRequest(BaseModel):
    item: str = Field(default="cloud-compute-unit", min_length=1, max_length=64)
    amount_usd: float = Field(default=25.0, gt=0, le=10000)
    correlation_id: str | None = None


def _log(level: str, message: str, correlation_id: str = "-") -> None:
    record = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "service": "demo-order-api",
        "level": level,
        "correlation_id": correlation_id,
        "message": message,
    }
    print(json.dumps(record), flush=True)


def _get_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            trust_env=False,
            timeout=httpx.Timeout(timeout=5.0, connect=1.5),
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _http_client


@app.get("/healthz")
def healthz():
    return {
        "status": "ok",
        "service": "demo-order-api",
        "pid": os.getpid(),
        "started_at": STARTED_AT,
        "payment_url": PAYMENT_URL,
    }


@app.post("/orders")
async def create_order(req: OrderRequest):
    cid = req.correlation_id or f"corr-{uuid.uuid4().hex[:8]}"
    order_id = f"ord-{uuid.uuid4().hex[:8]}"
    t0 = time.perf_counter()

    client = _get_client()
    try:
        resp = await client.post(
            f"{PAYMENT_URL}/charge",
            json={
                "order_id": order_id,
                "amount_usd": req.amount_usd,
                "correlation_id": cid,
            },
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        if resp.status_code >= 400:
            _log(
                "ERROR",
                f"Payment worker returned HTTP {resp.status_code} for order_id={order_id} ({elapsed_ms}ms)",
                correlation_id=cid,
            )
            raise HTTPException(
                status_code=502,
                detail={
                    "error": "payment_worker_error",
                    "upstream_status": resp.status_code,
                    "order_id": order_id,
                    "correlation_id": cid,
                    "duration_ms": elapsed_ms,
                },
            )

        payment_data = resp.json()
        _log(
            "INFO",
            f"Order {order_id} completed item={req.item} amount={req.amount_usd:.2f} tx={payment_data.get('tx_id')} ({elapsed_ms}ms)",
            correlation_id=cid,
        )
        return {
            "status": "confirmed",
            "order_id": order_id,
            "item": req.item,
            "amount_usd": req.amount_usd,
            "correlation_id": cid,
            "duration_ms": elapsed_ms,
            "payment": payment_data,
        }
    except (httpx.ConnectError, httpx.ConnectTimeout):
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        _log(
            "ERROR",
            f"Payment worker unreachable at {PAYMENT_URL} for order_id={order_id} ({elapsed_ms}ms)",
            correlation_id=cid,
        )
        raise HTTPException(
            status_code=502,
            detail={
                "error": "payment_worker_unreachable",
                "order_id": order_id,
                "correlation_id": cid,
                "duration_ms": elapsed_ms,
            },
        )
    except httpx.TimeoutException as exc:
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        _log(
            "ERROR",
            f"Payment worker timeout for order_id={order_id} ({elapsed_ms}ms): {type(exc).__name__}",
            correlation_id=cid,
        )
        raise HTTPException(
            status_code=504,
            detail={
                "error": "payment_worker_timeout",
                "order_id": order_id,
                "correlation_id": cid,
                "duration_ms": elapsed_ms,
            },
        )


def main() -> None:
    global PAYMENT_URL
    parser = argparse.ArgumentParser(description="Demo Order API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--payment-url", default="http://127.0.0.1:8002")
    args = parser.parse_args()
    PAYMENT_URL = args.payment_url
    _log("INFO", f"Starting demo-order-api on {args.host}:{args.port} pid={os.getpid()} payment_url={PAYMENT_URL}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
