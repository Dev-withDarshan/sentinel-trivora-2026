import React, { useState } from 'react';
import { Activity, Cpu, Gauge, HardDrive } from 'lucide-react';
import type { LiveLabIncident } from '../types';

export interface LiveTelemetrySample {
  timestamp: string;
  tsMs: number;
  orderCpuPct: number | null;
  paymentCpuPct: number | null;
  orderMemMib: number | null;
  paymentMemMib: number | null;
  orderLatencyMs: number | null;
  paymentLatencyMs: number | null;
  orderAvailPct: number | null;
  paymentAvailPct: number | null;
}

interface Props {
  samples: LiveTelemetrySample[];
  labActive: boolean;
  telemetryStale: boolean;
  incidents: LiveLabIncident[];
}

interface ChartConfig {
  id: string;
  title: string;
  unit: string;
  accentColor: string;
  icon: typeof Cpu;
  yMin?: number;
  yMax?: number;
  getOrder: (s: LiveTelemetrySample) => number | null;
  getPayment: (s: LiveTelemetrySample) => number | null;
  formatVal: (v: number | null) => string;
}

const CHARTS: ChartConfig[] = [
  {
    id: 'cpu',
    title: 'Per-process CPU utilization',
    unit: '%',
    accentColor: '#2DD4BF',
    icon: Cpu,
    yMin: 0,
    getOrder: (s) => s.orderCpuPct,
    getPayment: (s) => s.paymentCpuPct,
    formatVal: (v) => (v === null ? '—' : `${v.toFixed(1)}%`),
  },
  {
    id: 'memory',
    title: 'Memory consumption',
    unit: 'MiB',
    accentColor: '#9D8DF1',
    icon: HardDrive,
    yMin: 0,
    getOrder: (s) => s.orderMemMib,
    getPayment: (s) => s.paymentMemMib,
    formatVal: (v) => (v === null ? '—' : `${v.toFixed(1)} MiB`),
  },
  {
    id: 'latency',
    title: 'HTTP probe latency',
    unit: 'ms',
    accentColor: '#E5AA57',
    icon: Gauge,
    yMin: 0,
    getOrder: (s) => s.orderLatencyMs,
    getPayment: (s) => s.paymentLatencyMs,
    formatVal: (v) => (v === null ? '—' : `${v.toFixed(1)} ms`),
  },
  {
    id: 'availability',
    title: 'Health-probe success rate',
    unit: '%',
    accentColor: '#46C98A',
    icon: Activity,
    yMin: 0,
    yMax: 100,
    getOrder: (s) => s.orderAvailPct,
    getPayment: (s) => s.paymentAvailPct,
    formatVal: (v) => (v === null ? '—' : `${v.toFixed(1)}%`),
  },
];

const W = 440;
const H = 128;
const PAD = { top: 10, right: 10, bottom: 20, left: 40 };

function buildSegments(
  samples: LiveTelemetrySample[],
  getter: (s: LiveTelemetrySample) => number | null,
  xScale: (i: number) => number,
  yScale: (v: number) => number
): string[] {
  const paths: string[] = [];
  let current: string[] = [];
  samples.forEach((s, i) => {
    const val = getter(s);
    if (val === null || Number.isNaN(val)) {
      if (current.length > 0) {
        paths.push(current.join(' '));
        current = [];
      }
      return;
    }
    const cmd = current.length === 0 ? 'M' : 'L';
    current.push(`${cmd}${xScale(i).toFixed(1)},${yScale(val).toFixed(1)}`);
  });
  if (current.length > 0) paths.push(current.join(' '));
  return paths;
}

