import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Circle, Clock, X } from 'lucide-react';
import type { LiveLabIncident } from '../types';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';

interface Props {
  incident: LiveLabIncident | null;
  compact?: boolean;
}

const STAGES: Array<{ key: string; label: string; phases: string[] }> = [
  { key: 'DETECTED', label: 'Detected', phases: ['detection'] },
  { key: 'INVESTIGATING', label: 'Gemini Investigation', phases: ['investigating'] },
  {
    key: 'INVESTIGATION_VALIDATED',
    label: 'Validated',
    phases: ['investigation_validated'],
  },
  {
    key: 'POLICY_CHECKING',
    label: 'Safety Check',
    phases: ['policy_checking', 'blocked', 'awaiting_approval', 'rejected', 'approved'],
  },
  { key: 'EXECUTING', label: 'Restart Executing', phases: ['executing', 'recovery_started'] },
  {
    key: 'VERIFYING',
    label: 'Independent Verify',
    phases: ['verifying', 'verification_failed'],
  },
  { key: 'RESOLVED', label: 'Resolved', phases: ['resolved'] },
];

export const RecoveryLifecycleTimeline: React.FC<Props> = ({ incident, compact = false }) => {
  const [selectedStageKey, setSelectedStageKey] = useState<string | null>(null);
  const state = incident?.lifecycle_state ?? 'IDLE';
  const activeIdx = STAGES.findIndex((s) => s.key === state);
  const totalMs = incident?.stage_timings_ms?.fault_to_resolution_ms ?? null;

  const selectedStage = STAGES.find((s) => s.key === selectedStageKey) ?? null;
  const timeline = incident?.timeline ?? [];
  const matchingEvents = selectedStage
    ? timeline.filter((t) => selectedStage.phases.includes(t.phase))
    : [];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Recovery Lifecycle {incident ? `· ${incident.id}` : ''}
          {incident && (
            <span className="ml-2 font-normal normal-case text-[#64748B]">
              (Click any stage to inspect its reasoning &amp; evidence)
            </span>
          )}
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

      {/* Connected Responsive Stepper — zero label truncation */}
      <div className="flex flex-wrap items-center gap-2">
        {STAGES.map((stage, idx) => {
          const completed =
            state === 'RESOLVED' ? true : activeIdx >= 0 && idx < activeIdx;
          const current = activeIdx === idx && state !== 'RESOLVED';
          const blockedOrEscalated =
            (state === 'BLOCKED' || state === 'ESCALATED') && idx === 3;
          const isSelected = selectedStageKey === stage.key;

          return (
            <button
              key={stage.key}
              type="button"
              disabled={!incident}
              aria-expanded={isSelected}
              onClick={() =>
                setSelectedStageKey((prev) => (prev === stage.key ? null : stage.key))
              }
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                compact ? 'text-[11px]' : 'text-xs'
              } ${
                !incident ? 'cursor-default opacity-70' : 'cursor-pointer hover:brightness-110'
              } ${
                completed
                  ? 'border-[#46C98A]/50 bg-[#46C98A]/10 text-[#46C98A]'
                  : current
                    ? 'border-[#2DD4BF] bg-[#2DD4BF]/15 text-[#2DD4BF] font-semibold'
                    : blockedOrEscalated
                      ? 'border-[#F07178]/50 bg-[#F07178]/10 text-[#F07178]'
                      : 'border-[#273444] bg-[#0B1018] text-[#94A3B8]'
              } ${isSelected ? 'ring-1 ring-[#2DD4BF]' : ''}`}
            >
              {completed ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Circle className="h-3 w-3 shrink-0" />
              )}
              <span>{stage.label}</span>
              {incident &&
                (isSelected ? (
                  <ChevronUp className="h-3 w-3 opacity-80" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-60" />
                ))}
            </button>
          );
        })}
      </div>

      {/* Expandable Stage History & Reasoning Drawer */}
      {incident && selectedStage && (
        <div className="rounded border border-[#273444] bg-[#0B1018] p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-2">
            <div className="font-semibold text-[#F0F6FC]">
              Stage Detail: <span className="text-[#2DD4BF]">{selectedStage.label}</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedStageKey(null)}
              aria-label="Close stage detail"
              className="rounded p-0.5 text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {matchingEvents.length > 0 ? (
            <div className="space-y-1.5">
              {matchingEvents.map((ev, i) => (
                <div
                  key={`${ev.phase}-${i}`}
                  className="rounded border border-[#1E293B] bg-[#101722] px-2.5 py-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                    <span className="font-mono text-[#2DD4BF]">{ev.actor}</span>
                    <span className="font-mono">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[#E2E8F0]">{ev.message}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-[#94A3B8]">
              This stage has not recorded a timeline event yet for {incident.id}.
            </div>
          )}

          {/* Stage-specific observed evidence & conclusion */}
          {selectedStage.key === 'DETECTED' && (
            <div className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div>
                <span className="text-[#94A3B8]">Suspected component:</span>{' '}
                <span className="font-mono text-[#F0F6FC]">{incident.suspected_component}</span>
                {incident.detection_delay_ms !== null &&
                  incident.detection_delay_ms !== undefined && (
                    <span className="ml-2 font-mono text-[#2DD4BF]">
                      (Detected in {incident.detection_delay_ms} ms)
                    </span>
                  )}
              </div>
              {incident.observed_symptoms?.length > 0 && (
                <div>
                  <span className="text-[#94A3B8]">Observed symptoms:</span>{' '}
                  {incident.observed_symptoms.join(' · ')}
                </div>
              )}
            </div>
          )}

          {selectedStage.key === 'INVESTIGATING' && (
            <div className="text-[11px] text-[#CBD5E1]">
              <span className="text-[#94A3B8]">Evidence records supplied:</span>{' '}
              <span className="font-mono text-[#F0F6FC]">
                {incident.evidence_snapshot?.evidence_records?.length ?? 0} records
              </span>
              {incident.stage_timings_ms?.detection_to_investigation_ms !== undefined && (
                <span className="ml-2 font-mono text-[#2DD4BF]">
                  (Queued in {incident.stage_timings_ms.detection_to_investigation_ms} ms)
                </span>
              )}
            </div>
          )}

          {selectedStage.key === 'INVESTIGATION_VALIDATED' && incident.investigation && (
            <div className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div>
                <span className="text-[#94A3B8]">Provider / Model:</span>{' '}
                <span className="font-mono text-[#9D8DF1]">
                  {incident.investigation.provider} ({incident.investigation.model_id})
                </span>
                {incident.investigation.latency_ms !== null &&
                  incident.investigation.latency_ms !== undefined && (
                    <span className="ml-2 font-mono text-[#94A3B8]">
                      · {incident.investigation.latency_ms} ms
                    </span>
                  )}
              </div>
              <div>
                <span className="text-[#94A3B8]">Root cause hypothesis:</span>{' '}
                {incident.investigation.primary_root_cause_hypothesis}
              </div>
              <div>
                <span className="text-[#94A3B8]">Proposed action:</span>{' '}
                <span className="font-mono text-[#46C98A]">
                  {incident.investigation.proposed_recovery_action}
                </span>{' '}
                on <span className="font-mono">{incident.investigation.recovery_target}</span>
              </div>
              {incident.investigation.supporting_evidence_ids?.length > 0 && (
                <div className="font-mono text-[10px] text-[#94A3B8]">
                  Cited evidence: {incident.investigation.supporting_evidence_ids.join(', ')}
                </div>
              )}
            </div>
          )}

          {selectedStage.key === 'POLICY_CHECKING' && incident.policy_decision && (
            <div className="space-y-1.5 text-[11px]">
              <div className="text-[#CBD5E1]">
                <span className="text-[#94A3B8]">Decision:</span>{' '}
                <span
                  className={`font-mono font-semibold ${
                    incident.policy_decision.status === 'allow'
                      ? 'text-[#46C98A]'
                      : incident.policy_decision.status === 'approval_required'
                        ? 'text-[#E5AA57]'
                        : 'text-[#F07178]'
                  }`}
                >
                  {incident.policy_decision.status.toUpperCase()}
                </span>{' '}
                — {incident.policy_decision.explanation}
              </div>
              {incident.policy_decision.checks?.length > 0 && (
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {incident.policy_decision.checks.map((chk) => (
                    <div
                      key={chk.rule}
                      className="flex items-start gap-1.5 rounded border border-[#1E293B] bg-[#101722] px-2 py-1 font-mono text-[10px]"
                    >
                      <span className={chk.passed ? 'text-[#46C98A]' : 'text-[#F07178]'}>
                        {chk.passed ? 'PASS' : 'FAIL'}
                      </span>
                      <span className="text-[#CBD5E1]">{chk.rule}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedStage.key === 'EXECUTING' && (
            <div className="text-[11px] text-[#CBD5E1]">
              <span className="text-[#94A3B8]">Recovery attempts:</span>{' '}
              <span className="font-mono text-[#F0F6FC]">{incident.recovery_attempts ?? 0}</span>
              {incident.stage_timings_ms?.execution_ms !== undefined && (
                <span className="ml-2 font-mono text-[#2DD4BF]">
                  · Subprocess restart completed in {incident.stage_timings_ms.execution_ms} ms
                </span>
              )}
            </div>
          )}

          {selectedStage.key === 'VERIFYING' && incident.verification_result && (
            <div className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div>
                <span className="text-[#94A3B8]">Checks passed:</span>{' '}
                <span className="font-mono font-semibold text-[#46C98A]">
                  {incident.verification_result.consecutive_passed}/
                  {incident.verification_result.consecutive_required}
                </span>
                {incident.stage_timings_ms?.verification_ms !== undefined && (
                  <span className="ml-2 font-mono text-[#94A3B8]">
                    ({incident.stage_timings_ms.verification_ms} ms)
                  </span>
                )}
              </div>
              <div>{incident.verification_result.summary}</div>
            </div>
          )}

          {selectedStage.key === 'RESOLVED' && (
            <div className="text-[11px] text-[#CBD5E1]">
              <span className="text-[#94A3B8]">Final status:</span>{' '}
              <span className="font-mono font-semibold text-[#46C98A]">
                {incident.lifecycle_state}
              </span>
              {totalMs !== null && (
                <span className="ml-2 font-mono text-[#2DD4BF]">
                  · Total fault-to-resolution: {formatDurationHuman(totalMs)} ({formatDurationExact(totalMs)})
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
