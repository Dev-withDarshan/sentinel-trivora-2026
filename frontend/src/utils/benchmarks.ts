export interface TrialRecord {
  label: string;
  ms: number;
  inc: string;
}

export const PHASE_06_TRIALS: TrialRecord[] = [
  { label: 'Phase 06 Trial 1', ms: 12698.35, inc: 'Autonomous (Gemini)' },
  { label: 'Phase 06 Trial 2', ms: 13391.75, inc: 'Autonomous (Gemini)' },
  { label: 'Phase 06 Trial 3', ms: 9082.92, inc: 'Autonomous (Gemini)' },
];

export const PHASE_07_DEMO: TrialRecord = {
  label: 'Phase 07 Demo',
  ms: 11195.37,
  inc: 'LIVE-INC-EF0858',
};

export const VERIFIED_TRIALS: TrialRecord[] = [...PHASE_06_TRIALS, PHASE_07_DEMO];

export const BASELINE_EVAL = { passed: 15, total: 15 };
export const GEMINI_SMOKE_EVAL = { passed: 2, total: 3 };

export function computeMeanDurationMs(trials: TrialRecord[]): number {
  if (trials.length === 0) return 0;
  const total = trials.reduce((acc, t) => acc + t.ms, 0);
  return Number((total / trials.length).toFixed(2));
}

export function computePassRatePct(passed: number, total: number): number {
  if (total <= 0) return 0;
  return Number(((passed / total) * 100).toFixed(1));
}

export function formatDurationHuman(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return 'N/A';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatDurationExact(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return 'N/A';
  return `${Number(ms).toFixed(2)} ms`;
}
