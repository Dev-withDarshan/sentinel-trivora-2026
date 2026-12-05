import { useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Bot,
  Cloud,
  Flame,
  FlaskConical,
  History,
  Layers,
  RefreshCw,
  Server,
  Shield,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { CustomerStorefront } from './components/CustomerStorefront';
import { EvalAndAuditTab } from './components/EvalAndAuditTab';
import { IncidentPanel } from './components/IncidentPanel';
import { IncidentTimeMachine } from './components/IncidentTimeMachine';
import { LiveLabPanel } from './components/LiveLabPanel';
import { MetricsChart } from './components/MetricsChart';
import { TopologyGraph } from './components/TopologyGraph';
import { TrustCenterPanel } from './components/TrustCenterPanel';
import type { ClusterSnapshot, EvalRunResult } from './types';

const CHAOS_BUTTONS = [
  { id: 'memory_leak', label: 'Memory Leak (Payment)', color: 'hover:border-amber-500/60 hover:text-amber-300' },
  { id: 'traffic_spike', label: 'Traffic Spike (Gateway)', color: 'hover:border-cyan-500/60 hover:text-cyan-300' },
  { id: 'auth_latency', label: 'Cache Storm (Auth)', color: 'hover:border-indigo-500/60 hover:text-indigo-300' },
  { id: 'bad_deployment', label: 'Bad Canary (Approval)', color: 'hover:border-rose-500/60 hover:text-rose-300' },
  { id: 'db_pool_exhaustion', label: 'DB Pool Exhaust (Approval)', color: 'hover:border-orange-500/60 hover:text-orange-300' },
];

export default function App() {
  const isCustomerStandalone =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'customer';

  const [snapshot, setSnapshot] = useState<ClusterSnapshot | null>(null);
  const [workspace, setWorkspace] = useState<
    'live_lab' | 'replay' | 'trust' | 'customer' | 'eval' | 'simulation'
  >('live_lab');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('api-gateway');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [logFilterService, setLogFilterService] = useState<string>('all');
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let pollTimer: number | null = null;

    const fetchState = async () => {
      try {
        const res = await fetch('/api/state');
        if (res.ok) {
          const data: ClusterSnapshot = await res.json();
          setSnapshot(data);
        }
      } catch {
        // ignore transient startup errors
      }
    };

    const connectWs = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/ws/stream`);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const data: ClusterSnapshot = JSON.parse(ev.data);
          setSnapshot(data);
        } catch {
          // ignore malformed frames
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        pollTimer = window.setInterval(fetchState, 2000);
      };
    };

    fetchState();
    connectWs();

    return () => {
      ws?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, []);

  const authHeaders = () => {
    const tok = (sessionStorage.getItem('sentinel_operator_token') ?? '').trim();
    return {
      'Content-Type': 'application/json',
      ...(tok ? { 'X-Operator-Token': tok } : {}),
    };
  };

  const injectChaos = async (chaosType: string) => {
    await fetch('/api/chaos/inject', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ chaos_type: chaosType }),
    });
  };

  const resetCluster = async () => {
    await fetch('/api/chaos/reset', { method: 'POST', headers: authHeaders() });
  };

  const toggleMode = async () => {
    if (!snapshot) return;
    const next = snapshot.analytics.operation_mode === 'autonomous' ? 'assisted' : 'autonomous';
    await fetch('/api/mode', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ mode: next }),
    });
  };

  const approveIncident = async (id: string, actionIndex = 0) => {
    await fetch(`/api/incidents/${id}/approve`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action_index: actionIndex }),
    });
  };

  const rejectIncident = async (id: string) => {
    await fetch(`/api/incidents/${id}/reject`, { method: 'POST', headers: authHeaders() });
  };

  const runEval = async (): Promise<EvalRunResult> => {
    const res = await fetch('/api/eval/run', { method: 'POST', headers: authHeaders() });
    return res.json();
  };

  const services = snapshot?.services ?? [];
  const selectedService = services.find((s) => s.id === selectedServiceId) ?? services[0];
  const activeIncident =
    snapshot?.incidents.find((i) => i.id === selectedIncidentId) ?? snapshot?.incidents[0] ?? null;
  const blastRadius =
    activeIncident && activeIncident.status !== 'resolved'
      ? activeIncident.diagnosis?.blast_radius ?? []
      : [];

  const healthyCount = services.filter((s) => s.status === 'healthy').length;
  const filteredLogs = (snapshot?.logs ?? []).filter((l) =>
    logFilterService === 'all' ? true : l.service_id === logFilterService
  );

  if (isCustomerStandalone) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <CustomerStorefront standalone />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 shadow-lg shadow-cyan-500/20">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">SENTINEL AI</h1>
                <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  AUTONOMOUS RESILIENCE ENGINE
                </span>
              </div>
              <p className="text-xs text-slate-400">Don&apos;t just detect failures. Heal them.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                wsConnected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {wsConnected ? 'Live Telemetry' : 'Polling'}
            </span>

            <span className="flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-indigo-300">
              <Bot className="h-3.5 w-3.5" />
              AI: {snapshot?.analytics.ai_mode === 'live-gemini' ? 'Live Gemini' : 'Local Analyzer'}
            </span>

            {workspace === 'simulation' && (
              <button
                onClick={toggleMode}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold transition ${
                  snapshot?.analytics.operation_mode === 'autonomous'
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                    : 'border-orange-500/40 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                Sandbox Mode: {snapshot?.analytics.operation_mode === 'autonomous' ? 'Autonomous' : 'Assisted'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4">
        {/* Workspace Navigation */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            onClick={() => setWorkspace('live_lab')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'live_lab'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="h-3.5 w-3.5" /> Live Operations
          </button>
          <button
            onClick={() => setWorkspace('replay')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'replay'
                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Incident Replay
          </button>
          <button
            onClick={() => setWorkspace('trust')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'trust'
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Recovery Trust Center
          </button>
          <button
            onClick={() => setWorkspace('customer')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'customer'
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cloud className="h-3.5 w-3.5" /> Customer Demo (CloudStore)
          </button>
          <button
            onClick={() => setWorkspace('eval')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'eval'
                ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" /> Evaluation &amp; Audit
          </button>
          <button
            onClick={() => setWorkspace('simulation')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              workspace === 'simulation'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" /> Simulation Sandbox
          </button>
        </div>

        {workspace === 'live_lab' && (
          <LiveLabPanel
            liveLab={snapshot?.live_lab}
            operatorAuthConfigured={Boolean(snapshot?.operator_auth_configured)}
          />
        )}
        {workspace === 'replay' && <IncidentTimeMachine />}
        {workspace === 'trust' && <TrustCenterPanel />}
        {workspace === 'customer' && <CustomerStorefront />}
        {workspace === 'eval' && (
          <EvalAndAuditTab
            auditLogs={snapshot?.audit_logs ?? []}
            memory={snapshot?.memory ?? []}
            onRunEval={runEval}
          />
        )}
        {workspace === 'simulation' && (
          <>
            {/* Simulation Sandbox KPI Bar */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400 uppercase">Simulated Cluster Health</div>
                <div className="mt-1 text-xl font-bold text-emerald-400">
                  {healthyCount}/{services.length}{' '}
                  <span className="text-xs font-normal text-slate-400">healthy</span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400 uppercase">Simulated Avg MTTR</div>
                <div className="mt-1 font-mono text-xl font-bold text-cyan-400">
                  {snapshot?.analytics.mttr_seconds ?? 0}s
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400 uppercase">Auto-Healed / Approved</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-100">
                  {snapshot?.analytics.auto_healed_count ?? 0}{' '}
                  <span className="text-sm text-slate-500">/</span>{' '}
                  {snapshot?.analytics.human_approved_count ?? 0}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400 uppercase">Est. Downtime Saved</div>
                <div className="mt-1 font-mono text-xl font-bold text-indigo-400">
                  {snapshot?.analytics.estimated_downtime_prevented_min ?? 0}m
                </div>
              </div>
              <div className="col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 sm:col-span-1">
                <div className="text-[11px] text-slate-400 uppercase">Est. SLA Benchmark</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-400">
                  ${(snapshot?.analytics.estimated_sla_saved_usd ?? 0).toLocaleString()}
                </div>
              </div>
            </section>

            {/* Simulation Sandbox Chaos Lab */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-orange-400" />
                  <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                    Simulation Sandbox Chaos Lab
                  </span>
                  <span className="hidden text-xs text-slate-400 sm:inline">
                    — Inject synthetic faults into simulated services to test autonomous workflows
                  </span>
                </div>
                <button
                  onClick={resetCluster}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                >
                  <RefreshCw className="h-3 w-3" /> Reset All Healthy
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {CHAOS_BUTTONS.map((btn) => (
                  <button
                    key={btn.id}
                    onClick={() => injectChaos(btn.id)}
                    className={`rounded-lg border border-slate-700/80 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition ${btn.color}`}
                  >
                    + {btn.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Predictive Failure Warnings */}
            {snapshot && snapshot.predictive_warnings.length > 0 && (
              <section className="rounded-xl border border-amber-500/40 bg-amber-950/20 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <AlertOctagon className="h-4 w-4 shrink-0" />
                  <span>Predictive Failure Early Warning (Simulation):</span>
                  <span className="font-normal text-amber-200">
                    {snapshot.predictive_warnings[0].message}
                  </span>
                </div>
              </section>
            )}

            {/* Main Operations Grid */}
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <TopologyGraph
                  services={services}
                  selectedServiceId={selectedServiceId}
                  onSelectService={setSelectedServiceId}
                  blastRadius={blastRadius}
                />
                <MetricsChart service={selectedService} />

                {/* Simulated Structured Logs */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                      <Terminal className="h-4 w-4 text-cyan-400" />
                      Simulated Telemetry &amp; Log Stream
                    </h3>
                    <select
                      value={logFilterService}
                      onChange={(e) => setLogFilterService(e.target.value)}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-300"
                    >
                      <option value="all">All Services</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="max-h-52 space-y-1 overflow-y-auto font-mono text-[11px]">
                    {filteredLogs.slice(0, 25).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-start gap-2 rounded bg-slate-950/70 px-2 py-1"
                      >
                        <span className="shrink-0 text-slate-500">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1 font-semibold ${
                            log.level === 'CRITICAL'
                              ? 'bg-rose-500/20 text-rose-400'
                              : log.level === 'ERROR'
                                ? 'bg-red-500/15 text-red-400'
                                : log.level === 'WARN'
                                  ? 'bg-amber-500/15 text-amber-400'
                                  : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {log.level}
                        </span>
                        <span className="shrink-0 text-cyan-400">{log.service_id}</span>
                        <span className="text-slate-300 break-all">{log.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <IncidentPanel
                  incidents={snapshot?.incidents ?? []}
                  selectedIncidentId={selectedIncidentId}
                  onSelectIncident={setSelectedIncidentId}
                  onApprove={approveIncident}
                  onReject={rejectIncident}
                />
              </div>
            </section>
          </>
        )}

        <footer className="flex items-center justify-between border-t border-slate-900 pt-3 pb-6 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-cyan-500" />
            TRIVORA 2026 — Project Sentinel AI
          </span>
          <span>FastAPI · React · TypeScript · Tailwind · Google Gemini</span>
        </footer>
      </main>
    </div>
  );
}
