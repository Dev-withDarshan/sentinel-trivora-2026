import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, ExternalLink, ShoppingCart, XCircle } from 'lucide-react';

interface Product {
  id: string;
  name: string;
  unit_price_usd: number;
  spec: string;
}

interface CustomerOrder {
  timestamp: string;
  ok: boolean;
  http_status: number | null;
  duration_ms: number;
  item: string;
  amount_usd: number;
  body: Record<string, unknown>;
  error_class: string;
}

export const CustomerStorefront: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState('gpu-node-standard');
  const [quantity, setQuantity] = useState(1);
  const [checkoutAvailable, setCheckoutAvailable] = useState<boolean>(true);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [counts, setCounts] = useState({ success: 0, failed: 0 });
  const [placing, setPlacing] = useState(false);
  const [lastResult, setLastResult] = useState<CustomerOrder | null>(null);
  const [idempKey, setIdempKey] = useState(() => `cust-${Date.now()}`);

  const refreshState = async () => {
    const [catRes, stRes] = await Promise.all([
      fetch('/api/customer/catalog'),
      fetch('/api/customer/state'),
    ]);
    if (catRes.ok) {
      const cd = await catRes.json();
      setCatalog(cd.catalog ?? []);
    }
    if (stRes.ok) {
      const sd = await stRes.json();
      setCheckoutAvailable(Boolean(sd.checkout_available));
      setOrders(sd.recent_customer_orders ?? []);
      setCounts(sd.customer_transaction_counts ?? { success: 0, failed: 0 });
    }
  };

  useEffect(() => {
    refreshState();
    const t = window.setInterval(refreshState, 2500);
    return () => clearInterval(t);
  }, []);

  const selectedProduct = catalog.find((p) => p.id === selectedId) ?? catalog[0];

  const placeOrder = async () => {
    if (!selectedProduct) return;
    setPlacing(true);
    try {
      const res = await fetch('/api/customer/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: selectedProduct.id,
          quantity,
          idempotency_key: idempKey,
        }),
      });
      if (res.ok) {
        const data: CustomerOrder = await res.json();
        setLastResult(data);
        setIdempKey(`cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      }
      await refreshState();
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className={standalone ? 'mx-auto max-w-4xl p-6 space-y-4' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-slate-900/80 p-4">
        <div>
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-bold text-white">CloudStore</h2>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-300 uppercase">
              Synthetic Customer Demo
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Fictional cloud computing storefront backed by real Demo Order API (:8001) &amp;
            Payment Worker (:8002). No real payments or PII collected.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span
            className={`rounded-full px-2.5 py-1 font-semibold ${
              checkoutAvailable
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            Checkout: {checkoutAvailable ? 'Available' : 'Unavailable'}
          </span>
          {!standalone && (
            <a
              href="/?view=customer"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
            >
              <ExternalLink className="h-3 w-3" /> Open in Tab
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        {/* Catalog & Order Form */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:col-span-6 space-y-3">
          <h3 className="text-xs font-semibold text-slate-300 uppercase">
            Select Synthetic Cloud Product
          </h3>
          <div className="space-y-2">
            {catalog.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setSelectedId(p.id);
                  setIdempKey(`cust-${Date.now()}-${p.id}`);
                }}
                className={`w-full rounded-lg border p-2.5 text-left text-xs transition ${
                  p.id === selectedProduct?.id
                    ? 'border-sky-500/60 bg-sky-500/10 text-slate-100'
                    : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex justify-between font-semibold">
                  <span>{p.name}</span>
                  <span className="font-mono text-sky-300">${p.unit_price_usd.toFixed(2)}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">{p.spec}</div>
              </button>
            ))}
          </div>

          {selectedProduct && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Quantity:</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(Math.min(10, Math.max(1, Number(e.target.value) || 1)));
                    setIdempKey(`cust-${Date.now()}`);
                  }}
                  className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-right font-mono text-slate-100"
                />
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 pt-2 font-semibold">
                <span className="text-slate-300">Synthetic Total:</span>
                <span className="font-mono text-base text-white">
                  ${(selectedProduct.unit_price_usd * quantity).toFixed(2)}
                </span>
              </div>
              <button
                onClick={placeOrder}
                disabled={placing}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-sky-500 disabled:opacity-50"
              >
                <ShoppingCart className="h-4 w-4" />
                {placing ? 'Processing Real HTTP Order...' : 'Place Synthetic Order'}
              </button>
            </div>
          )}

          {lastResult && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                lastResult.ok
                  ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/25 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {lastResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400" />
                )}
                {lastResult.ok
                  ? `Order Confirmed (${lastResult.duration_ms}ms)`
                  : `Order Failed: HTTP ${lastResult.http_status ?? 'ERR'} (${lastResult.error_class})`}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-300">
                Correlation ID:{' '}
                {String(
                  (lastResult.body as { correlation_id?: string; detail?: { correlation_id?: string } })
                    ?.correlation_id ??
                    (lastResult.body as { detail?: { correlation_id?: string } })?.detail
                      ?.correlation_id ??
                    'N/A'
                )}
              </div>
            </div>
          )}
        </div>

        {/* Customer Order History */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-300 uppercase">
              Recent Customer Orders
            </h3>
            <span className="font-mono text-xs text-slate-400">
              <span className="text-emerald-400">{counts.success} OK</span> /{' '}
              <span className="text-rose-400">{counts.failed} Failed</span>
            </span>
          </div>
          <div className="max-h-80 space-y-1.5 overflow-y-auto font-mono text-[11px]">
            {orders.length === 0 ? (
              <div className="text-slate-500">No customer orders placed yet.</div>
            ) : (
              orders.map((o, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded bg-slate-950/70 px-2.5 py-1.5"
                >
                  <span className={o.ok ? 'text-emerald-400' : 'text-rose-400'}>
                    {o.ok ? '200 OK' : `${o.http_status ?? 'ERR'} ${o.error_class}`}
                  </span>
                  <span className="text-slate-300">{o.item}</span>
                  <span className="text-slate-500">{o.duration_ms}ms</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
