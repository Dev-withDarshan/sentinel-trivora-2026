import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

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
    active_live_provider?: string;
    adaption_configured?: boolean;
    adaption_model?: string;
    adaption_advisory_only?: boolean;
    adaption_evidence?: {
      last_verified_live?: {
        incident_id: string;
        provider: string;
        model_id: string;
        status: string;
        latency_ms: number;
        cost_credits: number | null;
        executed_at: string;
      } | null;
      matched_eval?: {
        passed: number;
        total_cases: number;
        api_success_count: number;
        fallback_count: number;
        total_credits_reported: number;
      } | null;
    };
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

const GUARDRAIL_META: Record<string, { label: string; unit: string }> = {
  max_auto_attempts_per_incident: { label: 'Automatic restart limit', unit: 'attempts' },
  service_cooldown_seconds: { label: 'Recovery cooldown', unit: 'seconds' },
  approval_ttl_seconds: { label: 'Approval validity', unit: 'seconds' },
  circuit_breaker_failure_threshold: {
    label: 'Circuit breaker failure limit',
    unit: 'failures',
  },
};

const ACTION_TITLES: Record<string, string> = {
  restart_demo_payment_worker: 'Restart Demo Payment Worker',
  restart_demo_order_api: 'Restart Demo Order API',
  collect_live_diagnostics: 'Collect Live Diagnostics',
  escalate_to_human: 'Escalate Incident to Human Operator',
};

