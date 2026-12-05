import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Play,
  RotateCw,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { LiveTopologyInteractive } from './LiveTopologyInteractive';
import { RecoveryLifecycleTimeline } from './RecoveryLifecycleTimeline';
import type { LiveLabSnapshot } from '../types';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';

interface Props {
  liveLab: LiveLabSnapshot | undefined;
  operatorAuthConfigured: boolean;
  operatorToken: string;
  onTokenChange: (val: string) => void;
  compactTheater?: boolean;
}

const TIMING_LABELS: Record<string, string> = {
  fault_to_detection_ms: 'Failure detection',
  investigation_ms: 'Gemini investigation',
  policy_ms: 'Safety evaluation',
  execution_ms: 'Restart execution',
  verification_ms: 'Independent verification',
  fault_to_resolution_ms: 'Total verified recovery',
  approval_wait_ms: 'Operator approval wait',
};

export const LiveLabPanel: React.FC<Props> = ({
  liveLab,
  operatorAuthConfigured,
  operatorToken,
  onTokenChange,
  compactTheater = false,
}) => {
  const [item, setItem] = useState('cloud-compute-unit');
  const [amountUsd, setAmountUsd] = useState('25.00');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<'autonomous' | 'chaos_stop' | null>(null);
  const [logsCollapsed, setLogsCollapsed] = useState(compactTheater);
  const [logSearch, setLogSearch] = useState('');
  const [showRawTimings, setShowRawTimings] = useState(false);

  const callControl = async (path: string, label: string, body?: Record<string, unknown>) => {
    const trimmed = operatorToken.trim();
    if (!trimmed) {
      setActionError(
        'Enter your local SENTINEL_OPERATOR_TOKEN from the root .env file into the Operator Token field first.'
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
  const recovery = liveLab?.recovery;
  const currentMode = recovery?.mode ?? 'observe';
  const recoveryBusy = busy !== null || Boolean(recovery?.service_busy);
  const incidents = liveLab?.incidents ?? [];
  const displayedIncident = liveLab?.active_incident ?? incidents[0] ?? null;
  const txCounts = liveLab?.transaction_counts ?? { success: 0, failed: 0 };

  const healthyServices = services.filter((s) => s.operational_state === 'healthy').length;

  return (
    <div className="space-y-4">
      {/* 1. Operator & Recovery Control Header */}
      <div className="rounded-lg border border-[#273444] bg-[#101722] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-[#F0F6FC]">
              Live Operations — Measured Infrastructure
            </h1>
            <p className="text-xs text-[#94A3B8]">
              Controls operate strictly on authorized local demo processes (:8001, :8002).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-md border border-[#273444] bg-[#0B1018] px-2.5 py-1.5">
              <KeyRound className="h-3.5 w-3.5 text-[#E5AA57]" />
              <span className="sr-only">Operator Token</span>
              <input
                type="password"
                value={operatorToken}
                onChange={(e) => onTokenChange(e.target.value)}
                placeholder={
                  operatorAuthConfigured ? 'Operator Token' : 'SENTINEL_OPERATOR_TOKEN unset'
                }
                className="w-40 bg-transparent text-xs text-[#F0F6FC] placeholder:text-[#94A3B8]/60 focus:outline-none"
              />
            </label>
            <button
              onClick={() => callControl('/api/live-lab/start', 'start')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#46C98A] px-3 py-1.5 text-xs font-semibold text-[#0B1018] transition hover:opacity-90 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> Start Lab
            </button>
            <button
              onClick={() => callControl('/api/live-lab/stop', 'stop')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#273444] bg-[#141D2B] px-3 py-1.5 text-xs font-semibold text-[#F0F6FC] transition hover:bg-[#1c283b] disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" /> Stop Lab
            </button>
          </div>
        </div>

        {/* Mode, Chaos, and Emergency Stop Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#273444] pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 font-medium text-[#94A3B8]">Mode:</span>
            {(['observe', 'copilot', 'autonomous'] as const).map((m) => (
              <button
                key={m}
                disabled={recoveryBusy}
                onClick={() => {
                  if (m === 'autonomous') {
                    setConfirmDialog('autonomous');
                  } else {
                    setConfirmDialog(null);
                    callControl('/api/live-lab/mode', `mode-${m}`, {
                      mode: m,
                      confirm_autonomous: false,
                    });
                  }
                }}
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold uppercase transition ${
                  currentMode === m
                    ? m === 'autonomous'
                      ? 'border-[#2DD4BF] bg-[#2DD4BF]/15 text-[#2DD4BF]'
                      : m === 'copilot'
                        ? 'border-[#9D8DF1] bg-[#9D8DF1]/15 text-[#9D8DF1]'
                        : 'border-[#E5AA57] bg-[#E5AA57]/15 text-[#E5AA57]'
                    : 'border-[#273444] bg-[#0B1018] text-[#94A3B8] hover:text-[#F0F6FC]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setConfirmDialog('chaos_stop')}
              disabled={recoveryBusy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#F07178]/50 bg-[#F07178]/10 px-2.5 py-1 text-xs font-semibold text-[#F07178] hover:bg-[#F07178]/20 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" /> Stop Payment Worker
            </button>
            <button
              onClick={() => callControl('/api/live-lab/recover/restart-payment', 'recover')}
              disabled={recoveryBusy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#46C98A]/50 bg-[#46C98A]/10 px-2.5 py-1 text-xs font-semibold text-[#46C98A] hover:bg-[#46C98A]/20 disabled:opacity-50"
            >
              <RotateCw className="h-3.5 w-3.5" /> Manual Restart &amp; Verify
            </button>
            {recovery?.circuit_breaker_open && (
              <button
                disabled={recoveryBusy}
                onClick={() => callControl('/api/live-lab/circuit-breaker/reset', 'cb-reset')}
                className="rounded-md border border-[#E5AA57]/50 bg-[#E5AA57]/15 px-2.5 py-1 text-xs font-semibold text-[#E5AA57]"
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
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold uppercase transition ${
                recovery?.emergency_stop
                  ? 'border-[#46C98A]/60 bg-[#46C98A]/15 text-[#46C98A]'
                  : 'border-[#F07178]/60 bg-[#F07178]/15 text-[#F07178]'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {recovery?.emergency_stop ? 'Clear Emergency Stop' : 'Emergency Stop'}
            </button>
          </div>
        </div>

        {/* Accessible Confirmation Dialog */}
        {confirmDialog && (
          <div
            role="dialog"
            aria-modal="true"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5AA57]/50 bg-[#141D2B] p-3 text-xs"
          >
            <span className="text-[#F0F6FC]">
              {confirmDialog === 'autonomous'
                ? 'Confirm Autonomous Mode: allow validated Gemini recommendations to auto-restart demo-payment-worker when all deterministic safety policy checks pass?'
                : 'Confirm Controlled Failure Injection: terminate the supervised demo-payment-worker process on 127.0.0.1:8002?'}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  const which = confirmDialog;
                  setConfirmDialog(null);
                  if (which === 'autonomous') {
                    callControl('/api/live-lab/mode', 'mode-auto', {
                      mode: 'autonomous',
                      confirm_autonomous: true,
                    });
                  } else {
                    callControl('/api/live-lab/chaos/stop-payment', 'fail');
                  }
                }}
                className="rounded bg-[#2DD4BF] px-3 py-1 font-semibold text-[#0B1018]"
              >
                Confirm
              </button>
              <button
                onClick={() => setConfirmDialog(null)}
                className="rounded border border-[#273444] bg-[#0B1018] px-3 py-1 text-[#94A3B8]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {actionError && (
          <div className="rounded-md border border-[#F07178]/50 bg-[#F07178]/10 px-3 py-2 text-xs text-[#F07178]">
            {actionError}
          </div>
        )}
      </div>

      {/* 2. Compact Measured KPI Row */}
      {!compactTheater && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#273444] bg-[#101722] px-3.5 py-2.5 text-xs">
            <div className="text-[10px] text-[#94A3B8] uppercase">Live Services</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#46C98A]">
              {healthyServices}/{services.length} healthy
            </div>
          </div>
          <div className="rounded-lg border border-[#273444] bg-[#101722] px-3.5 py-2.5 text-xs">
            <div className="text-[10px] text-[#94A3B8] uppercase">
              Transaction Availability (Measured)
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#F0F6FC]">
              {liveLab?.lab_active
                ? liveLab.transaction_availability
                  ? 'Available'
                  : 'Unavailable'
                : 'Inactive'}
            </div>
          </div>
          <div className="rounded-lg border border-[#273444] bg-[#101722] px-3.5 py-2.5 text-xs">
            <div className="text-[10px] text-[#94A3B8] uppercase">Duplicates Suppressed</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#2DD4BF]">
              {liveLab?.operational_metrics?.duplicate_alerts_suppressed ?? 0}
            </div>
          </div>
          <div className="rounded-lg border border-[#273444] bg-[#101722] px-3.5 py-2.5 text-xs">
            <div className="text-[10px] text-[#94A3B8] uppercase">Auto Recoveries</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-[#F0F6FC]">
              {recovery?.metrics.auto_recovery_success ?? 0} OK /{' '}
              {recovery?.metrics.auto_recovery_failed ?? 0} Fail
            </div>
          </div>
        </div>
      )}

      {/* 3. Main 12-Col Operations Grid */}
      <div className={`grid grid-cols-1 gap-4 ${compactTheater ? '' : 'lg:grid-cols-12'}`}>
        <div className={`space-y-4 ${compactTheater ? '' : 'lg:col-span-7'}`}>
          <LiveTopologyInteractive
            services={services}
            labActive={Boolean(liveLab?.lab_active)}
            transactionAvailability={Boolean(liveLab?.transaction_availability)}
            activeIncident={liveLab?.active_incident ?? null}
          />

          {/* Operator Synthetic Order Test + Logs */}
          {!compactTheater && (
            <form
              onSubmit={sendOrder}
              className="rounded-lg border border-[#273444] bg-[#101722] p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#94A3B8] uppercase">
                  Operator Synthetic Order Probe
                </span>
                <span className="font-mono text-[#94A3B8]">
                  Historical total: <span className="text-[#46C98A]">{txCounts.success} OK</span> /{' '}
                  <span className="text-[#F07178]">{txCounts.failed} Fail</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  aria-label="Synthetic order item"
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  className="flex-1 rounded-md border border-[#273444] bg-[#0B1018] px-3 py-1.5 text-xs text-[#F0F6FC]"
                />
                <input
                  type="number"
                  step="0.01"
                  aria-label="Synthetic order amount USD"
                  value={amountUsd}
                  onChange={(e) => setAmountUsd(e.target.value)}
                  className="w-24 rounded-md border border-[#273444] bg-[#0B1018] px-3 py-1.5 text-xs text-[#F0F6FC]"
                />
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#2DD4BF] px-3 py-1.5 text-xs font-semibold text-[#0B1018] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" /> Send Order
                </button>
              </div>
            </form>
          )}

          {/* Collapsible Subprocess Logs */}
          <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-[#94A3B8] uppercase">
                <Terminal className="h-3.5 w-3.5 text-[#2DD4BF]" />
                Real Subprocess Logs
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Filter subprocess logs"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter logs..."
                  className="w-32 rounded border border-[#273444] bg-[#0B1018] px-2 py-1 text-xs text-[#F0F6FC] placeholder:text-[#94A3B8]/60"
                />
                <button
                  type="button"
                  onClick={() => setLogsCollapsed((c) => !c)}
                  className="rounded border border-[#273444] bg-[#141D2B] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-[#F0F6FC]"
                >
                  {logsCollapsed ? 'Expand' : 'Collapse'}
                </button>
              </div>
            </div>
            {!logsCollapsed && (
              <div className="mt-2.5 max-h-56 space-y-1 overflow-y-auto font-mono text-[11px]">
                {(liveLab?.logs ?? [])
                  .filter((l) =>
                    logSearch.trim()
                      ? `${l.service} ${l.message}`.toLowerCase().includes(logSearch.toLowerCase())
                      : true
                  )
                  .slice(0, 25)
                  .map((l, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 rounded bg-[#0B1018] px-2 py-1"
                    >
                      <span className="shrink-0 text-[#94A3B8]">
                        {new Date(l.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="shrink-0 text-[#2DD4BF]">{l.service}</span>
                      <span className="text-[#F0F6FC] break-all">{l.message}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Active Incident, Gemini Investigation, Policy & Lifecycle Timeline */}
        <div className={`space-y-4 ${compactTheater ? '' : 'lg:col-span-5'}`}>
          {!displayedIncident ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center rounded-lg border border-[#273444] bg-[#101722] p-6 text-center">
              <CheckCircle2 className="mb-2 h-8 w-8 text-[#46C98A]" />
              <div className="text-sm font-semibold text-[#F0F6FC]">No Active Live Incidents</div>
              <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                Start the Live Lab and stop the Payment Worker to observe real detection, Gemini
                investigation, policy evaluation, and verified recovery.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-[#273444] bg-[#101722] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-[#2DD4BF]">
                    {displayedIncident.id}
                  </span>
                  <span
                    className={`ml-2 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      displayedIncident.status === 'resolved'
                        ? 'border-[#46C98A]/40 bg-[#46C98A]/10 text-[#46C98A]'
                        : 'border-[#F07178]/40 bg-[#F07178]/10 text-[#F07178]'
                    }`}
                  >
                    {displayedIncident.status === 'resolved'
                      ? `Resolved · ${displayedIncident.suspected_component} Recovered`
                      : displayedIncident.lifecycle_state ?? displayedIncident.status}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#94A3B8]">
                  Suppressed: {displayedIncident.duplicate_alerts_suppressed}
                </span>
              </div>

              <div className="rounded-md border border-[#273444] bg-[#0B1018] px-3 py-2 text-xs">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  {displayedIncident.status === 'resolved'
                    ? 'Historical Customer Impact (During Incident): '
                    : 'Current Customer Impact: '}
                </span>
                <span className="text-[#F0F6FC]">{displayedIncident.customer_impact}</span>
              </div>

              {/* Connected Recovery Lifecycle Timeline */}
              {!compactTheater && (
                <RecoveryLifecycleTimeline incident={displayedIncident} />
              )}

              {/* Gemini / Baseline Investigation */}
              {displayedIncident.investigation_status === 'investigating' &&
                !displayedIncident.investigation && (
                  <div className="rounded-md border border-[#9D8DF1]/40 bg-[#141D2B] p-3 text-xs text-[#9D8DF1]">
                    Investigating observable evidence snapshot...
                  </div>
                )}

              {displayedIncident.investigation && (
                <div className="space-y-2 rounded-md border border-[#273444] bg-[#141D2B] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {displayedIncident.status === 'resolved' && (
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          Observations Recorded During Incident (Historical)
                        </div>
                      )}
                      <span className="font-mono text-[11px] font-semibold text-[#9D8DF1]">
                        {displayedIncident.investigation.provider}:
                        {displayedIncident.investigation.model_id}
                        {displayedIncident.investigation.latency_ms !== null
                          ? ` · ${formatDurationHuman(displayedIncident.investigation.latency_ms)}`
                          : ''}
                      </span>
                    </div>
                    <button
                      onClick={() =>
                        callControl(
                          `/api/live-lab/incidents/${displayedIncident.id}/reinvestigate`,
                          'reinvestigate'
                        )
                      }
                      disabled={busy !== null}
                      className="rounded border border-[#273444] bg-[#0B1018] px-2 py-0.5 text-[10px] text-[#94A3B8] hover:text-[#F0F6FC]"
                    >
                      Reinvestigate
                    </button>
                  </div>

                  {displayedIncident.investigation.fallback_reason && (
                    <div className="flex items-center gap-1.5 rounded bg-[#E5AA57]/15 px-2 py-1 text-[11px] text-[#E5AA57]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Fallback: {displayedIncident.investigation.fallback_reason}
                    </div>
                  )}

                  <p className="text-[#F0F6FC]">
                    {displayedIncident.investigation.incident_summary}
                  </p>
                  <div className="text-[11px] text-[#94A3B8]">
                    <strong className="text-[#F0F6FC]">Inferred Cause:</strong>{' '}
                    {displayedIncident.investigation.primary_root_cause_hypothesis}
                  </div>
                  <div className="text-[11px] text-[#94A3B8]">
                    <strong className="text-[#F0F6FC]">Uncertainty:</strong>{' '}
                    <span className="font-mono uppercase text-[#E5AA57]">
                      {displayedIncident.investigation.uncertainty_level}
                    </span>{' '}
                    — {displayedIncident.investigation.uncertainty_explanation}
                  </div>

                  {/* Clickable Evidence IDs */}
                  {displayedIncident.investigation.supporting_evidence_ids.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-[#94A3B8] uppercase">
                        Cited Evidence (Click to inspect)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {displayedIncident.investigation.supporting_evidence_ids.map((eid) => (
                          <button
                            key={eid}
                            type="button"
                            onClick={() =>
                              setSelectedEvidenceId(selectedEvidenceId === eid ? null : eid)
                            }
                            className="rounded border border-[#2DD4BF]/40 bg-[#0B1018] px-1.5 py-0.5 font-mono text-[10px] text-[#2DD4BF]"
                          >
                            {eid}
                          </button>
                        ))}
                      </div>
                      {selectedEvidenceId && displayedIncident.evidence_snapshot && (
                        <div className="rounded bg-[#0B1018] p-2 font-mono text-[11px] text-[#F0F6FC]">
                          {displayedIncident.evidence_snapshot.evidence_records.find(
                            (r) => r.evidence_id === selectedEvidenceId
                          )?.summary ?? 'Evidence record archived in earlier snapshot.'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Safety Policy & Copilot Approval */}
              {displayedIncident.policy_decision && (
                <div className="space-y-1.5 rounded-md border border-[#273444] bg-[#0B1018] p-3 text-[11px]">
                  <div className="flex items-center justify-between font-semibold">
                    <span className="text-[#F0F6FC]">
                      Policy ({displayedIncident.policy_decision.decision_id}):
                    </span>
                    <span
                      className={
                        displayedIncident.policy_decision.status === 'allow'
                          ? 'text-[#46C98A]'
                          : displayedIncident.policy_decision.status === 'approval_required'
                            ? 'text-[#9D8DF1]'
                            : 'text-[#F07178]'
                      }
                    >
                      {displayedIncident.policy_decision.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-[#94A3B8]">
                    {displayedIncident.policy_decision.explanation}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {displayedIncident.policy_decision.checks.map((c, idx) => (
                      <span
                        key={idx}
                        title={c.detail}
                        className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                          c.passed
                            ? 'bg-[#46C98A]/15 text-[#46C98A]'
                            : 'bg-[#F07178]/20 text-[#F07178]'
                        }`}
                      >
                        {c.passed ? '✓' : '✗'} {c.rule}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {displayedIncident.pending_approval &&
                displayedIncident.pending_approval.status === 'pending' && (
                  <div className="space-y-2 rounded-md border border-[#9D8DF1]/50 bg-[#141D2B] p-3 text-xs">
                    <div className="font-semibold text-[#9D8DF1]">
                      Copilot Approval Required ({displayedIncident.pending_approval.approval_id})
                    </div>
                    <div className="font-mono text-[11px] text-[#F0F6FC]">
                      {displayedIncident.pending_approval.action} →{' '}
                      {displayedIncident.pending_approval.target}
                    </div>
                    <div className="flex gap-2">
                      <button
                        disabled={recoveryBusy}
                        onClick={() =>
                          callControl(
                            `/api/live-lab/incidents/${displayedIncident.id}/approve`,
                            'approve-live',
                            { approval_id: displayedIncident.pending_approval?.approval_id }
                          )
                        }
                        className="rounded bg-[#46C98A] px-3 py-1 font-semibold text-[#0B1018] disabled:opacity-50"
                      >
                        Approve &amp; Execute
                      </button>
                      <button
                        disabled={recoveryBusy}
                        onClick={() =>
                          callControl(
                            `/api/live-lab/incidents/${displayedIncident.id}/reject`,
                            'reject-live'
                          )
                        }
                        className="rounded border border-[#F07178]/50 bg-[#F07178]/10 px-3 py-1 font-semibold text-[#F07178] disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}

              {/* Strictly Incident-Bound Verification Result */}
              {displayedIncident.verification_result && (
                <div className="rounded-md border border-[#273444] bg-[#0B1018] p-3 text-xs">
                  <div
                    className={`font-semibold ${
                      displayedIncident.verification_result.verified
                        ? 'text-[#46C98A]'
                        : 'text-[#F07178]'
                    }`}
                  >
                    {String(displayedIncident.verification_result.summary ?? '')}
                  </div>
                </div>
              )}

              {/* Stage Timings (Human-Readable + Raw Details) */}
              {!compactTheater &&
                displayedIncident.stage_timings_ms &&
                Object.keys(displayedIncident.stage_timings_ms).length > 0 && (
                  <div className="space-y-2 rounded-md border border-[#273444] bg-[#0B1018] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        Measured Stage Durations
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowRawTimings((v) => !v)}
                        className="text-[11px] text-[#2DD4BF] hover:underline"
                      >
                        {showRawTimings ? 'Hide raw timings' : 'Technical details'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Object.entries(displayedIncident.stage_timings_ms).map(([k, v]) => (
                        <div key={k} className="rounded border border-[#273444] bg-[#101722] px-2.5 py-1.5">
                          <div className="text-[10px] text-[#94A3B8]">
                            {TIMING_LABELS[k] ?? k}
                          </div>
                          <div className="font-mono font-semibold text-[#2DD4BF]">
                            {formatDurationHuman(v)}
                          </div>
                          {showRawTimings && (
                            <div className="font-mono text-[9.5px] text-[#64748B]">
                              {k}: {formatDurationExact(v)}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
