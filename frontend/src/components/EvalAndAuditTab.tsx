import React, { useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Database,
  FlaskConical,
  History,
  Info,
  Play,
  XCircle,
} from 'lucide-react';
import type { AuditEntry, ClusterSnapshot, EvalRunResult } from '../types';
import {
  BASELINE_EVAL,
  GEMINI_SMOKE_EVAL,
  PHASE_06_TRIALS,
  PHASE_07_DEMO,
  VERIFIED_TRIALS,
  computeMeanDurationMs,
  computePassRatePct,
  formatDurationExact,
  formatDurationHuman,
} from '../utils/benchmarks';

interface Props {
  auditLogs: AuditEntry[];
  memory: ClusterSnapshot['memory'];
  onRunEval: () => Promise<EvalRunResult>;
}

const phase06MeanMs = computeMeanDurationMs(PHASE_06_TRIALS);
const baselinePassPct = computePassRatePct(BASELINE_EVAL.passed, BASELINE_EVAL.total);
const geminiSmokePassPct = computePassRatePct(GEMINI_SMOKE_EVAL.passed, GEMINI_SMOKE_EVAL.total);

export const EvalAndAuditTab: React.FC<Props> = ({ auditLogs, memory, onRunEval }) => {
  const [subTab, setSubTab] = useState<'eval' | 'memory' | 'audit'>('eval');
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

  const maxTrialMs = 15000;

  return (
    <div className="space-y-4">
      {/* Header + Sub-navigation */}
      <div className="rounded-xl border border-[#273444] bg-[#101722] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#273444] pb-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSubTab('eval')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                subTab === 'eval'
                  ? 'bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/30'
                  : 'text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" /> Evaluation &amp; Benchmarks
            </button>
            <button
              type="button"
              onClick={() => setSubTab('memory')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                subTab === 'memory'
                  ? 'bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/30'
                  : 'text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]'
              }`}
            >
              <Database className="h-3.5 w-3.5" /> Incident Memory ({memory.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                subTab === 'audit'
                  ? 'bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/30'
                  : 'text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]'
              }`}
            >
              <History className="h-3.5 w-3.5" /> Append-Only Audit Trail ({auditLogs.length})
            </button>
          </div>

          {subTab === 'eval' && (
            <button
              type="button"
              onClick={handleEval}
              disabled={running}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#9D8DF1] px-3 py-1.5 text-xs font-bold text-[#0B1018] transition hover:opacity-90 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? 'Running 5 Sim Scenarios...' : 'Run 5-Scenario Simulation Eval'}
            </button>
          )}
        </div>

        {/* EVALUATION TAB */}
        {subTab === 'eval' && (
          <div className="mt-4 space-y-5">
            {/* Verified Evidence Summary Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Deterministic Baseline ({BASELINE_EVAL.total} Cases)
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#46C98A]">
                  {BASELINE_EVAL.passed} / {BASELINE_EVAL.total} ({baselinePassPct}%)
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  Recorded in phase_05_eval_summary.json
                </div>
              </div>

              <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Gemini Smoke Eval ({GEMINI_SMOKE_EVAL.total} Cases)
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#E5AA57]">
                  {GEMINI_SMOKE_EVAL.passed} / {GEMINI_SMOKE_EVAL.total} ({geminiSmokePassPct}%)
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  Case 02 rejected by strict validator &amp; fell back safely
                </div>
              </div>

              <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Phase 06 Autonomous Trials
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#2DD4BF]">
                  {formatDurationHuman(phase06MeanMs)} mean
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  {PHASE_06_TRIALS.length}/{PHASE_06_TRIALS.length} verified · Exact:{' '}
                  {formatDurationExact(phase06MeanMs)}
                </div>
              </div>

              <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Phase 07 Customer Demo
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#46C98A]">
                  {PHASE_07_DEMO.ms.toFixed(2)} ms
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  {PHASE_07_DEMO.inc}: 12.39 ms → 502 → 8.21 ms
                </div>
              </div>
            </div>

            {/* Verified Trial Duration Chart + Comparative Empty State */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-7 rounded-lg border border-[#273444] bg-[#0B1018] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                    <BarChart3 className="h-4 w-4 text-[#2DD4BF]" />
                    Measured Autonomous Recovery Durations (ms)
                  </div>
                  <span className="text-[10px] font-mono text-[#94A3B8]">
                    Source: phase_06_experiments.json &amp; phase_07_demo.json
                  </span>
                </div>
                <div className="space-y-2.5">
                  {VERIFIED_TRIALS.map((t) => {
                    const pct = Math.min(100, Math.round((t.ms / maxTrialMs) * 100));
                    return (
                      <div key={t.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#F0F6FC]">
                            {t.label}{' '}
                            <span className="text-[11px] text-[#94A3B8]">({t.inc})</span>
                          </span>
                          <span className="font-mono font-bold text-[#2DD4BF]">
                            {t.ms.toFixed(2)} ms
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#141D2B]">
                          <div
                            className="h-full rounded-full bg-[#2DD4BF]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-5 rounded-lg border border-dashed border-[#273444] bg-[#0B1018] p-4 flex flex-col justify-center">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E5AA57]">
                  <Info className="h-4 w-4 shrink-0" />
                  Comparative benchmark not yet run
                </div>
                <p className="mt-2 text-xs text-[#94A3B8] leading-relaxed">
                  Head-to-head comparative trials (Manual Recovery vs. Heuristic Baseline vs.
                  Gemini-Assisted Autonomous Mode under identical fault injection) have not yet
                  been executed. Sentinel AI does not display synthetic or extrapolated comparison
                  charts.
                </p>
              </div>
            </div>

            {/* Live Interactive 5-Scenario Simulation Eval Result */}
            <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                  Interactive 5-Scenario Simulation Evaluation (Synthetic)
                </h3>
                <span className="text-[10px] font-mono text-[#94A3B8]">POST /api/eval/run</span>
              </div>
              {!evalResult ? (
                <p className="text-xs text-[#94A3B8]">
                  Click <strong className="text-[#F0F6FC]">Run 5-Scenario Simulation Eval</strong>{' '}
                  above to execute the 5 standardized chaos scenarios against the simulation engine.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#273444] bg-[#101722] p-3 text-xs">
                    <div>
                      Pass Rate:{' '}
                      <span className="font-mono font-bold text-[#46C98A]">
                        {evalResult.passed}/{evalResult.total} ({evalResult.pass_rate_pct}%)
                      </span>
                    </div>
                    <div>
                      Evaluation Type:{' '}
                      <span className="font-mono text-[#2DD4BF]">
                        {evalResult.evaluation_label ?? evalResult.model_mode}
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#273444] text-[11px] text-[#94A3B8] uppercase">
                        <tr>
                          <th className="py-2 pr-3">Scenario</th>
                          <th className="py-2 pr-3">Expected</th>
                          <th className="py-2 pr-3">Selected</th>
                          <th className="py-2 pr-3">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#273444]/60">
                        {evalResult.results.map((r) => (
                          <tr key={r.scenario_name}>
                            <td className="py-2 pr-3 font-medium text-[#F0F6FC]">
                              {r.scenario_name}
                            </td>
                            <td className="py-2 pr-3 font-mono text-[#94A3B8]">
                              {r.expected_action}
                            </td>
                            <td className="py-2 pr-3 font-mono text-[#2DD4BF]">
                              {r.actual_action ?? 'none'}
                            </td>
                            <td className="py-2 pr-3">
                              {r.passed ? (
                                <span className="inline-flex items-center gap-1 text-[#46C98A]">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#F07178]">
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
          </div>
        )}

        {/* MEMORY TAB */}
        {subTab === 'memory' && (
          <div className="mt-4 space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {memory.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No historical incidents archived yet.</p>
            ) : (
              memory.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-[#273444] bg-[#0B1018] p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#2DD4BF]">{m.id}</span>
                    <span
                      className={`font-mono font-semibold ${
                        m.outcome === 'resolved' ? 'text-[#46C98A]' : 'text-[#E5AA57]'
                      }`}
                    >
                      {m.outcome.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-1 font-medium text-[#F0F6FC]">{m.root_cause}</div>
                  <div className="mt-1 text-[11px] text-[#94A3B8]">
                    Service: <span className="font-mono">{m.service_id}</span> · Action:{' '}
                    <span className="font-mono">{m.action_taken}</span> · MTTR:{' '}
                    <span className="font-mono">{m.mttr_seconds}s</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* AUDIT TAB */}
        {subTab === 'audit' && (
          <div className="mt-4 space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No audit entries recorded yet.</p>
            ) : (
              auditLogs.map((a, idx) => (
                <div
                  key={`${a.id}-${idx}`}
                  className="rounded-lg border border-[#273444] bg-[#0B1018] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#F0F6FC]">{a.action}</span>
                      <span className="rounded bg-[#141D2B] px-1.5 py-0.5 text-[10px] font-mono text-[#94A3B8]">
                        {a.actor}
                      </span>
                      <span className="rounded bg-[#141D2B] px-1.5 py-0.5 text-[10px] font-mono text-[#2DD4BF]">
                        {a.outcome}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#94A3B8]">
                      {new Date(a.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="mt-1 text-[#94A3B8]">
                    Target: <span className="font-mono text-[#F0F6FC]">{a.target}</span> —{' '}
                    {a.details}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