function humanizeActionName(id: string): string {
  if (ACTION_TITLES[id]) return ACTION_TITLES[id];
  return id
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const TrustCenterPanel: React.FC = () => {
  const [data, setData] = useState<TrustCenterData | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionFilter, setActionFilter] = useState<'all' | 'mutating' | 'readonly'>('all');
  const [showTechIds, setShowTechIds] = useState(false);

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
      <div className="rounded-xl border border-[#273444] bg-[#101722] p-6 text-xs text-[#94A3B8]">
        Loading Recovery Trust Center...
      </div>
    );
  }

  const actions = Object.entries(data.action_registry).filter(([, meta]) => {
    if (actionFilter === 'mutating') return meta.mutating;
    if (actionFilter === 'readonly') return !meta.mutating;
    return true;
  });

  const modeAllowsAuto =
    data.recovery.mode === 'autonomous' &&
    !data.recovery.emergency_stop &&
    !data.recovery.circuit_breaker_open;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#273444] bg-[#101722] p-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#2DD4BF]" />
            <h2 className="text-sm font-bold tracking-wide text-[#F0F6FC] uppercase">
              Recovery Trust Center &amp; Policy Governance
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Transparent separation between AI Recommendation, Independent Policy Authorization,
            Allowlisted Recovery Execution, and Independent Recovery Verification.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTechIds((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#273444] bg-[#0B1018] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F0F6FC]"
          >
            Technical IDs
            {showTechIds ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={loadTrustCenter}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#273444] bg-[#141D2B] px-3 py-1.5 text-xs font-semibold text-[#F0F6FC] hover:border-[#2DD4BF]/50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Verify &amp; Refresh
          </button>
        </div>
      </div>

      {/* 4 Distinct Recovery Architecture Stages */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#273444] bg-[#101722] p-3.5 text-xs">
          <div className="text-[10px] font-semibold text-[#9D8DF1] uppercase tracking-wider">
            1. AI Recommendation
          </div>
          <div className="mt-1.5 font-mono font-semibold text-[#F0F6FC]">
            {data.ai_provider.configured ? data.ai_provider.model_id : 'Fallback only'}
          </div>
          {data.ai_provider.adaption_configured && (
            <div className="mt-1.5 rounded border border-[#273444] bg-[#0B1018] p-2 text-[10px] space-y-0.5">
              <div className="font-mono text-[#2DD4BF]">
                Cloud Stack: {data.ai_provider.adaption_model} · Advisory-Only
              </div>
              <div className="text-[#94A3B8]">
                Key configured (reachability verified only via recorded probes)
              </div>
              {data.ai_provider.adaption_evidence?.last_verified_live && (
                <div className="font-mono text-[#F0F6FC]">
                  Last verified: {data.ai_provider.adaption_evidence.last_verified_live.incident_id} ·{' '}
                  {data.ai_provider.adaption_evidence.last_verified_live.latency_ms} ms ·{' '}
                  {data.ai_provider.adaption_evidence.last_verified_live.cost_credits} cr
                </div>
              )}
              {data.ai_provider.adaption_evidence?.matched_eval && (
                <div className="font-mono text-[#94A3B8]">
                  Eval: {data.ai_provider.adaption_evidence.matched_eval.passed}/
                  {data.ai_provider.adaption_evidence.matched_eval.total_cases} (
                  {data.ai_provider.adaption_evidence.matched_eval.fallback_count} safe fallbacks)
                </div>
              )}
            </div>
          )}
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Proposes allowlisted actions only; cannot execute shell commands or mutate infrastructure.
          </div>
        </div>

        <div className="rounded-xl border border-[#273444] bg-[#101722] p-3.5 text-xs">
          <div className="text-[10px] font-semibold text-[#2DD4BF] uppercase tracking-wider">
            2. Independent Policy Authorization
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono font-semibold text-[#F0F6FC]">
            <span>{data.recovery.mode.toUpperCase()}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] ${
                data.recovery.emergency_stop
                  ? 'bg-[#F07178]/15 text-[#F07178]'
                  : modeAllowsAuto
                    ? 'bg-[#46C98A]/15 text-[#46C98A]'
                    : 'bg-[#E5AA57]/15 text-[#E5AA57]'
              }`}
            >
              {data.recovery.emergency_stop
                ? 'DENY ALL (HALTED)'
                : modeAllowsAuto
                  ? 'AUTO ALLOW'
                  : data.recovery.mode === 'copilot'
                    ? 'APPROVAL REQUIRED'
                    : 'OBSERVE ONLY'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Circuit breaker: {data.recovery.circuit_breaker_open ? 'OPEN' : 'CLOSED'} · Consecutive
            failures: {data.recovery.consecutive_recovery_failures}
          </div>
        </div>

        <div className="rounded-xl border border-[#273444] bg-[#101722] p-3.5 text-xs">
          <div className="text-[10px] font-semibold text-[#E5AA57] uppercase tracking-wider">
            3. Allowlisted Recovery Execution
          </div>
          <div className="mt-1.5 font-mono font-semibold text-[#F0F6FC]">
            {Object.keys(data.action_registry).length} Registered Actions
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Typed Python handlers scoped strictly to supervisor-owned demo processes.
          </div>
        </div>

        <div className="rounded-xl border border-[#273444] bg-[#101722] p-3.5 text-xs">
          <div className="text-[10px] font-semibold text-[#46C98A] uppercase tracking-wider">
            4. Independent Recovery Verification
          </div>
          <div className="mt-1.5 font-semibold text-[#F0F6FC]">
            3 Consecutive Probes + Transaction
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Fresh HTTP health checks on both services plus a real end-to-end synthetic order check.
          </div>
        </div>
      </div>

      {/* Supporting Governance Capability: Tamper-Evident Audit Integrity */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#273444] bg-[#101722] px-4 py-3 text-xs">
        <div className="flex items-center gap-2.5">
          {data.audit_integrity.valid ? (
            <CheckCircle2 className="h-4 w-4 text-[#46C98A] shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 text-[#F07178] shrink-0" />
          )}
          <div>
            <span className="font-semibold text-[#F0F6FC]">
              Supporting Governance · Tamper-Evident Audit Hash Chain (All Stages):
            </span>{' '}
            <span
              className={`font-mono font-semibold ${
                data.audit_integrity.valid ? 'text-[#46C98A]' : 'text-[#F07178]'
              }`}
            >
              {data.audit_integrity.valid ? 'VERIFIED VALID' : 'CHAIN MISMATCH DETECTED'}
            </span>
          </div>
        </div>
        <div className="font-mono text-[11px] text-[#94A3B8]">
          {data.audit_integrity.total_chain_entries} hash-chained entries ·{' '}
          {data.audit_integrity.legacy_unhashed_entries} legacy unhashed entries
        </div>
      </div>

      {/* Safety Guardrails & Action Registry */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-xl border border-[#273444] bg-[#101722] p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
            <Lock className="h-3.5 w-3.5 text-[#2DD4BF]" />
            Guardrails &amp; Policy Thresholds
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
            {Object.entries(data.recovery.limits).map(([key, val]) => {
              const meta = GUARDRAIL_META[key];
              return (
                <div
                  key={key}
                  className="rounded-lg border border-[#273444] bg-[#0B1018] px-3 py-2"
                >
                  <div className="text-[11px] font-medium text-[#94A3B8]">
                    {meta?.label ?? key}
                  </div>
                  <div className="mt-0.5 font-mono font-bold text-[#F0F6FC]">
                    {val} {meta?.unit ?? ''}
                  </div>
                  {showTechIds && (
                    <div className="mt-0.5 font-mono text-[10px] text-[#64748B]">{key}</div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-3 text-xs text-[#94A3B8]">
            <div className="font-semibold text-[#F0F6FC]">AI Unavailable Fallback Policy:</div>
            <div className="mt-1 text-[#E5AA57]">
              AI unavailable — automatic execution blocked; human review required.
            </div>
            {showTechIds && (
              <div className="mt-1 font-mono text-[10px] text-[#64748B]">
                Policy ID: {data.ai_provider.autonomous_fallback_policy}
              </div>
            )}
          </div>
        </div>

        {/* Allowlisted Action Registry */}
        <div className="lg:col-span-7 rounded-xl border border-[#273444] bg-[#101722] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#E5AA57]" />
              Allowlisted Action Registry
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-[#273444] bg-[#0B1018] p-0.5 text-[11px]">
              {(['all', 'mutating', 'readonly'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setActionFilter(f)}
                  className={`rounded-md px-2.5 py-1 capitalize transition-colors ${
                    actionFilter === f
                      ? 'bg-[#141D2B] text-[#2DD4BF] font-semibold'
                      : 'text-[#94A3B8] hover:text-[#F0F6FC]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {actions.map(([name, meta]) => (
              <div
                key={name}
                className="rounded-lg border border-[#273444] bg-[#0B1018] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#F0F6FC]">{humanizeActionName(name)}</div>
                    <div className="font-mono text-[10px] text-[#64748B]">{name}</div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      meta.mutating
                        ? 'bg-[#E5AA57]/15 text-[#E5AA57]'
                        : 'bg-[#46C98A]/15 text-[#46C98A]'
                    }`}
                  >
                    {meta.mutating ? 'MUTATING · POLICY GATED' : 'READ-ONLY'}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[#94A3B8]">{meta.description}</p>
                {meta.allowed_targets.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px]">
                    <span className="text-[#64748B]">Targets:</span>
                    {meta.allowed_targets.map((t) => (
                      <span
                        key={t}
                        className="rounded bg-[#141D2B] px-1.5 py-0.5 font-mono text-[#2DD4BF]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
