import React, { useState } from 'react';
import { CheckCircle2, Database, FlaskConical, History, Play, XCircle } from 'lucide-react';
import type { AuditEntry, ClusterSnapshot, EvalRunResult } from '../types';

interface Props {
  auditLogs: AuditEntry[];
  memory: ClusterSnapshot['memory'];
  onRunEval: () => Promise<EvalRunResult>;
}

export const EvalAndAuditTab: React.FC<Props> = ({ auditLogs, memory, onRunEval }) => {
  const [subTab, setSubTab] = useState<'audit' | 'memory' | 'eval'>('eval');
  const [evalResult, setEvalResult] = useState<EvalRunResult | null>(null);
  const [running, setRunning] = useState(false);

  const handleEval = async () => {
    setRunning(true);
    try {
      const res = await onRunEval();
      setEvalResult(res);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab('eval')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'eval'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" /> AI Evaluation Suite
          </button>
          <button
            onClick={() => setSubTab('memory')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'memory'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Database className="h-3.5 w-3.5" /> Incident Intelligence Memory ({memory.length})
          </button>
          <button
            onClick={() => setSubTab('audit')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'audit'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Append-only Audit Trail ({auditLogs.length})
          </button>
        </div>

        {subTab === 'eval' && (
          <button
            onClick={handleEval}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running 5 Chaos Benchmarks...' : 'Run Reproducible AI Evaluation'}
          </button>
        )}
      </div>

      {subTab === 'eval' && (
        <div>
          {!evalResult ? (
            <p className="text-xs text-slate-400">
              Click "Run Reproducible AI Evaluation" to benchmark Sentinel AI across 5 standardized
              chaos scenarios (Root Cause Accuracy, Action Selection, Evidence Grounding, and Safety
              Policy Compliance).
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <div>
                  Pass Rate:{' '}
                  <span className="font-mono font-bold text-emerald-400">
                    {evalResult.passed}/{evalResult.total} ({evalResult.pass_rate_pct}%)
                  </span>
                </div>
                <div>
                  Evaluation Type:{' '}
                  <span className="font-mono text-cyan-300">
                    {evalResult.evaluation_label ?? evalResult.model_mode}
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] text-slate-400 uppercase">
                    <tr>
                      <th className="py-2 pr-3">Scenario</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Policy Guard</th>
                      <th className="py-2 pr-3">Evidence</th>
                      <th className="py-2 pr-3">Latency</th>
                      <th className="py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {evalResult.results.map((r, i) => (
                      <tr key={i} className="text-slate-300">
                        <td className="py-2 pr-3 font-medium">{r.scenario_name}</td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-cyan-300">
                          {r.actual_action}
                        </td>
                        <td className="py-2 pr-3 text-[11px]">
                          {r.actual_requires_approval ? 'Approval Required' : 'Auto-Authorized'}
                        </td>
                        <td className="py-2 pr-3 font-mono">{r.evidence_count} items</td>
                        <td className="py-2 pr-3 font-mono">{r.latency_ms}ms</td>
                        <td className="py-2">
                          {r.passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-400">
                              <XCircle className="h-3.5 w-3.5" /> FAIL
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'memory' && (
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {memory.map((m) => (
            <div
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
            >
              <div>
                <div className="font-semibold text-slate-200">
                  [{m.service_id}] {m.title}
                </div>
                <div className="text-[11px] text-slate-400">{m.root_cause}</div>
              </div>
              <div className="text-right font-mono text-[11px]">
                <div className="text-emerald-400">{m.action_taken}</div>
                <div className="text-slate-500">MTTR: {m.mttr_seconds}s</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'audit' && (
        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {auditLogs.map((a) => (
            <div
              key={a.id}
              className="flex items-start gap-2 rounded bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
            >
              <span className="shrink-0 font-mono text-slate-500">
                {new Date(a.timestamp).toLocaleTimeString()}
              </span>
              <span className="shrink-0 rounded bg-slate-800 px-1.5 font-mono text-cyan-300">
                {a.actor}
              </span>
              <span className="shrink-0 font-mono text-amber-300">{a.action}</span>
              <span className="text-slate-300">{a.details}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
