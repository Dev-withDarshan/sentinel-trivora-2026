import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BASELINE_EVAL,
  GEMINI_SMOKE_EVAL,
  PHASE_06_TRIALS,
  PHASE_07_DEMO,
  computeMeanDurationMs,
  computePassRatePct,
} from '../src/utils/benchmarks.ts';

const SRC_DIR = path.resolve(import.meta.dirname, '../src');

test('Phase 06 benchmark mean is derived dynamically as 11724.34 ms', () => {
  const mean = computeMeanDurationMs(PHASE_06_TRIALS);
  assert.equal(mean, 11724.34);
  assert.equal(computeMeanDurationMs([]), 0);
  assert.equal(PHASE_07_DEMO.ms, 11195.37);
});

test('Evaluation pass rate calculations are accurate', () => {
  assert.equal(computePassRatePct(BASELINE_EVAL.passed, BASELINE_EVAL.total), 100);
  assert.equal(computePassRatePct(GEMINI_SMOKE_EVAL.passed, GEMINI_SMOKE_EVAL.total), 66.7);
  assert.equal(computePassRatePct(0, 0), 0);
});

test('No hardcoded 12219.25 remains in frontend/src', () => {
  const checkDir = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        checkDir(full);
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        const text = fs.readFileSync(full, 'utf8');
        assert.equal(
          text.includes('12219.25'),
          false,
          `Found outdated 12219.25 in ${entry.name}`
        );
      }
    }
  };
  checkDir(SRC_DIR);
});

test('LiveLabPanel enforces confirmation dialogs and incident-bound verification', () => {
  const liveLabSrc = fs.readFileSync(path.join(SRC_DIR, 'components/LiveLabPanel.tsx'), 'utf8');
  assert.match(liveLabSrc, /confirmDialog === 'autonomous'|setConfirmDialog\('autonomous'\)/);
  assert.match(liveLabSrc, /confirmDialog === 'chaos_stop'|setConfirmDialog\('chaos_stop'\)/);
  assert.match(liveLabSrc, /displayedIncident\.verification_result/);
  assert.doesNotMatch(liveLabSrc, /liveLab\?\.last_verification/);
});

test('App shell preserves standalone customer route, Theater mode, and synthetic label', () => {
  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.tsx'), 'utf8');
  assert.match(appSrc, /view.*===.*'customer'/);
  assert.match(appSrc, /Demonstration Theater/);
  assert.match(appSrc, /Simulation Sandbox — Synthetic Telemetry/i);
  assert.match(appSrc, /Emergency Stop/);
});

test('OverviewWorkspace and LiveTelemetryCharts enforce honest telemetry and 4 charts', () => {
  const overviewSrc = fs.readFileSync(path.join(SRC_DIR, 'components/OverviewWorkspace.tsx'), 'utf8');
  const chartsSrc = fs.readFileSync(path.join(SRC_DIR, 'components/LiveTelemetryCharts.tsx'), 'utf8');
  assert.match(overviewSrc, /Operational Overview/);
  assert.match(overviewSrc, /Monitored services/);
  assert.match(chartsSrc, /Per-process CPU utilization/);
  assert.match(chartsSrc, /Memory consumption/);
  assert.match(chartsSrc, /HTTP probe latency/);
  assert.match(chartsSrc, /Health-probe success rate/);
  assert.match(chartsSrc, /Live Infrastructure Lab inactive/);
});
