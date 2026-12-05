import React from 'react';
import type { ServiceNode } from '../types';

interface Props {
  services: ServiceNode[];
  selectedServiceId: string;
  onSelectService: (id: string) => void;
  blastRadius?: string[];
}

const NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  'api-gateway': { x: 310, y: 46 },
  'auth-service': { x: 145, y: 155 },
  'checkout-service': { x: 475, y: 155 },
  'payment-worker': { x: 545, y: 270 },
  'cache-redis': { x: 115, y: 270 },
  'inventory-db': { x: 325, y: 270 },
};

const STATUS_STYLE: Record<string, { ring: string; fill: string; dot: string; text: string }> = {
  healthy: { ring: '#10b981', fill: '#064e3b', dot: '#34d399', text: 'text-emerald-400' },
  degraded: { ring: '#f59e0b', fill: '#78350f', dot: '#fbbf24', text: 'text-amber-400' },
  critical: { ring: '#ef4444', fill: '#7f1d1d', dot: '#f87171', text: 'text-rose-400' },
  recovering: { ring: '#06b6d4', fill: '#164e63', dot: '#22d3ee', text: 'text-cyan-400' },
};

export const TopologyGraph: React.FC<Props> = ({
  services,
  selectedServiceId,
  onSelectService,
  blastRadius = [],
}) => {
  const byId = Object.fromEntries(services.map((s) => [s.id, s]));

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-200 uppercase">
            Simulated Service Dependency Map
          </h2>
          <p className="text-xs text-slate-400">
            Click any node to inspect telemetry, logs, and blast radius
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Healthy
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Degraded
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Critical
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" /> Recovering
          </span>
        </div>
      </div>

      <svg viewBox="0 0 650 325" className="w-full h-72 select-none">
        <defs>
          <marker id="arrow-ok" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#475569" />
          </marker>
          <marker id="arrow-err" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#f43f5e" />
          </marker>
        </defs>

        {/* Edges */}
        {services.map((svc) => {
          const from = NODE_POSITIONS[svc.id];
          if (!from) return null;
          return svc.dependencies.map((depId) => {
            const to = NODE_POSITIONS[depId];
            const dep = byId[depId];
            if (!to || !dep) return null;
            const isImpacted =
              svc.status !== 'healthy' ||
              dep.status !== 'healthy' ||
              (blastRadius.includes(svc.id) && blastRadius.includes(depId));
            return (
              <line
                key={`${svc.id}-${depId}`}
                x1={from.x}
                y1={from.y + 24}
                x2={to.x}
                y2={to.y - 26}
                stroke={isImpacted ? '#f43f5e' : '#334155'}
                strokeWidth={isImpacted ? 2.2 : 1.5}
                strokeDasharray={isImpacted ? '5 4' : undefined}
                markerEnd={isImpacted ? 'url(#arrow-err)' : 'url(#arrow-ok)'}
              />
            );
          });
        })}

        {/* Nodes */}
        {services.map((svc) => {
          const pos = NODE_POSITIONS[svc.id];
          if (!pos) return null;
          const style = STATUS_STYLE[svc.status] ?? STATUS_STYLE.healthy;
          const isSelected = svc.id === selectedServiceId;
          const inBlast = blastRadius.includes(svc.id);

          return (
            <g
              key={svc.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectService(svc.id)}
              className="cursor-pointer"
            >
              {isSelected && (
                <rect
                  x={-84}
                  y={-28}
                  width={168}
                  height={56}
                  rx={12}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              )}
              <rect
                x={-78}
                y={-23}
                width={156}
                height={46}
                rx={10}
                fill="#0f172a"
                stroke={inBlast ? '#f43f5e' : style.ring}
                strokeWidth={inBlast ? 2.2 : 1.6}
              />
              <circle cx={-60} cy={-5} r={5} fill={style.dot} />
              <text
                x={-48}
                y={-2}
                fill="#f8fafc"
                fontSize="11.5"
                fontWeight="600"
              >
                {svc.name}
              </text>
              <text x={-64} y={14} fill="#94a3b8" fontSize="9.5">
                {svc.latency_ms.toFixed(0)}ms · {svc.error_rate_pct.toFixed(1)}% err · {svc.replicas}x
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
