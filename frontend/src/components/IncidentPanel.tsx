import React from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { Incident } from '../types';

interface Props {
  incidents: Incident[];
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onApprove: (id: string, actionIndex?: number) => void;
  onReject: (id: string) => void;
}

const STATUS_BADGE: Record<string, string> = {
  detected: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  investigating: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  awaiting_approval: 'bg-orange-500/20 text-orange-300 border-orange-500/40 animate-pulse',
  executing: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  verifying: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  rolled_back: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  escalated: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
};

export const IncidentPanel: React.FC<Props> = ({
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onApprove,
  onReject,
}) => {
  const active =
    incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null;

  if (!active) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center">
        <ShieldCheck className="mb-3 h-10 w-10 text-emerald-400/80" />
        <h3 className="text-base font-semibold text-slate-200">All Systems Nominal</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-400">
          Sentinel AI is continuously monitoring telemetry, logs, and dependency health. Inject a
          scenario in the Chaos Lab above to watch autonomous investigation and self-healing in action.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-slate-200 uppercase">
          <BrainCircuit className="h-4 w-4 text-cyan-400" />
          Autonomous Incident Investigation
        </h2>
        <span className="text-xs text-slate-400">{incidents.length} total</span>
      </div>

      {/* Incident selector strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {incidents.slice(0, 6).map((inc) => (
          <button
            key={inc.id}
            onClick={() => onSelectIncident(inc.id)}
            className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
              inc.id === active.id
                ? 'border-cyan-500/60 bg-cyan-500/10 text-slate-100'
                : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center gap-1.5 font-mono font-semibold">
              <span>{inc.id}</span>
              <span
                className={`rounded border px-1.5 py-0.2 text-[10px] uppercase ${
                  STATUS_BADGE[inc.status] ?? ''
                }`}
              >
                {inc.status.replace('_', ' ')}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">{inc.service_id}</div>
          </button>
        ))}
      </div>

      {/* Selected Incident Details */}
      <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-cyan-400">{active.id}</span>
              <span
                className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  STATUS_BADGE[active.status] ?? ''
                }`}
              >
                {active.status.replace('_', ' ')}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                {active.severity}
              </span>
            </div>
            <h3 className="mt-1 text-sm font-semibold text-slate-100">{active.title}</h3>
          </div>
        </div>

        {/* AI Root Cause */}
        {active.diagnosis && (
          <div className="space-y-2 rounded-lg border border-indigo-500/25 bg-indigo-950/20 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" /> AI Root Cause Diagnosis
              </span>
              <span className="font-mono text-[11px] text-indigo-300/80">
                {Math.round(active.diagnosis.confidence * 100)}% conf · {active.diagnosis.model_used}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-200">{active.diagnosis.root_cause}</p>

            {/* Evidence */}
            <div className="space-y-1 pt-1">
              <div className="text-[11px] font-semibold text-slate-400 uppercase">Evidence</div>
              {active.diagnosis.evidence.map((ev, idx) => (
                <div
                  key={idx}
                  className="rounded bg-slate-900/90 px-2 py-1 font-mono text-[11px] text-slate-300"
                >
                  {ev}
                </div>
              ))}
            </div>

            {/* Blast radius */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-semibold text-slate-400 uppercase">
                Blast Radius:
              </span>
              {active.diagnosis.blast_radius.map((svc) => (
                <span
                  key={svc}
                  className="rounded bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] text-rose-300"
                >
                  {svc}
                </span>
              ))}
            </div>

            {/* Historical memory */}
            {active.diagnosis.similar_past_incidents.length > 0 && (
              <div className="rounded border border-slate-800 bg-slate-900/60 p-2 text-[11px] text-slate-300">
                <span className="font-semibold text-cyan-300">Incident Memory Match:</span>{' '}
                {active.diagnosis.similar_past_incidents[0].title} — resolved via{' '}
                <span className="font-mono text-emerald-300">
                  {active.diagnosis.similar_past_incidents[0].action_taken}
                </span>{' '}
                in {active.diagnosis.similar_past_incidents[0].mttr_seconds}s
              </div>
            )}
          </div>
        )}

        {/* Safety Policy + Human Approval Gate */}
        {active.policy_decision && active.selected_action && (
          <div
            className={`rounded-lg border p-3 ${
              active.status === 'awaiting_approval'
                ? 'border-orange-500/40 bg-orange-950/25'
                : 'border-slate-800 bg-slate-900/60'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                {active.policy_decision.requires_approval ? (
                  <ShieldAlert className="h-4 w-4 text-orange-400" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                )}
                Safety Policy: {active.policy_decision.policy_rule}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                  active.selected_action.risk_level === 'high'
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {active.selected_action.risk_level} risk
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-300">{active.policy_decision.reason}</p>
            <div className="mt-2 rounded bg-slate-950/80 p-2 text-xs">
              <div className="font-semibold text-cyan-300">
                Proposed Action: {active.selected_action.title}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {active.selected_action.expected_impact}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Rollback Plan: {active.selected_action.rollback_plan}
              </div>
            </div>

            {active.status === 'awaiting_approval' && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => onApprove(active.id, 0)}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve & Execute Recovery
                </button>
                <button
                  onClick={() => onReject(active.id)}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject & Escalate
                </button>
              </div>
            )}
          </div>
        )}

        {/* Post-recovery Verification */}
        {active.verification && (
          <div
            className={`rounded-lg border p-3 ${
              active.verification.passed
                ? 'border-emerald-500/30 bg-emerald-950/20'
                : 'border-rose-500/30 bg-rose-950/20'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              {active.verification.passed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              )}
              Post-Recovery Health Verification
            </div>
            <p className="mt-1 text-xs text-slate-200">{active.verification.summary}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="rounded bg-slate-950/70 p-1.5">
                <div className="text-slate-400">Latency</div>
                <div className="font-mono font-semibold text-slate-100">
                  {active.verification.pre_latency_ms.toFixed(0)}ms →{' '}
                  <span className="text-emerald-400">
                    {active.verification.post_latency_ms.toFixed(0)}ms
                  </span>
                </div>
              </div>
              <div className="rounded bg-slate-950/70 p-1.5">
                <div className="text-slate-400">Error Rate</div>
                <div className="font-mono font-semibold text-slate-100">
                  {active.verification.pre_error_rate_pct.toFixed(1)}% →{' '}
                  <span className="text-emerald-400">
                    {active.verification.post_error_rate_pct.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="rounded bg-slate-950/70 p-1.5">
                <div className="text-slate-400">CPU</div>
                <div className="font-mono font-semibold text-slate-100">
                  {active.verification.pre_cpu_pct.toFixed(0)}% →{' '}
                  <span className="text-emerald-400">
                    {active.verification.post_cpu_pct.toFixed(0)}%
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Timeline */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase">
            <Clock className="h-3.5 w-3.5" /> Incident Timeline
          </div>
          <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
            {active.timeline.map((ev, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 rounded bg-slate-900/60 px-2.5 py-1.5 text-[11px]"
              >
                <span className="shrink-0 font-mono text-slate-500">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[10px] text-cyan-300">
                  {ev.actor}
                </span>
                <span className="text-slate-300">{ev.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