export const LiveTelemetryCharts: React.FC<Props> = ({
  samples,
  labActive,
  telemetryStale,
  incidents,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const firstTs = samples[0]?.tsMs ?? 0;
  const lastTs = samples[samples.length - 1]?.tsMs ?? 0;

  // Map incident failure/recovery timestamps onto the active sample window
  const markers =
    samples.length >= 2 && lastTs > firstTs
      ? incidents.flatMap((inc) => {
          const items: Array<{ x: number; kind: 'failure' | 'recovery'; label: string }> = [];
          const detMs = Date.parse(inc.detected_at);
          if (!Number.isNaN(detMs) && detMs >= firstTs && detMs <= lastTs) {
            items.push({
              x: PAD.left + ((detMs - firstTs) / (lastTs - firstTs)) * innerW,
              kind: 'failure',
              label: `${inc.id} detected`,
            });
          }
          if (inc.resolved_at) {
            const resMs = Date.parse(inc.resolved_at);
            if (!Number.isNaN(resMs) && resMs >= firstTs && resMs <= lastTs) {
              items.push({
                x: PAD.left + ((resMs - firstTs) / (lastTs - firstTs)) * innerW,
                kind: 'recovery',
                label: `${inc.id} resolved`,
              });
            }
          }
          return items;
        })
      : [];

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {CHARTS.map((cfg) => {
        const orderVals = samples.map(cfg.getOrder).filter((v): v is number => v !== null);
        const payVals = samples.map(cfg.getPayment).filter((v): v is number => v !== null);
        const allVals = [...orderVals, ...payVals];

        const latestSample = samples[samples.length - 1];
        const activeSample = hoverIdx !== null && samples[hoverIdx] ? samples[hoverIdx] : latestSample;

        const minV = cfg.yMin !== undefined ? cfg.yMin : allVals.length ? Math.min(...allVals) : 0;
        const rawMax = cfg.yMax !== undefined ? cfg.yMax : allVals.length ? Math.max(...allVals) : 100;
        const maxV = rawMax <= minV ? minV + 10 : cfg.yMax !== undefined ? cfg.yMax : rawMax * 1.15;

        const xScale = (i: number) =>
          samples.length <= 1 ? PAD.left + innerW / 2 : PAD.left + (i / (samples.length - 1)) * innerW;
        const yScale = (v: number) =>
          PAD.top + innerH - Math.max(0, Math.min(1, (v - minV) / (maxV - minV))) * innerH;

        const orderPaths = buildSegments(samples, cfg.getOrder, xScale, yScale);
        const payPaths = buildSegments(samples, cfg.getPayment, xScale, yScale);

        const ticks = [minV, minV + (maxV - minV) / 2, maxV];

        const Icon = cfg.icon;
        return (
          <div
            key={cfg.id}
            style={{ borderTopColor: cfg.accentColor }}
            className="rounded border border-[#273444] border-t-2 bg-[#101722] px-3.5 py-2.5"
          >
            {/* Header + Legend */}
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5" style={{ color: cfg.accentColor }} />
                <h3 className="text-xs font-semibold text-[#F0F6FC]">{cfg.title}</h3>
                <span className="font-mono text-[10px] text-[#94A3B8]">({cfg.unit})</span>
                {telemetryStale && labActive && (
                  <span className="rounded border border-[#E5AA57]/50 bg-[#E5AA57]/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#E5AA57]">
                    Stale
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
                  <span>order-api</span>
                  <span className="font-semibold text-[#2DD4BF]">
                    {activeSample ? cfg.formatVal(cfg.getOrder(activeSample)) : '—'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="h-2 w-2 rounded-full bg-[#9D8DF1]" />
                  <span>payment</span>
                  <span className="font-semibold text-[#9D8DF1]">
                    {activeSample ? cfg.formatVal(cfg.getPayment(activeSample)) : '—'}
                  </span>
                </span>
              </div>
            </div>

            {/* Chart or Honest Empty State */}
            {!labActive || samples.length === 0 ? (
              <div className="flex h-[128px] flex-col items-center justify-center rounded border border-dashed border-[#273444] bg-[#0B1018]/70 px-4 text-center">
                <div className="text-xs font-medium text-[#CBD5E1]">
                  {!labActive
                    ? 'Live Infrastructure Lab inactive'
                    : 'Awaiting measured probe samples'}
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                  {!labActive
                    ? 'Start Live Operations to stream real subprocess telemetry.'
                    : 'Measurements appear as /healthz and psutil probes complete.'}
                </div>
              </div>
            ) : (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-[128px] w-full overflow-visible select-none"
                  onMouseLeave={() => setHoverIdx(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * W;
                    const clamped = Math.max(PAD.left, Math.min(W - PAD.right, relX));
                    const ratio = (clamped - PAD.left) / innerW;
                    const idx = Math.round(ratio * Math.max(0, samples.length - 1));
                    setHoverIdx(idx);
                  }}
                >
                  {/* Gridlines */}
                  {ticks.map((t, idx) => {
                    const y = yScale(t);
                    return (
                      <g key={idx}>
                        <line
                          x1={PAD.left}
                          y1={y}
                          x2={W - PAD.right}
                          y2={y}
                          stroke="#1B2533"
                          strokeWidth="1"
                        />
                        <text
                          x={PAD.left - 6}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-[#64748B] font-mono text-[9px]"
                        >
                          {t >= 100 ? Math.round(t) : t.toFixed(0)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Failure / Recovery Markers */}
                  {markers.map((m, idx) => (
                    <g key={`${m.label}-${idx}`}>
                      <line
                        x1={m.x}
                        y1={PAD.top}
                        x2={m.x}
                        y2={H - PAD.bottom}
                        stroke={m.kind === 'failure' ? '#F07178' : '#46C98A'}
                        strokeWidth="1"
                        strokeDasharray="3 2"
                      />
                      <circle
                        cx={m.x}
                        cy={PAD.top + 3}
                        r="2.5"
                        fill={m.kind === 'failure' ? '#F07178' : '#46C98A'}
                      >
                        <title>{m.label}</title>
                      </circle>
                    </g>
                  ))}

                  {/* Series Paths */}
                  {orderPaths.map((d, idx) => (
                    <path
                      key={`o-${idx}`}
                      d={d}
                      fill="none"
                      stroke="#2DD4BF"
                      strokeWidth="1.75"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {payPaths.map((d, idx) => (
                    <path
                      key={`p-${idx}`}
                      d={d}
                      fill="none"
                      stroke="#9D8DF1"
                      strokeWidth="1.75"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}

                  {/* Hover Crosshair */}
                  {hoverIdx !== null && samples[hoverIdx] && (
                    <g>
                      <line
                        x1={xScale(hoverIdx)}
                        y1={PAD.top}
                        x2={xScale(hoverIdx)}
                        y2={H - PAD.bottom}
                        stroke="#475569"
                        strokeWidth="1"
                      />
                      {cfg.getOrder(samples[hoverIdx]) !== null && (
                        <circle
                          cx={xScale(hoverIdx)}
                          cy={yScale(cfg.getOrder(samples[hoverIdx])!)}
                          r="3"
                          fill="#2DD4BF"
                          stroke="#0F1622"
                          strokeWidth="1.5"
                        />
                      )}
                      {cfg.getPayment(samples[hoverIdx]) !== null && (
                        <circle
                          cx={xScale(hoverIdx)}
                          cy={yScale(cfg.getPayment(samples[hoverIdx])!)}
                          r="3"
                          fill="#9D8DF1"
                          stroke="#0F1622"
                          strokeWidth="1.5"
                        />
                      )}
                    </g>
                  )}

                  {/* X-axis Timestamps */}
                  {samples[0] && (
                    <text
                      x={PAD.left}
                      y={H - 4}
                      textAnchor="start"
                      className="fill-[#64748B] font-mono text-[9px]"
                    >
                      {new Date(samples[0].timestamp).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </text>
                  )}
                  {hoverIdx !== null && samples[hoverIdx] ? (
                    <text
                      x={PAD.left + innerW / 2}
                      y={H - 4}
                      textAnchor="middle"
                      className="fill-[#E2E8F0] font-mono text-[9px]"
                    >
                      {new Date(samples[hoverIdx].timestamp).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </text>
                  ) : null}
                  {samples.length > 1 && latestSample && (
                    <text
                      x={W - PAD.right}
                      y={H - 4}
                      textAnchor="end"
                      className="fill-[#64748B] font-mono text-[9px]"
                    >
                      {new Date(latestSample.timestamp).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </text>
                  )}
                </svg>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
