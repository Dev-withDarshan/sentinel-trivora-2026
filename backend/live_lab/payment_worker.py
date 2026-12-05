from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
import uuid

from fastapi import FastAPI
from pydantic import BaseModel
import uvicorn

STARTED_AT = datetime.now(timezone.utc).isoformat()
app = FastAPI(title="Demo Payment Worker", version="1.0.0")


class ChargeRequest(BaseModel):
    order_id: str
    amount_usd: float
    correlation_id: str | None = None


def _log(level: str, message: str, correlation_id: str = "-") -> None:
    record = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "service": "demo-payment-worker",
        "level": level,
        "correlation_id": correlation_id,
        "message": message,
    }
    print(json.dumps(record), flush=True)


@app.get("/healthz")
def healthz():
    return {
        "status": "ok",
        "service": "demo-payment-worker",
        "pid": os.getpid(),
        "started_at": STARTED_AT,
    }


@app.post("/charge")
def charge(req: ChargeRequest):
    cid = req.correlation_id or f"corr-{uuid.uuid4().hex[:8]}"
    tx_id = f"tx-mock-{uuid.uuid4().hex[:8]}"
    _log(
        "INFO",
        f"Processed synthetic charge order_id={req.order_id} amount_usd={req.amount_usd:.2f} tx_id={tx_id}",
        correlation_id=cid,
    )
    return {
        "status": "authorized",
        "tx_id": tx_id,
        "order_id": req.order_id,
        "amount_usd": req.amount_usd,
        "correlation_id": cid,
        "provider": "synthetic-mock-gateway",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Demo Payment Worker")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8002)
    args = parser.parse_args()
    _log("INFO", f"Starting demo-payment-worker on {args.host}:{args.port} pid={os.getpid()}")
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
