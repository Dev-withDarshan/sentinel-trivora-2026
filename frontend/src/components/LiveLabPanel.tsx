import React, { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Play,
  RotateCw,
  Send,
  Server,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { LiveLabSnapshot } from '../types';

interface Props {
  liveLab: LiveLabSnapshot | undefined;
  operatorAuthConfigured: boolean;
}

export const LiveLabPanel: React.FC<Props> = ({ liveLab, operatorAuthConfigured }) => {
  const [operatorToken, setOperatorToken] = useState(
    () => sessionStorage.getItem('sentinel_operator_token') ?? ''
  );
  const [item, setItem] = useState('cloud-compute-unit');
  const [amountUsd, setAmountUsd] = useState('25.00');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [confirmAutoModal, setConfirmAutoModal] = useState(false);
  const [logsCollapsed, setLogsCollapsed] = useState(false);
  const [logSearch, setLogSearch] = useState('');

  const handleTokenChange = (val: string) => {
    setOperatorToken(val);
    sessionStorage.setItem('sentinel_operator_token', val);
  };

  const callControl = async (path: string, label: string, body?: Record<string, unknown>) => {
    const trimmed = operatorToken.trim();
    if (!trimmed) {
      setActionError(
        'Enter your local SENTINEL_OPERATOR_TOKEN from the root .env file into the X-Operator-Token field first.'
      );
      return;
    }
    setBusy(label);
    setActionError(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Operator-Token': trimmed,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.detail || `Request failed (${res.status})`);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Network error');
    } finally {
      setBusy(null);
    }
  };

  const sendOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('order');
    setActionError(null);
    try {
      const res = await fetch('/api/live-lab/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item: item.trim() || 'cloud-compute-unit',
          amount_usd: Number(amountUsd) || 25.0,
        }),
      });
      if (!res.ok && res.status !== 502 && res.status !== 504) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.detail || `Order request failed (${res.status})`);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Order error');
    } finally {
      setBusy(null);
    }
  };

  const services = liveLab?.services ?? [];
  const txCounts = liveLab?.transaction_counts ?? { success: 0, failed: 0 };
  const verification = liveLab?.last_verification ?? null;
  const recovery = liveLab?.recovery;
  const currentMode = recovery?.mode ?? 'observe';
  const recoveryBusy = busy !== null || Boolean(recovery?.service_busy);

  return (
    <div className="space-y-4">
      {/* Header & Operator Auth */}
      <div className="rounded-xl border border-emerald-500/30 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Server className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-bold tracking-wide text-emerald-300 uppercase">
                Live Infrastructure Lab — Measured Telemetry
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-amber-300 uppercase">
                Mode: {currentMode.toUpperCase()}
              </span>
              {recovery?.emergency_stop && (
                <span className="rounded bg-rose-600/30 px-2 py-0.5 text-[10px] font-bold text-rose-200 uppercase">
                  Emergency Stop Active (Automation Disabled)
                </span>
              )}
              {recovery?.circuit_breaker_open && (
                <span className="rounded bg-orange-600/30 px-2 py-0.5 text-[10px] font-bold text-orange-200 uppercase">
                  Circuit Breaker Open
                </span>
              )}
              {liveLab?.telemetry_stale && (
                <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 uppercase">
                  Stale Telemetry
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Real local HTTP subprocesses on 127.0.0.1:8001 &amp; 127.0.0.1:8002. Monitoring:{' '}
              <span className="text-slate-200">
                {liveLab?.lab_active ? 'ACTIVE' : 'INACTIVE'}
              </span>
              {services[0]?.last_probe_at
                ? ` · Last observation: ${new Date(services[0].last_probe_at).toLocaleTimeString()}`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <input
                type="password"
                value={operatorToken}
                onChange={(e) => handleTokenChange(e.target.value)}
                placeholder={
                  operatorAuthConfigured
                    ? 'Enter X-Operator-Token'
                    : 'SENTINEL_OPERATOR_TOKEN unset'
                }
                className="w-48 bg-transparent text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <button
              onClick={() => callControl('/api/live-lab/start', 'start')}
              disabled={busy !== null}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> Start Lab
            </button>
            <button
              onClick={() => callControl('/api/live-lab/stop', 'stop')}
              disabled={busy !== null}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" /> Stop Lab
            </button>
          </div>
        </div>

        {!operatorAuthConfigured && (
          <div className="mt-2 rounded border border-amber-500/30 bg-amber-950/30 px-3 py-1.5 text-xs text-amber-300">
            Fail-closed security active: set <code>SENTINEL_OPERATOR_TOKEN</code> in{' '}
            <code>.env</code> and restart the backend to enable Start/Stop/Failure/Recovery actions.
          </div>
        )}

        {actionError && (
          <div className="mt-2 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-300">
            {actionError}
          </div>
        )}

        {/* Phase 06: Live Recovery Control Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 font-semibold text-slate-400">Recovery Mode:</span>
            {(['observe', 'copilot', 'autonomous'] as const).map((m) => (
              <button
                key={m}
                disabled={recoveryBusy}
                onClick={() => {
                  if (m === 'autonomous') {
                    setConfirmAutoModal(true);
                  } else {
                    setConfirmAutoModal(false);
                    callControl('/api/live-lab/mode', `mode-${m}`, {
                      mode: m,
                      confirm_autonomous: false,
                    });
                  }
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold uppercase transition ${
                  currentMode === m
                    ? m === 'autonomous'
                      ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                      : m === 'copilot'
                        ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-300'
                        : 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {recovery?.circuit_breaker_open && (
              <button
                disabled={recoveryBusy}
                onClick={() => callControl('/api/live-lab/circuit-breaker/reset', 'cb-reset')}
                className="rounded-lg border border-orange-500/40 bg-orange-500/15 px-2.5 py-1 text-xs font-semibold text-orange-300 hover:bg-orange-500/25"
              >
                Reset Circuit Breaker
              </button>
            )}
            <button
              disabled={busy !== null}
              onClick={() =>
                callControl('/api/live-lab/emergency-stop', 'estop', {
                  active: !recovery?.emergency_stop,
                })
              }
              className={`rounded-lg border px-3 py-1 text-xs font-bold uppercase transition ${
                recovery?.emergency_stop
                  ? 'border-emerald-500/50 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30'
                  : 'border-rose-500/60 bg-rose-600/25 text-rose-200 hover:bg-rose-600/40'
              }`}
            >
              {recovery?.emergency_stop ? 'Clear Emergency Stop' : 'Emergency Stop'}
            </button>
          </div>
        </div>

        {confirmAutoModal && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-2.5 text-xs">
            <span className="text-emerald-200">
              Confirm Autonomous Mode: allow validated Gemini recommendations to auto-restart{' '}
              <code>demo-payment-worker</code> when all safety policy checks pass?
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setConfirmAutoModal(false);
                  callControl('/api/live-lab/mode', 'mode-auto', {
                    mode: 'autonomous',
                    confirm_autonomous: true,
                  });
                }}
                className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
              >
                Confirm Enable
              </button>
              <button
                onClick={() => setConfirmAutoModal(false)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Real Services Status Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {services.map((svc) => (
          <div
            key={svc.service}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-mono text-sm font-bold text-slate-100">{svc.service}</h3>
                <p className="font-mono text-xs text-slate-400">
                  {svc.url} {svc.pid ? `· PID ${svc.pid}` : '· Stopped'}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 text-[11px] font-semibold">
                <span
                  className={`rounded px-2 py-0.5 ${
                    svc.process_alive
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  Process: {svc.process_alive ? 'ALIVE' : 'DOWN'}
                </span>
                <span
                  className={`rounded px-2 py-0.5 ${
                    svc.readiness_ok
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  /healthz: {svc.readiness_ok ? `200 OK` : svc.error_class.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
              <div className="rounded bg-slate-950/70 p-2">
                <div className="text-[10px] text-slate-400 uppercase">HTTP Latency</div>
                <div className="font-mono font-semibold text-cyan-300">
                  {svc.latency_ms !== null ? `${svc.latency_ms}ms` : 'N/A'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {svc.baseline?.state === 'ready'
                    ? `Med ${svc.baseline.median_ms}ms`
                    : `Learning (${svc.baseline?.sample_count ?? 0}/${svc.baseline?.required_samples ?? 10})`}
                </div>
              </div>
              <div className="rounded bg-slate-950/70 p-2">
                <div className="text-[10px] text-slate-400 uppercase">
                  Probe Availability ({svc.observation_window_size} samples)
                </div>
                <div className="font-mono font-semibold text-emerald-300">
                  {svc.availability_pct !== null ? `${svc.availability_pct}%` : 'N/A'}
                </div>
                <div className="text-[10px] text-slate-500">
                  State: {svc.operational_state ?? 'unknown'}
                </div>
              </div>
              <div className="rounded bg-slate-950/70 p-2">
                <div className="text-[10px] text-slate-400 uppercase">Probes OK/Fail</div>
                <div className="font-mono font-semibold text-slate-200">
                  {svc.probe_success_count} /{' '}
                  <span className="text-rose-400">{svc.probe_failed_count}</span>
                </div>
              </div>
              <div className="rounded bg-slate-950/70 p-2">
                <div className="text-[10px] text-slate-400 uppercase">CPU / Mem</div>
                <div className="font-mono text-[11px] text-slate-300">
                  {svc.memory_mib !== null && svc.memory_mib !== undefined
                    ? `${svc.cpu_pct !== null ? `${svc.cpu_pct}%` : 'Priming'} / ${svc.memory_mib} MiB`
                    : 'Not measured'}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Controlled Failure, Manual Recovery, Synthetic Order Form & Verification */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-6">
          {/* Synthetic Demo Order Form */}
          <form
            onSubmit={sendOrder}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                Synthetic Demo Order Transaction
              </h3>
              <span className="font-mono text-xs text-slate-400">
                Txns: <span className="text-emerald-400">{txCounts.success} OK</span> /{' '}
                <span className="text-rose-400">{txCounts.failed} Fail</span>
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={item}
                onChange={(e) => setItem(e.target.value)}
                placeholder="Item name"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              />
              <input
                type="number"
                step="0.01"
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-cyan-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Send Order
              </button>
            </div>

            {liveLab && liveLab.recent_transactions.length > 0 && (
              <div className="max-h-32 space-y-1 overflow-y-auto font-mono text-[11px]">
                {liveLab.recent_transactions.slice(0, 5).map((tx, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded bg-slate-950/70 px-2.5 py-1"
                  >
                    <span className={tx.ok ? 'text-emerald-400' : 'text-rose-400'}>
                      {tx.ok ? '200 OK' : `${tx.http_status ?? 'ERR'} ${tx.error_class}`}
                    </span>
                    <span className="text-slate-400">{tx.item}</span>
                    <span className="text-slate-500">{tx.duration_ms}ms</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Controlled Failure & Manual Recovery Controls */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-200">
              Controlled Failure &amp; Authorized Manual Recovery
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => callControl('/api/live-lab/chaos/stop-payment', 'fail')}
                disabled={busy !== null}
                className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                {busy === 'fail' ? 'Stopping...' : 'Stop Payment Worker (Failure)'}
              </button>
              <button
                onClick={() => callControl('/api/live-lab/recover/restart-payment', 'recover')}
                disabled={recoveryBusy}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {recoveryBusy
                  ? 'Restarting & Verifying...'
                  : 'Manual Restart Payment Worker & Verify'}
              </button>
            </div>

            {verification && (
              <div
                className={`rounded-lg border p-3 text-xs ${
                  verification.verified
                    ? 'border-emerald-500/30 bg-emerald-950/20'
                    : 'border-rose-500/30 bg-rose-950/20'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {verification.verified ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                  <span className={verification.verified ? 'text-emerald-300' : 'text-rose-300'}>
                    {verification.summary}
                  </span>
                </div>
                <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-300">
                  {verification.checks.map((c, i) => (
                    <div key={i} className="flex justify-between rounded bg-slate-950/70 px-2 py-1">
                      <span>
                        Check #{i + 1}: pay={c.payment_health_status ?? 'ERR'} ({c.payment_latency_ms}ms)
                        · ord={c.order_health_status ?? 'ERR'} ({c.order_latency_ms}ms) · txn=
                        {c.transaction_status ?? 'ERR'} ({c.transaction_duration_ms}ms)
                      </span>
                      <span className={c.cycle_ok ? 'text-emerald-400' : 'text-rose-400'}>
                        {c.cycle_ok ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Live Operational Awareness: Detected Incidents, Causal Graph & Evidence */}
          {(liveLab?.active_incident || (liveLab?.incidents && liveLab.incidents.length > 0)) && (
            <div className="rounded-xl border border-amber-500/30 bg-slate-900/80 p-4 space-y-2.5">
              {(() => {
                const inc = liveLab.active_incident ?? liveLab.incidents![0];
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-amber-300">{inc.id}</span>
                        <span className="ml-2 rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 uppercase">
                          {inc.lifecycle_state ?? inc.status}
                        </span>
                        <span className="ml-2 text-xs text-slate-400">
                          Suppressed duplicates: {inc.duplicate_alerts_suppressed}
                          {inc.detection_delay_ms !== null ? ` · MTTD: ${inc.detection_delay_ms}ms` : ''}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Suspected: <strong className="text-rose-300">{inc.suspected_component}</strong>
                      </span>
                    </div>
                    <div className="text-xs text-slate-200">{inc.customer_impact}</div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-slate-400 uppercase">
                        Observed Symptoms
                      </div>
                      {inc.observed_symptoms.map((sym, i) => (
                        <div key={i} className="rounded bg-slate-950/70 px-2 py-1 font-mono text-[11px] text-amber-200">
                          {sym}
                        </div>
                      ))}
                    </div>
                    {inc.causal_graph?.edges && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">
                          Dependency Impact &amp; Causal Graph
                        </div>
                        {inc.causal_graph.edges.map((e, i) => (
                          <div key={i} className="rounded bg-slate-950/70 px-2 py-1 font-mono text-[11px] text-cyan-300">
                            {e.from} → {e.to} [{e.relationship}] {e.confirmed ? '(confirmed)' : '(inferred)'}
                          </div>
                        ))}
                      </div>
                    )}
                    {inc.evidence_snapshot?.evidence_records && (
                      <div className="text-[11px] text-slate-400">
                        Sanitized Evidence Records ({inc.evidence_snapshot.evidence_records.length} attached, schema v
                        {inc.evidence_snapshot.schema_version})
                      </div>
                    )}

                    {/* Phase 05: Evidence-Grounded Gemini / Baseline Investigation */}
                    {inc.investigation_status === 'investigating' && !inc.investigation && (
                      <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-2.5 text-xs text-cyan-300">
                        Gemini investigating observable evidence...
                      </div>
                    )}

                    {inc.investigation && (
                      <div className="mt-2 space-y-2 rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                inc.investigation.provider === 'gemini' && inc.investigation.validation_passed
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : inc.investigation.provider === 'deterministic_baseline'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {inc.investigation.status.replace('_', ' ')}
                            </span>
                            <span className="font-mono text-[11px] text-indigo-300">
                              {inc.investigation.provider}:{inc.investigation.model_id}
                            </span>
                            {inc.investigation.latency_ms !== null && (
                              <span className="font-mono text-[11px] text-slate-400">
                                ({inc.investigation.latency_ms}ms)
                              </span>
                            )}
                          </div>
                          <button
                            onClick={() =>
                              callControl(
                                `/api/live-lab/incidents/${inc.id}/reinvestigate`,
                                'reinvestigate'
                              )
                            }
                            disabled={busy !== null}
                            className="rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
                          >
                            Reinvestigate
                          </button>
                        </div>

                        {inc.investigation.fallback_reason && (
                          <div className="rounded bg-amber-950/40 px-2 py-1 text-[11px] text-amber-300">
                            Fallback reason: {inc.investigation.fallback_reason}
                          </div>
                        )}

                        <p className="text-slate-200">{inc.investigation.incident_summary}</p>
                        <div className="text-[11px] text-slate-300">
                          <span className="font-semibold text-slate-400">Root Cause Hypothesis:</span>{' '}
                          {inc.investigation.primary_root_cause_hypothesis}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-slate-400">Uncertainty:</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono uppercase text-amber-300">
                            {inc.investigation.uncertainty_level}
                          </span>
                          <span className="text-slate-400">{inc.investigation.uncertainty_explanation}</span>
                        </div>

                        {/* Clickable Evidence References */}
                        {inc.investigation.supporting_evidence_ids.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold text-slate-400 uppercase">
                              Supporting Evidence IDs (Click to inspect)
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {inc.investigation.supporting_evidence_ids.map((eid) => (
                                <button
                                  key={eid}
                                  type="button"
                                  onClick={() =>
                                    setSelectedEvidenceId(selectedEvidenceId === eid ? null : eid)
                                  }
                                  className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 hover:bg-cyan-500/20"
                                >
                                  {eid}
                                </button>
                              ))}
                            </div>
                            {selectedEvidenceId && inc.evidence_snapshot && (
                              <div className="rounded bg-slate-950/80 p-2 font-mono text-[11px] text-slate-300">
                                {inc.evidence_snapshot.evidence_records.find(
                                  (r) => r.evidence_id === selectedEvidenceId
                                )?.summary ?? 'Evidence record not found'}
                              </div>
                            )}
                          </div>
                        )}

                        {inc.investigation.retrieved_historical_incidents.length > 0 && (
                          <div className="rounded border border-slate-800 bg-slate-950/70 p-2 text-[11px] text-slate-300">
                            <span className="font-semibold text-cyan-300">Historical Evidence:</span>{' '}
                            {inc.investigation.retrieved_historical_incidents[0].title} (
                            {inc.investigation.retrieved_historical_incidents[0].relevance_reason})
                          </div>
                        )}

                        <div className="rounded border border-slate-800 bg-slate-950/80 p-2 text-[11px]">
                          <div className="font-semibold text-emerald-300">
                            Recommended Action: {inc.investigation.proposed_recovery_action} →{' '}
                            {inc.investigation.recovery_target}
                          </div>
                          <div className="text-slate-400">
                            Validation: {inc.investigation.validation_passed ? 'PASSED' : 'FAILED'} · Human
                            review: {inc.investigation.human_review_recommended ? 'Recommended' : 'Optional'}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Phase 06: Independent Safety Policy Decision & Copilot Approval */}
                    {inc.policy_decision && (
                      <div className="mt-2 space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-[11px]">
                        <div className="flex items-center justify-between font-semibold">
                          <span className="text-slate-200">
                            Safety Policy ({inc.policy_decision.decision_id}):{' '}
                            <span
                              className={
                                inc.policy_decision.status === 'allow'
                                  ? 'text-emerald-400'
                                  : inc.policy_decision.status === 'approval_required'
                                    ? 'text-cyan-300'
                                    : 'text-rose-400'
                              }
                            >
                              {inc.policy_decision.status.toUpperCase()}
                            </span>
                          </span>
                        </div>
                        <div className="text-slate-400">{inc.policy_decision.explanation}</div>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {inc.policy_decision.checks.map((c, idx) => (
                            <span
                              key={idx}
                              title={c.detail}
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                                c.passed
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {c.passed ? '✓' : '✗'} {c.rule}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {inc.pending_approval && inc.pending_approval.status === 'pending' && (
                      <div className="mt-2 rounded-lg border border-cyan-500/40 bg-cyan-950/25 p-2.5 text-xs space-y-2">
                        <div className="font-semibold text-cyan-200">
                          Copilot Approval Required ({inc.pending_approval.approval_id})
                        </div>
                        <div className="text-[11px] text-slate-300">
                          Action: <code>{inc.pending_approval.action}</code> →{' '}
                          <code>{inc.pending_approval.target}</code>
                        </div>
                        <div className="flex gap-2">
                          <button
                            disabled={recoveryBusy}
                            onClick={() =>
                              callControl(
                                `/api/live-lab/incidents/${inc.id}/approve`,
                                'approve-live',
                                { approval_id: inc.pending_approval?.approval_id }
                              )
                            }
                            className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            Approve &amp; Execute
                          </button>
                          <button
                            disabled={recoveryBusy}
                            onClick={() =>
                              callControl(
                                `/api/live-lab/incidents/${inc.id}/reject`,
                                'reject-live'
                              )
                            }
                            className="rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Stage Durations & Lifecycle Timeline */}
                    {inc.stage_timings_ms && Object.keys(inc.stage_timings_ms).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-400">
                        {Object.entries(inc.stage_timings_ms).map(([k, v]) => (
                          <span key={k} className="rounded bg-slate-950 px-1.5 py-0.5">
                            {k}: <strong className="text-cyan-300">{v}ms</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {inc.timeline && inc.timeline.length > 0 && (
                      <div className="mt-2 max-h-28 space-y-1 overflow-y-auto font-mono text-[10px]">
                        {inc.timeline.map((t, i) => (
                          <div key={i} className="flex gap-2 rounded bg-slate-950/60 px-2 py-0.5">
                            <span className="shrink-0 text-slate-500">
                              {new Date(t.timestamp).toLocaleTimeString()}
                            </span>
                            <span className="shrink-0 text-cyan-400">{t.phase}</span>
                            <span className="text-slate-300">{t.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </div>

        {/* Real Subprocess Logs (Collapsible & Searchable) */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-6">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <Terminal className="h-4 w-4 text-emerald-400" />
              Real Subprocess Logs
            </h3>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter logs..."
                className="w-32 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setLogsCollapsed((c) => !c)}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                {logsCollapsed ? 'Expand' : 'Collapse'}
              </button>
            </div>
          </div>
          {!logsCollapsed && (
            <div className="max-h-80 space-y-1 overflow-y-auto font-mono text-[11px]">
              {(liveLab?.logs ?? []).filter((l) =>
                logSearch.trim()
                  ? `${l.service} ${l.message}`.toLowerCase().includes(logSearch.toLowerCase())
                  : true
              ).length === 0 ? (
                <div className="text-slate-500">
                  No matching subprocess logs. Start the Live Lab to stream real service logs.
                </div>
              ) : (
                (liveLab?.logs ?? [])
                  .filter((l) =>
                    logSearch.trim()
                      ? `${l.service} ${l.message}`.toLowerCase().includes(logSearch.toLowerCase())
                      : true
                  )
                  .map((l, idx) => (
                    <div key={idx} className="flex items-start gap-2 rounded bg-slate-950/70 px-2 py-1">
                      <span className="shrink-0 text-slate-500">
                        {new Date(l.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="shrink-0 text-emerald-400">{l.service}</span>
                      <span className="text-slate-300 break-all">{l.message}</span>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
