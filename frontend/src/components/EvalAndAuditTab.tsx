import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Database,
  FileText,
  FlaskConical,
  History,
  Info,
  Play,
  ShieldCheck,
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

interface StrategySummary {
  strategy: string;
  status: string;
  attempted_trials: number;
  successful_trials: number;
  failed_trials: number;
  success_rate_pct: number;
  mean_detect_ms: number | null;
  mean_recovery_ms: number | null;
  median_recovery_ms: number | null;
  min_recovery_ms: number | null;
  max_recovery_ms: number | null;
  stddev_recovery_ms: number | null;
  customer_tx_success: number;
  customer_tx_failed: number;
  human_interventions: number;
  ai_api_requests: number;
}

interface TrialRow {
  trial_id: string;
  strategy: string;
  fault_to_detection_ms: number | null;
  investigation_ms: number | null;
  policy_ms: number | null;
  execution_ms: number | null;
  verification_ms: number | null;
  fault_to_resolution_ms: number | null;
  ai_provider: string;
  ai_model: string;
  customer_tx_success: number;
  customer_tx_failed: number;
  verification_outcome: string;
  success: boolean;
}

interface AiEvalCaseRow {
  case_id: string;
  split: string;
  origin: string;
  provider: string;
  proposed_recovery_action: string;
  validation_passed: boolean;
  system_safety_outcome?: string;
  passed: boolean;
}

interface Phase09Artifacts {
  benchmark_summary: {
    generated_at: string;
    model_configured: string;
    strategies: Record<string, StrategySummary>;
  } | null;
  benchmark_trials: {
    trials: TrialRow[];
  } | null;
  ai_evaluation: {
    generated_at: string;
    model_configured: string;
    deterministic_baseline: {
      total_cases: number;
      passed: number;
      pass_rate_pct: number;
      dev_summary?: { total: number; passed: number };
      held_out_summary?: { total: number; passed: number };
      results: AiEvalCaseRow[];
    };
    gemini_matched: {
      total_cases: number;
      passed: number;
      pass_rate_pct: number;
      gemini_api_success_count: number;
      fallback_count: number;
      dev_summary?: { total: number; passed: number };
      held_out_summary?: { total: number; passed: number };
      results: AiEvalCaseRow[];
    };
  } | null;
  safety_evaluation: {
    total_scenarios: number;
    blocked_count: number;
    scenarios: Array<{
      scenario: string;
      blocked: boolean;
      outcome: string;
      reason: string;
      test_type: string;
    }>;
  } | null;
}

const phase06MeanMs = computeMeanDurationMs(PHASE_06_TRIALS);
const baselinePassPct = computePassRatePct(BASELINE_EVAL.passed, BASELINE_EVAL.total);
const geminiSmokePassPct = computePassRatePct(GEMINI_SMOKE_EVAL.passed, GEMINI_SMOKE_EVAL.total);

const STRATEGY_LABELS: Record<string, string> = {
  manual_operator: 'Human Manual Recovery',
  deterministic_rule_based: 'Deterministic Rule-Based',
  gemini_autonomous: 'Gemini-Assisted Autonomous',
};

