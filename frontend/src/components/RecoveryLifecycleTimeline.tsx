import React from 'react';
import { CheckCircle2, Circle, Clock } from 'lucide-react';
import type { LiveLabIncident } from '../types';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';

interface Props {
  incident: LiveLabIncident | null;
  compact?: boolean;
}

const STAGES: Array<{ key: string; label: string }> = [
  { key: 'DETECTED', label: 'Detected' },
  { key: 'INVESTIGATING', label: 'Gemini Investigation' },
  { key: 'INVESTIGATION_VALIDATED', label: 'Validated' },
  { key: 'POLICY_CHECKING', label: 'Safety Check' },
  { key: 'EXECUTING', label: 'Restart Executing' },
  { key: 'VERIFYING', label: 'Independent Verify' },
  { key: 'RESOLVED', label: 'Resolved' },
];

export const RecoveryLifecycleTimeline: React.FC<Props> = ({ incident, compact = false }) => {
  const state = incident?.lifecycle_state ?? 'IDLE';
  const activeIdx = STAGES.findIndex((s) => s.key === state);
  const totalMs = incident?.stage_timings_ms?.fault_to_resolution_ms ?? null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Recovery Lifecycle {incident ? `· ${incident.id}` : ''}
        </span>
        {totalMs !== null && (
          <span
            title={`Exact: ${formatDurationExact(totalMs)}`}
            className="inline-flex items-center gap-1 rounded-full border border-[#46C98A]/40 bg-[#46C98A]/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#46C98A]"
          >
            <Clock className="h-3 w-3" />
            Verified in {formatDurationHuman(totalMs)}
          </span>
        )}
      </div>

      {/* Connected Horizontal Stepper */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {STAGES.map((stage, idx) => {
          const completed =
            state === 'RESOLVED' ? true : activeIdx >= 0 && idx < activeIdx;
          const current = activeIdx === idx && state !== 'RESOLVED';
          const blockedOrEscalated =
            (state === 'BLOCKED' || state === 'ESCALATED') && idx === 3;

          return (
            <div key={stage.key} className="relative flex items-center gap-2">
              <div
                className={`flex w-full items-center gap-1.5 rounded-lg border px-2 py-1.5 ${
                  compact ? 'text-[11px]' : 'text-xs'
                } ${
                  completed
                    ? 'border-[#46C98A]/50 bg-[#46C98A]/10 text-[#46C98A]'
                    : current
                      ? 'border-[#2DD4BF] bg-[#2DD4BF]/15 text-[#2DD4BF] font-semibold'
                      : blockedOrEscalated
                        ? 'border-[#F07178]/50 bg-[#F07178]/10 text-[#F07178]'
                        : 'border-[#273444] bg-[#0B1018] text-[#64748B]'
                }`}
              >
                {completed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Circle className="h-3 w-3 shrink-0" />
                )}
                <span className="truncate">{stage.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
