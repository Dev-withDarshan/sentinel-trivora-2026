import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  Server,
  ShieldCheck,
  ShoppingCart,
  XCircle,
  Zap,
} from 'lucide-react';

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

export const CustomerStorefront: React.FC<{ standalone?: boolean; compact?: boolean }> = ({
  standalone = false,
  compact = false,
}) => {
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState('gpu-node-standard');
  const [quantity, setQuantity] = useState(1);
  const [checkoutAvailable, setCheckoutAvailable] = useState<boolean>(true);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [counts, setCounts] = useState({ success: 0, failed: 0 });
  const [placing, setPlacing] = useState(false);
  const [lastResult, setLastResult] = useState<CustomerOrder | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [idempKey, setIdempKey] = useState(() => `cust-${Date.now()}`);

  const refreshState = async () => {
    try {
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
    } catch {
      // Transient network error during lab startup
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

  const totalUsd = selectedProduct ? (selectedProduct.unit_price_usd * quantity).toFixed(2) : '0.00';

  const productIcon = (id: string) => {
    if (id.includes('gpu')) return <Cpu className="h-4 w-4 text-sky-600 shrink-0" />;
    if (id.includes('db') || id.includes('vector'))
      return <Database className="h-4 w-4 text-indigo-600 shrink-0" />;
    if (id.includes('edge')) return <Globe className="h-4 w-4 text-teal-600 shrink-0" />;
    if (id.includes('serverless')) return <Zap className="h-4 w-4 text-amber-600 shrink-0" />;
    return <Server className="h-4 w-4 text-sky-600 shrink-0" />;
  };

  const visibleOrders = orders.slice(0, 6);

  return (
    <div
      className={
        standalone
          ? 'min-h-screen bg-slate-50 text-slate-900 px-4 py-6 sm:px-6'
          : 'rounded-2xl border border-slate-200 bg-slate-50 text-slate-900 p-4 sm:p-5 shadow-sm'
      }
    >
      <div className={standalone ? 'mx-auto max-w-4xl space-y-5' : 'space-y-4'}>
        {/* Storefront Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
                <Cloud className="h-4 w-4" />
              </div>
              <h2 className="text-base font-bold tracking-tight text-slate-900">CloudStore</h2>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                Synthetic Customer Demo
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {standalone
                ? 'Cloud compute storefront · Synthetic customer checkout experience.'
                : 'Fictional cloud compute storefront backed by real Demo Order API (:8001) & Payment Worker (:8002). No real payments or PII collected.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                checkoutAvailable
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  checkoutAvailable ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              {checkoutAvailable ? 'Checkout Online' : 'Checkout Degraded'}
            </span>
            {!standalone && (
              <a
                href="/?view=customer"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 transition-colors"
              >
                Standalone View <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </header>

        {!checkoutAvailable && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Payment processing is currently experiencing delays</p>
              <p className="text-amber-800">
                You can still attempt checkout below to observe real customer impact while Sentinel AI
                detects and recovers the downstream payment service.
              </p>
            </div>
          </div>
        )}

        {/* Catalog & Checkout Grid */}
        <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-3'}`}>
          <div className={compact ? 'space-y-3' : 'lg:col-span-2 space-y-3'}>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Compute Capacity Catalog
              </h3>
              <span className="text-[11px] text-slate-500">
                {counts.success} succeeded · {counts.failed} failed
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {catalog.map((p) => {
                const isSelected = p.id === selectedId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`text-left rounded-xl border p-3.5 transition-all ${
                      isSelected
                        ? 'border-sky-600 bg-white ring-2 ring-sky-600/15 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {productIcon(p.id)}
                        <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                      </div>
                      <span className="text-sm font-bold text-slate-900 font-mono">
                        ${p.unit_price_usd.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">{p.spec}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Checkout Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Order Summary
              </h3>
              {selectedProduct ? (
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">Selected Resource</span>
                    <span className="font-semibold text-slate-900">{selectedProduct.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="cloudstore-qty" className="text-slate-600">
                      Quantity
                    </label>
                    <input
                      id="cloudstore-qty"
                      type="number"
                      min={1}
                      max={10}
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-mono text-slate-900"
                    />
                  </div>
                  <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between">
                    <span className="font-medium text-slate-700">Estimated Total</span>
                    <span className="text-lg font-bold font-mono text-slate-900">${totalUsd}</span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Loading catalog...</p>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={placeOrder}
                disabled={placing || !selectedProduct}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors"
              >
                <ShoppingCart className="h-4 w-4" />
                {placing ? 'Processing Order...' : 'Complete Demo Checkout'}
              </button>
              <p className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Idempotency key: <span className="font-mono">{idempKey.slice(0, 18)}</span>
              </p>
            </div>
          </div>
        </div>

        {/* Last Order Feedback */}
        {lastResult && (
          <div
            className={`rounded-xl border p-4 ${
              lastResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-rose-200 bg-rose-50 text-rose-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {lastResult.ok ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-600 shrink-0" />
                )}
                <div>
                  <p className="text-sm font-semibold">
                    {lastResult.ok
                      ? 'Order Confirmed — Capacity Provisioned'
                      : 'Service Temporarily Unavailable — Unable to Complete Checkout'}
                  </p>
                  <p className="text-xs opacity-80">
                    {lastResult.item} · ${lastResult.amount_usd.toFixed(2)} · Completed in{' '}
                    <span className="font-mono">{lastResult.duration_ms} ms</span>
                  </p>
                </div>
              </div>

              {!standalone && (
                <button
                  type="button"
                  onClick={() => setShowTechDetails((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-black/10 bg-white/70 px-2.5 py-1 text-xs font-medium hover:bg-white transition-colors"
                >
                  Technical details
                  {showTechDetails ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>

            {showTechDetails && !standalone && (
              <div className="mt-3 rounded-lg border border-black/10 bg-white/90 p-3 text-xs font-mono text-slate-700">
                <div>
                  HTTP Status: {lastResult.http_status ?? 'N/A'} | Error Class:{' '}
                  {lastResult.error_class || 'none'} | Correlation ID:{' '}
                  {String(lastResult.body?.correlation_id ?? 'N/A')}
                </div>
                <pre className="mt-1.5 overflow-x-auto text-[11px]">
                  {JSON.stringify(lastResult.body, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Recent Orders Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Recent Customer Orders ({visibleOrders.length} visible of {orders.length} records)
            </h3>
            <span className="text-[11px] text-slate-400">
              Cumulative: {counts.success} OK / {counts.failed} Fail
            </span>
          </div>
          {visibleOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              No customer orders placed yet. Select a compute package and complete demo checkout.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleOrders.map((o, idx) => (
                <div key={`${o.timestamp}-${idx}`} className="flex items-center justify-between py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {o.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                    )}
                    <span className="font-medium text-slate-800 truncate">{o.item}</span>
                    <span className="text-slate-400 font-mono">
                      ${o.amount_usd.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-slate-500">
                    <span className={o.ok ? 'text-emerald-700' : 'text-rose-700'}>
                      HTTP {o.http_status ?? 'ERR'}
                    </span>
                    <span>{o.duration_ms} ms</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