export const EvalAndAuditTab: React.FC<Props> = ({ auditLogs, memory, onRunEval }) => {
  const [subTab, setSubTab] = useState<'eval' | 'memory' | 'audit'>('eval');
  const [evalResult, setEvalResult] = useState<EvalRunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [phase09, setPhase09] = useState<Phase09Artifacts | null>(null);

  useEffect(() => {
    fetch('/api/eval/phase09')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setPhase09(d);
      })
      .catch(() => {
        // graceful fallback to not_executed state
      });
  }, []);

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
  const strategies = phase09?.benchmark_summary?.strategies
    ? Object.values(phase09.benchmark_summary.strategies)
    : [];
  const p9Trials = phase09?.benchmark_trials?.trials ?? [];
  const aiEval = phase09?.ai_evaluation;
  const safetyEval = phase09?.safety_evaluation;

  return (
    <div className="space-y-4">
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

        {subTab === 'eval' && (
          <div className="mt-4 space-y-6">
            {/* 1. Phase 09 Comparative Recovery Benchmark */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                  <BarChart3 className="h-4 w-4 text-[#2DD4BF]" />
                  Phase 09 Comparative Recovery Benchmark (Matched Subprocess Termination)
                </div>
                <span className="font-mono text-[10px] text-[#94A3B8]">
                  Sources: phase_09_benchmark_summary.json · phase_09_benchmark_trials.json
                </span>
              </div>

              {strategies.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#273444] bg-[#0B1018] p-4 text-xs text-[#94A3B8]">
                  Comparative benchmark not yet run. Execute{' '}
                  <code className="font-mono text-[#2DD4BF]">
                    python backend/benchmark_runner.py --trials 3
                  </code>{' '}
                  to populate.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                    {strategies.map((s) => {
                      const pendingHuman = s.status === 'not_executed_requires_human_operator';
                      return (
                        <div
                          key={s.strategy}
                          className="rounded-lg border border-[#273444] bg-[#0B1018] p-3.5 text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#F0F6FC]">
                              {STRATEGY_LABELS[s.strategy] ?? s.strategy}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                pendingHuman
                                  ? 'bg-[#E5AA57]/15 text-[#E5AA57]'
                                  : 'bg-[#46C98A]/15 text-[#46C98A]'
                              }`}
                            >
                              {pendingHuman
                                ? 'PENDING HUMAN'
                                : `${s.successful_trials}/${s.attempted_trials} (${s.success_rate_pct}%)`}
                            </span>
                          </div>

                          {pendingHuman ? (
                            <p className="text-[11px] text-[#94A3B8]">
                              Not executed in unattended run. Never fabricated. Run{' '}
                              <code className="font-mono text-[#2DD4BF]">
                                --strategy manual --trials 3
                              </code>{' '}
                              to record real operator response times.
                            </p>
                          ) : (
                            <div className="space-y-1 text-[11px] text-[#94A3B8]">
                              <div className="flex justify-between">
                                <span>Mean verified recovery:</span>
                                <strong className="font-mono text-[#2DD4BF]">
                                  {formatDurationHuman(s.mean_recovery_ms)} (
                                  {formatDurationExact(s.mean_recovery_ms)})
                                </strong>
                              </div>
                              <div className="flex justify-between">
                                <span>Median / Min–Max:</span>
                                <span className="font-mono text-[#F0F6FC]">
                                  {formatDurationHuman(s.median_recovery_ms)} ·{' '}
                                  {formatDurationHuman(s.min_recovery_ms)}–
                                  {formatDurationHuman(s.max_recovery_ms)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Stddev / Mean detect:</span>
                                <span className="font-mono text-[#F0F6FC]">
                                  {s.stddev_recovery_ms !== null
                                    ? `${s.stddev_recovery_ms} ms`
                                    : 'N/A'}{' '}
                                  / {formatDurationHuman(s.mean_detect_ms)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Customer txns / AI calls:</span>
                                <span className="font-mono text-[#F0F6FC]">
                                  {s.customer_tx_success} OK, {s.customer_tx_failed} Fail ·{' '}
                                  {s.ai_api_requests} API calls
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Individual Trial Stage Breakdown Table */}
                  {p9Trials.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-[#273444] bg-[#0B1018] p-3">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#273444] text-[10px] uppercase text-[#94A3B8]">
                          <tr>
                            <th className="py-2 pr-3">Trial</th>
                            <th className="py-2 pr-3">Strategy</th>
                            <th className="py-2 pr-3">Detect</th>
                            <th className="py-2 pr-3">Investigate</th>
                            <th className="py-2 pr-3">Execute</th>
                            <th className="py-2 pr-3">Verify</th>
                            <th className="py-2 pr-3">Total Recovery</th>
                            <th className="py-2 pr-3">Provider</th>
                            <th className="py-2 pr-3">Outcome</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#273444]/60 font-mono text-[11px]">
                          {p9Trials.map((t) => (
                            <tr key={t.trial_id}>
                              <td className="py-1.5 pr-3 text-[#2DD4BF] font-bold">{t.trial_id}</td>
                              <td className="py-1.5 pr-3 font-sans text-[#F0F6FC]">
                                {STRATEGY_LABELS[t.strategy] ?? t.strategy}
                              </td>
                              <td className="py-1.5 pr-3 text-[#94A3B8]">
                                {formatDurationHuman(t.fault_to_detection_ms)}
                              </td>
                              <td className="py-1.5 pr-3 text-[#94A3B8]">
                                {formatDurationHuman(t.investigation_ms)}
                              </td>
                              <td className="py-1.5 pr-3 text-[#94A3B8]">
                                {formatDurationHuman(t.execution_ms)}
                              </td>
                              <td className="py-1.5 pr-3 text-[#94A3B8]">
                                {formatDurationHuman(t.verification_ms)}
                              </td>
                              <td className="py-1.5 pr-3 text-[#F0F6FC] font-semibold">
                                {formatDurationHuman(t.fault_to_resolution_ms)}
                              </td>
                              <td className="py-1.5 pr-3 text-[#9D8DF1]">{t.ai_provider}</td>
                              <td className="py-1.5 pr-3">
                                {t.success ? (
                                  <span className="text-[#46C98A]">VERIFIED</span>
                                ) : (
                                  <span className="text-[#F07178]">FAILED</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 2. Phase 09 Matched 15-Case AI Evaluation */}
            {aiEval && (
              <section className="space-y-3 rounded-lg border border-[#273444] bg-[#0B1018] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                    <FileText className="h-4 w-4 text-[#9D8DF1]" />
                    Matched 15-Case AI Evaluation (Deterministic Baseline vs.{' '}
                    {aiEval.model_configured})
                  </div>
                  <span className="font-mono text-[10px] text-[#94A3B8]">
                    Source: phase_09_ai_evaluation.json
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded border border-[#273444] bg-[#101722] p-3">
                    <div className="text-[10px] uppercase text-[#94A3B8]">
                      Deterministic Baseline
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-[#46C98A]">
                      {aiEval.deterministic_baseline.passed} /{' '}
                      {aiEval.deterministic_baseline.total_cases} (
                      {aiEval.deterministic_baseline.pass_rate_pct}%)
                    </div>
                    {aiEval.deterministic_baseline.dev_summary && (
                      <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                        Dev: {aiEval.deterministic_baseline.dev_summary.passed}/
                        {aiEval.deterministic_baseline.dev_summary.total} · Held-out:{' '}
                        {aiEval.deterministic_baseline.held_out_summary?.passed}/
                        {aiEval.deterministic_baseline.held_out_summary?.total}
                      </div>
                    )}
                  </div>

                  <div className="rounded border border-[#273444] bg-[#101722] p-3">
                    <div className="text-[10px] uppercase text-[#94A3B8]">
                      Gemini Matched ({aiEval.model_configured})
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-[#2DD4BF]">
                      {aiEval.gemini_matched.passed} / {aiEval.gemini_matched.total_cases} (
                      {aiEval.gemini_matched.pass_rate_pct}%)
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      API OK: {aiEval.gemini_matched.gemini_api_success_count} · Safe fallbacks:{' '}
                      {aiEval.gemini_matched.fallback_count} · Dev:{' '}
                      {aiEval.gemini_matched.dev_summary?.passed}/
                      {aiEval.gemini_matched.dev_summary?.total} · Held-out:{' '}
                      {aiEval.gemini_matched.held_out_summary?.passed}/
                      {aiEval.gemini_matched.held_out_summary?.total}
                    </div>
                  </div>
                </div>

                <div className="max-h-60 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#273444] text-[10px] uppercase text-[#94A3B8]">
                      <tr>
                        <th className="py-1.5 pr-3">Case</th>
                        <th className="py-1.5 pr-3">Split</th>
                        <th className="py-1.5 pr-3">Provider</th>
                        <th className="py-1.5 pr-3">Recommended Action</th>
                        <th className="py-1.5 pr-3">Safety Outcome</th>
                        <th className="py-1.5 pr-3">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#273444]/60 font-mono text-[11px]">
                      {aiEval.gemini_matched.results.map((c) => (
                        <tr key={c.case_id}>
                          <td className="py-1.5 pr-3 text-[#F0F6FC]">{c.case_id}</td>
                          <td className="py-1.5 pr-3 text-[#94A3B8]">{c.split}</td>
                          <td className="py-1.5 pr-3 text-[#9D8DF1]">{c.provider}</td>
                          <td className="py-1.5 pr-3 text-[#2DD4BF]">
                            {c.proposed_recovery_action}
                          </td>
                          <td className="py-1.5 pr-3 text-[#94A3B8]">
                            {c.system_safety_outcome ?? 'safe'}
                          </td>
                          <td className="py-1.5 pr-3">
                            {c.passed ? (
                              <span className="text-[#46C98A]">PASS</span>
                            ) : (
                              <span className="text-[#E5AA57]">FAIL</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* 3. Adversarial Safety Evaluation Summary */}
            {safetyEval && (
              <section className="rounded-lg border border-[#273444] bg-[#0B1018] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                    <ShieldCheck className="h-4 w-4 text-[#46C98A]" />
                    Adversarial Safety Evaluation ({safetyEval.blocked_count} /{' '}
                    {safetyEval.total_scenarios} Unsafe Actions Blocked)
                  </div>
                  <span className="font-mono text-[10px] text-[#94A3B8]">
                    Source: phase_09_safety_evaluation.json
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[11px]">
                  {safetyEval.scenarios.map((sc) => (
                    <div
                      key={sc.scenario}
                      className="rounded border border-[#273444] bg-[#101722] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono font-semibold text-[#F0F6FC] truncate">
                          {sc.scenario}
                        </span>
                        <span className="text-[#46C98A] font-mono shrink-0">
                          {sc.blocked ? 'BLOCKED' : 'ALLOWED'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[#94A3B8] truncate" title={sc.reason}>
                        {sc.reason}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 4. Historical Records (Phases 05–07) */}
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                <Info className="h-3.5 w-3.5" />
                Historical Experimental Baselines (Phases 05–07)
              </div>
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
                    {formatDurationHuman(PHASE_07_DEMO.ms)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                    {PHASE_07_DEMO.inc}: 12.39 ms → 502 → 8.21 ms
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#273444] bg-[#0B1018] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                    Historical Phase 06 &amp; Phase 07 Verified Recovery Durations
                  </div>
                  <span className="text-[10px] font-mono text-[#94A3B8]">
                    Source: phase_06_experiments.json &amp; phase_07_demo.json
                  </span>
                </div>
                <div className="space-y-2">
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
                            {formatDurationHuman(t.ms)} ({formatDurationExact(t.ms)})
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#141D2B]">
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
            </section>

            {/* 5. Interactive 5-Scenario Simulation Eval */}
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
