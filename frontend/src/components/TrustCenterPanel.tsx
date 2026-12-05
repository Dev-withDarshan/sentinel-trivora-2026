import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, RefreshCw, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';

interface TrustCenterData {
  recovery: {
    mode: string;
    emergency_stop: boolean;
    circuit_breaker_open: boolean;
    consecutive_recovery_failures: number;
    limits: Record<string, number>;
    metrics: Record<string, number | null>;
  };
  action_registry: Record<
    string,
    { mutating: boolean; allowed_targets: string[]; description: string }
  >;
  ai_provider: {
    configured: boolean;
    model_id: string;
    autonomous_fallback_policy: string;
  };
  audit_integrity: {
    valid: boolean;
    total_chain_entries: number;
    legacy_unhashed_entries: number;
    first_mismatch_seq: number | null;
    latest_hash?: string;
    reason: string;
  };
}

export const TrustCenterPanel: React.FC = () => {
  const [data, setData] = useState<TrustCenterData | null>(null);
  const [loading, setLoading] = useState(false);

  const loadTrustCenter = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/live-lab/trust-center');
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrustCenter();
  }, []);

  if (!data) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-xs text-slate-400">
        Loading Recovery Trust Center...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-slate-900/80 p-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-bold tracking-wide text-cyan-300 uppercase">
              Recovery Trust Center &amp; Policy Governance
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Transparent separation between AI Recommendation, Independent Policy Authorization,
            Execution, and Independent Verification.
          </p>
        </div>
        <button
          onClick={loadTrustCenter}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Verify &amp; Refresh
        </button>
      </div>

      {/* 4-Stage Separation Banner */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="text-[10px] font-semibold text-indigo-300 uppercase">1. AI Proposal</div>
          <div className="mt-1 font-mono text-slate-200">
            {data.ai_provider.configured ? data.ai_provider.model_id : 'Fallback only'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Proposes allowlisted actions only; cannot execute.
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="text-[10px] font-semibold text-cyan-300 uppercase">
            2. Policy Authority
          </div>
          <div className="mt-1 font-mono text-slate-200">
            Mode: {data.recovery.mode.toUpperCase()}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Fallback policy: Human review required.
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="text-[10px] font-semibold text-amber-300 uppercase">
            3. Guarded Execution
          </div>
          <div className="mt-1 font-mono text-slate-200">
            E-Stop: {data.recovery.emergency_stop ? 'ACTIVE' : 'Clear'} · CB:{' '}
            {data.recovery.circuit_breaker_open ? 'OPEN' : 'Closed'}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Max auto attempts: {data.recovery.limits.max_auto_attempts_per_incident} · Cooldown:{' '}
            {data.recovery.limits.service_cooldown_seconds}s
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
          <div className="text-[10px] font-semibold text-emerald-300 uppercase">
            4. Independent Verification
          </div>
          <div className="mt-1 font-mono text-slate-200">
            Auto OK: {data.recovery.metrics.auto_recovery_success ?? 0} · Blocked:{' '}
            {data.recovery.metrics.blocked_recommendations ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Requires 3 consecutive full-stack HTTP + txn checks.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Action Registry */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-6 space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-200 uppercase">
            Strict Recovery Action Registry
          </h3>
          <div className="space-y-2">
            {Object.entries(data.action_registry).map(([name, info]) => (
              <div
                key={name}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-cyan-300">{name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      info.mutating
                        ? 'bg-orange-500/20 text-orange-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {info.mutating ? 'Mutating' : 'Read-Only'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{info.description}</div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                  Allowed targets: {info.allowed_targets.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tamper-Evident Audit Integrity */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 uppercase">
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              Tamper-Evident SHA-256 Audit Chain
            </h3>
            <span
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                data.audit_integrity.valid
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {data.audit_integrity.valid ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <XCircle className="h-3 w-3" />
              )}
              {data.audit_integrity.valid ? 'CHAIN VALID' : 'TAMPER DETECTED'}
            </span>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1.5">
            <div>
              <span className="text-slate-400">Status:</span>{' '}
              <span className="text-slate-200">{data.audit_integrity.reason}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-300">
              Hash-chained entries: {data.audit_integrity.total_chain_entries} · Legacy unhashed:{' '}
              {data.audit_integrity.legacy_unhashed_entries}
            </div>
            {data.audit_integrity.latest_hash && (
              <div className="font-mono text-[10px] text-slate-500 break-all">
                Head SHA-256: {data.audit_integrity.latest_hash}
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-950/20 p-2.5 text-[11px] text-amber-200/90">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              Security Note: A local SQLite SHA-256 hash chain is <strong>tamper-evident</strong>{' '}
              for detecting post-hoc edits or deletions, not cryptographically immutable against a
              privileged host attacker with direct disk access.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
