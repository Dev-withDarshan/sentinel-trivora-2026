import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FastForward,
  History,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';

interface ArchivedIncident {
  incident_id: string;
  title: string;
  suspected_component: string;
  severity: string;
  status: string;
  lifecycle_state: string;
  detected_at: string;
  first_observed_failure_at: string;
  resolved_at: string | null;
  customer_impact: string;
  provenance: string;
  summary: Record<string, unknown>;
}

interface ReplayEvent {
  event_id: string;
  incident_id: string;
  seq_num: number;
  event_type: string;
  timestamp: string;
  elapsed_ms: number;
  data: Record<string, unknown>;
}

const EVENT_TITLES: Record<string, string> = {
  incident_detected: 'Incident detected',
  investigation_started: 'Gemini investigation started',
  investigation_completed: 'Investigation completed',
  policy_evaluated: 'Safety policy evaluated',
  approval_requested: 'Copilot approval requested',
  approval_granted: 'Operator approval granted',
  recovery_started: 'Authorized recovery started',
  recovery_executed: 'Recovery execution completed',
  verification_completed: 'Independent verification completed',
  incident_resolved: 'Incident verified resolved',
  incident_escalated: 'Incident escalated',
};

function formatEventTitle(eventType: string): string {
  if (EVENT_TITLES[eventType]) return EVENT_TITLES[eventType];
  const spaced = eventType.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const IncidentTimeMachine: React.FC = () => {
  const [incidents, setIncidents] = useState<ArchivedIncident[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [replayInc, setReplayInc] = useState<ArchivedIncident | null>(null);
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/live-lab/replay/incidents');
      if (res.ok) {
        const data = await res.json();
        setIncidents(data.incidents ?? []);
        if (!selectedId && data.incidents?.length > 0) {
          setSelectedId(data.incidents[0].incident_id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setPlaying(false);
    setCursor(0);
    setShowRawJson(false);
    fetch(`/api/live-lab/replay/incidents/${selectedId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setReplayInc(d.incident);
          setEvents(d.events ?? []);
          setCursor(0);
        }
      });
  }, [selectedId]);

  useEffect(() => {
    if (!playing || events.length === 0) return;
    if (cursor >= events.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setCursor((c) => Math.min(events.length - 1, c + 1));
    }, Math.round(1200 / speed));
    return () => clearTimeout(timer);
  }, [playing, cursor, events.length, speed]);

  const currentEvent = events[cursor] ?? null;
  const d = currentEvent?.data ?? {};

  const structuredFields: Array<{ label: string; value: string }> = currentEvent
    ? [
        {
          label: 'Affected service',
          value: String(
            d.service ??
              d.target ??
              d.suspected_component ??
              replayInc?.suspected_component ??
              'N/A'
          ),
        },
        ...(d.observed_symptoms || d.evidence_ids
          ? [
              {
                label: 'Observed evidence',
                value: Array.isArray(d.observed_symptoms)
                  ? d.observed_symptoms.join('; ')
                  : Array.isArray(d.evidence_ids)
                    ? d.evidence_ids.join(', ')
                    : String(d.observed_symptoms ?? d.evidence_ids),
              },
            ]
          : []),
        ...(d.primary_root_cause_hypothesis || d.incident_summary || d.provider
          ? [
              {
                label: 'Investigation result',
                value: [
                  d.provider ? `[${d.provider}]` : '',
                  d.primary_root_cause_hypothesis ?? d.incident_summary ?? '',
                ]
                  .filter(Boolean)
                  .join(' '),
              },
            ]
          : []),
        ...(d.policy_status || d.status || d.explanation
          ? [
              {
                label: 'Safety decision',
                value: [d.policy_status ?? d.status ?? '', d.explanation ?? '']
                  .filter(Boolean)
                  .join(' — '),
              },
            ]
          : []),
        ...(d.action || d.action_id || d.new_pid
          ? [
              {
                label: 'Recovery execution',
                value: [
                  d.action ? String(d.action) : '',
                  d.action_id ? `(${d.action_id})` : '',
                  d.new_pid ? `New PID ${d.new_pid}` : '',
                ]
                  .filter(Boolean)
                  .join(' '),
              },
            ]
          : []),
        ...(d.verified !== undefined || d.summary
          ? [
              {
                label: 'Verification outcome',
                value: `${d.verified === true ? 'Verified' : d.verified === false ? 'Failed' : ''} ${
                  d.summary ? String(d.summary) : ''
                }`.trim(),
              },
            ]
          : []),
        ...(d.message && !d.summary
          ? [{ label: 'Recorded detail', value: String(d.message) }]
          : []),
      ]
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#273444] bg-[#101722] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <History className="h-4 w-4 text-[#9D8DF1]" />
            <h2 className="text-sm font-bold tracking-wide text-[#F0F6FC] uppercase">
              Incident Time Machine
            </h2>
            <span className="rounded-full border border-[#9D8DF1]/30 bg-[#9D8DF1]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#9D8DF1] uppercase">
              Historical Replay · Read-Only
            </span>
          </div>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Step through archived SQLite incident timelines (Detection → Gemini Investigation →
            Policy Gate → Execution → Independent Verification) without mutating live infrastructure.
          </p>
        </div>

        <button
          type="button"
          onClick={loadList}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#273444] bg-[#141D2B] px-3 py-1.5 text-xs font-semibold text-[#F0F6FC] hover:border-[#2DD4BF]/50 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Archive
        </button>
      </div>

      {incidents.length === 0 ? (
        <div className="rounded-xl border border-[#273444] bg-[#101722] p-6 text-center text-xs text-[#94A3B8]">
          No archived Live Lab incidents recorded yet. Trigger a real incident in Live Operations to
          populate persistent replay history.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Archived Incident List */}
          <div className="lg:col-span-4 rounded-xl border border-[#273444] bg-[#101722] p-3 space-y-2">
            <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Archived Incidents ({incidents.length})
            </div>
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {incidents.map((inc) => {
                const active = inc.incident_id === selectedId;
                return (
                  <button
                    key={inc.incident_id}
                    type="button"
                    onClick={() => setSelectedId(inc.incident_id)}
                    className={`w-full text-left rounded-lg border p-3 transition-colors ${
                      active
                        ? 'border-[#2DD4BF]/60 bg-[#141D2B]'
                        : 'border-[#273444] bg-[#0B1018] hover:border-[#273444]/80 hover:bg-[#141D2B]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#2DD4BF]">
                        {inc.incident_id}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          inc.status === 'resolved'
                            ? 'bg-[#46C98A]/15 text-[#46C98A]'
                            : 'bg-[#E5AA57]/15 text-[#E5AA57]'
                        }`}
                      >
                        {inc.status}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-[#F0F6FC] line-clamp-2">
                      {inc.title}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#94A3B8]">
                      <span className="font-mono">{inc.suspected_component}</span>
                      <span>{new Date(inc.detected_at).toLocaleTimeString()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Replay Stage */}
          <div className="lg:col-span-8 space-y-4">
            {replayInc && (
              <div className="rounded-xl border border-[#273444] bg-[#101722] p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#273444] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#2DD4BF]">
                        {replayInc.incident_id}
                      </span>
                      <span className="rounded bg-[#141D2B] px-2 py-0.5 text-[10px] font-mono text-[#94A3B8]">
                        Historical · {replayInc.provenance}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[#F0F6FC]">{replayInc.title}</h3>
                    {replayInc.customer_impact && (
                      <p className="mt-0.5 text-xs text-[#94A3B8]">
                        Historical impact: {replayInc.customer_impact}
                      </p>
                    )}
                  </div>
                  <div className="text-right text-[11px] text-[#94A3B8] font-mono">
                    <div>Final state: {replayInc.lifecycle_state}</div>
                    {replayInc.summary?.recovery_duration_ms != null && (
                      <div
                        title={`Exact: ${formatDurationExact(Number(replayInc.summary.recovery_duration_ms))}`}
                        className="text-[#46C98A]"
                      >
                        Verified in {formatDurationHuman(Number(replayInc.summary.recovery_duration_ms))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Transport Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#273444] bg-[#0B1018] px-3 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Jump to start"
                      onClick={() => {
                        setPlaying(false);
                        setCursor(0);
                      }}
                      className="rounded-md border border-[#273444] bg-[#141D2B] p-1.5 text-[#F0F6FC] hover:border-[#2DD4BF]/50"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Previous event"
                      onClick={() => {
                        setPlaying(false);
                        setCursor((c) => Math.max(0, c - 1));
                      }}
                      className="rounded-md border border-[#273444] bg-[#141D2B] p-1.5 text-[#F0F6FC] hover:border-[#2DD4BF]/50"
                    >
                      <Rewind className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={playing ? 'Pause replay' : 'Play replay'}
                      onClick={() => setPlaying((p) => !p)}
                      disabled={events.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#2DD4BF] px-3 py-1.5 text-xs font-bold text-[#0B1018] hover:opacity-90 disabled:opacity-50"
                    >
                      {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {playing ? 'Pause' : 'Play'}
                    </button>
                    <button
                      type="button"
                      aria-label="Next event"
                      onClick={() => {
                        setPlaying(false);
                        setCursor((c) => Math.min(events.length - 1, c + 1));
                      }}
                      className="rounded-md border border-[#273444] bg-[#141D2B] p-1.5 text-[#F0F6FC] hover:border-[#2DD4BF]/50"
                    >
                      <FastForward className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Jump to end"
                      onClick={() => {
                        setPlaying(false);
                        setCursor(Math.max(0, events.length - 1));
                      }}
                      className="rounded-md border border-[#273444] bg-[#141D2B] p-1.5 text-[#F0F6FC] hover:border-[#2DD4BF]/50"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#94A3B8]">Speed:</span>
                    {[0.5, 1, 2].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                          speed === s
                            ? 'bg-[#2DD4BF]/20 text-[#2DD4BF] border border-[#2DD4BF]/40'
                            : 'bg-[#141D2B] text-[#94A3B8] border border-[#273444]'
                        }`}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scrubber */}
                {events.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
                      <span>
                        Event {cursor + 1} of {events.length}
                      </span>
                      <span>
                        Elapsed: +{currentEvent ? formatDurationHuman(currentEvent.elapsed_ms) : '0 ms'}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Incident timeline scrubber"
                      min={0}
                      max={Math.max(0, events.length - 1)}
                      value={cursor}
                      onChange={(e) => {
                        setPlaying(false);
                        setCursor(Number(e.target.value));
                      }}
                      className="w-full accent-[#2DD4BF]"
                    />
                  </div>
                )}

                {/* Event Steps + Structured Event Details */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                  <div className="md:col-span-5 space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {events.map((ev, idx) => (
                      <button
                        key={ev.event_id}
                        type="button"
                        onClick={() => {
                          setPlaying(false);
                          setCursor(idx);
                        }}
                        className={`w-full text-left rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                          idx === cursor
                            ? 'border-[#2DD4BF] bg-[#141D2B] text-[#F0F6FC]'
                            : idx < cursor
                              ? 'border-[#273444] bg-[#0B1018] text-[#94A3B8]'
                              : 'border-[#273444]/60 bg-[#0B1018]/60 text-[#64748B]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate">
                            {formatEventTitle(ev.event_type)}
                          </span>
                          <span className="font-mono text-[10px] shrink-0">
                            +{formatDurationHuman(ev.elapsed_ms)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="md:col-span-7 rounded-lg border border-[#273444] bg-[#0B1018] p-3.5 space-y-3">
                    {currentEvent ? (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#273444] pb-2">
                          <div>
                            <div className="text-sm font-semibold text-[#2DD4BF]">
                              {formatEventTitle(currentEvent.event_type)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#94A3B8]">
                              {new Date(currentEvent.timestamp).toLocaleString()} · Elapsed +
                              {formatDurationExact(currentEvent.elapsed_ms)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowRawJson((v) => !v)}
                            className="inline-flex items-center gap-1 rounded border border-[#273444] bg-[#141D2B] px-2 py-1 text-[11px] text-[#94A3B8] hover:text-[#F0F6FC]"
                          >
                            Raw JSON
                            {showRawJson ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        <dl className="space-y-2 text-xs">
                          {structuredFields.map((item) => (
                            <div key={item.label} className="rounded bg-[#101722] px-2.5 py-2">
                              <dt className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                                {item.label}
                              </dt>
                              <dd className="mt-0.5 text-[#F0F6FC]">{item.value}</dd>
                            </div>
                          ))}
                        </dl>

                        {showRawJson && (
                          <pre className="max-h-48 overflow-auto rounded border border-[#273444] bg-[#101722] p-2.5 font-mono text-[11px] text-[#94A3B8] whitespace-pre-wrap">
                            {JSON.stringify(currentEvent.data, null, 2)}
                          </pre>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-[#94A3B8]">No event selected.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
