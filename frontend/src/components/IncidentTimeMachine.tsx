import React, { useEffect, useState } from 'react';
import { FastForward, History, Pause, Play, RefreshCw, Rewind, SkipBack, SkipForward } from 'lucide-react';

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

export const IncidentTimeMachine: React.FC = () => {
  const [incidents, setIncidents] = useState<ArchivedIncident[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [replayInc, setReplayInc] = useState<ArchivedIncident | null>(null);
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [loading, setLoading] = useState(false);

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-slate-900/80 p-4">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-bold tracking-wide text-indigo-300 uppercase">
              Incident Time Machine
            </h2>
            <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-200 uppercase">
              REPLAY MODE · READ-ONLY
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Scrub through persisted SQLite incident events. Read-only: never executes recovery or
            calls Gemini.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
          >
            {incidents.length === 0 && <option value="">No archived incidents yet</option>}
            {incidents.map((i) => (
              <option key={i.incident_id} value={i.incident_id}>
                {i.incident_id} · {i.lifecycle_state} · {new Date(i.detected_at).toLocaleTimeString()}
              </option>
            ))}
          </select>
          <button
            onClick={loadList}
            disabled={loading}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {!replayInc || events.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
          No recorded incident events selected yet. Trigger and resolve a Live Lab incident first,
          then click Refresh.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Incident Summary & Provenance */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono font-bold text-cyan-300">{replayInc.incident_id}</span>
                <span className="ml-2 font-semibold text-slate-100">{replayInc.title}</span>
              </div>
              <div className="flex gap-2">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  Provenance: {replayInc.provenance}
                </span>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                  Outcome: {replayInc.lifecycle_state}
                </span>
              </div>
            </div>
            <div className="text-slate-400">
              First failure: {new Date(replayInc.first_observed_failure_at).toLocaleString()} ·
              Impact: {replayInc.customer_impact}
            </div>
          </div>

          {/* Playback Controls & Scrubber */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setPlaying(false);
                    setCursor(0);
                  }}
                  className="rounded border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
                  title="Jump to start"
                >
                  <Rewind className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => {
                    setPlaying(false);
                    setCursor((c) => Math.max(0, c - 1));
                  }}
                  className="rounded border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
                  title="Previous event"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setPlaying((p) => !p)}
                  className="flex items-center gap-1 rounded bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button
                  onClick={() => {
                    setPlaying(false);
                    setCursor((c) => Math.min(events.length - 1, c + 1));
                  }}
                  className="rounded border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
                  title="Next event"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setSpeed((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
                  className="flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-300"
                >
                  <FastForward className="h-3 w-3" /> {speed}x
                </button>
              </div>

              <div className="font-mono text-xs text-cyan-300">
                Event {cursor + 1} / {events.length} · Elapsed: +
                {currentEvent?.elapsed_ms ?? 0} ms
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, events.length - 1)}
              value={cursor}
              onChange={(e) => {
                setPlaying(false);
                setCursor(Number(e.target.value));
              }}
              className="w-full accent-indigo-500"
            />
          </div>

          {/* Current Event Frame */}
          {currentEvent && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-5">
                <h3 className="mb-2 text-xs font-semibold text-slate-400 uppercase">
                  Recorded Event Timeline
                </h3>
                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {events.map((ev, idx) => (
                    <button
                      key={ev.event_id}
                      onClick={() => {
                        setPlaying(false);
                        setCursor(idx);
                      }}
                      className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                        idx === cursor
                          ? 'border-indigo-500/60 bg-indigo-500/15 text-slate-100'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex justify-between font-mono text-[10px]">
                        <span className="text-cyan-300">
                          #{ev.seq_num} {ev.event_type}
                        </span>
                        <span className="text-slate-500">+{ev.elapsed_ms}ms</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-7">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200 uppercase">
                    Historical Stage Payload ({currentEvent.event_type})
                  </h3>
                  <span className="font-mono text-[11px] text-slate-400">
                    {currentEvent.event_id} · {new Date(currentEvent.timestamp).toLocaleString()}
                  </span>
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                  {JSON.stringify(currentEvent.data, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
