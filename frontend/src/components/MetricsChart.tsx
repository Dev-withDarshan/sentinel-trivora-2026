import React from 'react';
import type { ServiceNode } from '../types';

interface Props {
  service: ServiceNode | undefined;
}

const Sparkline: React.FC<{
  data: number[];
  color: string;
  label: string;
  unit: string;
  current: number;
}> = ({ data, color, label, unit, current }) => {
  const width = 220;
  const height = 48;
  const maxVal = Math.max(...data, 1);
  const minVal = Math.min(...data, 0);
  const range = Math.max(maxVal - minVal, 1);

  const points = data
    .map((v, idx) => {
      const x = data.length <= 1 ? width : (idx / (data.length - 1)) * width;
      const y = height - ((v - minVal) / range) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-3">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-semibold text-slate-100">
          {current.toFixed(1)}
          {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-12 w-full overflow-visible">
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={points}
        />
      </svg>
    </div>
  );
};

export const MetricsChart: React.FC<Props> = ({ service }) => {
  if (!service) return null;
  const hist = service.history.slice(-30);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">
            {service.name}{' '}
            <span className="ml-1.5 rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-cyan-300">
              {service.version}
            </span>
          </h3>
          <p className="text-xs text-slate-400">
            Tier: {service.tier} · Replicas: {service.replicas} · Uptime: {service.uptime_pct}%
            {service.circuit_breaker_open ? ' · Circuit Breaker OPEN' : ''}
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
            service.status === 'healthy'
              ? 'bg-emerald-500/15 text-emerald-400'
              : service.status === 'degraded'
                ? 'bg-amber-500/15 text-amber-400'
                : service.status === 'recovering'
                  ? 'bg-cyan-500/15 text-cyan-400'
                  : 'bg-rose-500/15 text-rose-400'
          }`}
        >
          {service.status}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Sparkline
          label="Latency"
          unit="ms"
          current={service.latency_ms}
          data={hist.map((h) => h.latency_ms)}
          color="#38bdf8"
        />
        <Sparkline
          label="Error Rate"
          unit="%"
          current={service.error_rate_pct}
          data={hist.map((h) => h.error_rate_pct)}
          color="#f43f5e"
        />
        <Sparkline
          label="CPU"
          unit="%"
          current={service.cpu_pct}
          data={hist.map((h) => h.cpu_pct)}
          color="#a78bfa"
        />
        <Sparkline
          label="Memory"
          unit="%"
          current={service.memory_pct}
          data={hist.map((h) => h.memory_pct)}
          color="#fbbf24"
        />
      </div>
    </div>
  );
};
