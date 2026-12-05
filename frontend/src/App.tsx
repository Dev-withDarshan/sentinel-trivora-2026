import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Columns2,
  Flame,
  FlaskConical,
  History,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import { BrandMark } from './components/BrandMark';
import { CustomerStorefront } from './components/CustomerStorefront';
import { EvalAndAuditTab } from './components/EvalAndAuditTab';
import { IncidentPanel } from './components/IncidentPanel';
import { IncidentTimeMachine } from './components/IncidentTimeMachine';
import { LiveLabPanel } from './components/LiveLabPanel';
import type { LiveTelemetrySample } from './components/LiveTelemetryCharts';
import { MetricsChart } from './components/MetricsChart';
import { OverviewWorkspace } from './components/OverviewWorkspace';
import { RecoveryLifecycleTimeline } from './components/RecoveryLifecycleTimeline';
import { TopologyGraph } from './components/TopologyGraph';
import { TrustCenterPanel } from './components/TrustCenterPanel';
import type { ClusterSnapshot, EvalRunResult } from './types';
import { formatDurationExact, formatDurationHuman } from './utils/benchmarks';

type WorkspaceId =
  | 'overview'
  | 'live_lab'
  | 'replay'
  | 'trust'
  | 'eval'
  | 'customer'
  | 'simulation';

const CHAOS_BUTTONS = [
  { id: 'memory_leak', label: 'Memory Leak (Payment)', color: 'hover:border-[#E5AA57]/60 hover:text-[#E5AA57]' },
  { id: 'traffic_spike', label: 'Traffic Spike (Gateway)', color: 'hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF]' },
  { id: 'auth_latency', label: 'Cache Storm (Auth)', color: 'hover:border-[#9D8DF1]/60 hover:text-[#9D8DF1]' },
  { id: 'bad_deployment', label: 'Bad Canary (Approval)', color: 'hover:border-[#F07178]/60 hover:text-[#F07178]' },
  { id: 'db_pool_exhaustion', label: 'DB Pool Exhaust (Approval)', color: 'hover:border-[#E5AA57]/60 hover:text-[#E5AA57]' },
];

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: WorkspaceId; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    heading: 'Operations',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'live_lab', label: 'Live Operations', icon: Server },
      { id: 'replay', label: 'Incident Time Machine', icon: History },
    ],
  },
  {
    heading: 'Governance',
    items: [
      { id: 'trust', label: 'Recovery Trust Center', icon: ShieldCheck },
      { id: 'eval', label: 'Evaluation & Benchmarks', icon: FlaskConical },
    ],
  },
  {
    heading: 'Demonstration',
    items: [
      { id: 'customer', label: 'CloudStore Experience', icon: Cloud },
      { id: 'simulation', label: 'Simulation Sandbox', icon: Zap },
    ],
  },
];

export default function App() {
  const isCustomerStandalone =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'customer';

  const [snapshot, setSnapshot] = useState<ClusterSnapshot | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceId>('overview');
  const [theaterMode, setTheaterMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash-lite');
  const [telemetrySamples, setTelemetrySamples] = useState<LiveTelemetrySample[]>([]);

  const [operatorToken, setOperatorToken] = useState<string>(
    () => (typeof window !== 'undefined' ? sessionStorage.getItem('sentinel_operator_token') ?? '' : '')
  );

  // Simulation sandbox state
  const [selectedServiceId, setSelectedServiceId] = useState<string>('api-gateway');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [logFilterService, setLogFilterService] = useState<string>('all');

  const handleTokenChange = (next: string) => {
    setOperatorToken(next);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('sentinel_operator_token', next);
    }
  };

  useEffect(() => {
    if (isCustomerStandalone) return;
    let ws: WebSocket | null = null;
    let pollTimer: number | null = null;

    const recordTelemetrySample = (data: ClusterSnapshot) => {
      const lab = data.live_lab;
      if (!lab?.lab_active) {
        setTelemetrySamples((prev) => (prev.length > 0 ? [] : prev));
        return;
      }
      const orderSvc = lab.services.find((s) => s.service === 'demo-order-api');
      const paySvc = lab.services.find((s) => s.service === 'demo-payment-worker');
      const ts = orderSvc?.last_probe_at || paySvc?.last_probe_at;
      if (!ts) return;
      const tsMs = Date.parse(ts);
      if (Number.isNaN(tsMs)) return;

      const sample: LiveTelemetrySample = {
        timestamp: ts,
        tsMs,
        orderCpuPct: orderSvc?.cpu_pct ?? null,
        paymentCpuPct: paySvc?.cpu_pct ?? null,
        orderMemMib: orderSvc?.memory_mib ?? null,
        paymentMemMib: paySvc?.memory_mib ?? null,
        orderLatencyMs: orderSvc?.latency_ms ?? null,
        paymentLatencyMs: paySvc?.latency_ms ?? null,
        orderAvailPct: orderSvc?.availability_pct ?? null,
        paymentAvailPct: paySvc?.availability_pct ?? null,
      };
      setTelemetrySamples((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].timestamp === ts) {
          return prev;
        }
        return [...prev.slice(-39), sample];
      });
    };

    const fetchState = async () => {
      try {
        const res = await fetch('/api/state');
        if (res.ok) {
          const data: ClusterSnapshot = await res.json();
          setSnapshot(data);
          recordTelemetrySample(data);
          setLastUpdated(new Date().toLocaleTimeString());
        }
      } catch {
        // ignore transient startup errors
      }
    };

    const fetchHealth = async () => {
      try {
        const res = await fetch('/api/health');
        if (res.ok) {
          const h = await res.json();
          setGeminiConfigured(Boolean(h.gemini_configured));
          if (h.gemini_model) setGeminiModel(String(h.gemini_model));
        }
      } catch {
        // ignore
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
          recordTelemetrySample(data);
          setLastUpdated(new Date().toLocaleTimeString());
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
    fetchHealth();
    connectWs();

    return () => {
      ws?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [isCustomerStandalone]);

  const authHeaders = () => {
    const tok = operatorToken.trim();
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

  const toggleSimMode = async () => {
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

  if (isCustomerStandalone) {
    return <CustomerStorefront standalone />;
  }

  const liveLab = snapshot?.live_lab;
  const recoveryMode = (liveLab?.recovery?.mode ?? 'observe').toUpperCase();
  const emergencyStopped = Boolean(liveLab?.recovery?.emergency_stop);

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

  const currentNavLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === workspace)?.label ?? 'Overview';

  const latestVerifiedRecovery = liveLab?.last_verification;

  const handleTopBarEmergencyStop = async () => {
    if (!operatorToken.trim()) {
      setTheaterMode(false);
      setWorkspace('live_lab');
      return;
    }
    try {
      await fetch('/api/live-lab/emergency-stop', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ active: !emergencyStopped }),
      });
    } catch {
      // ignore transient errors; LiveLabPanel surfaces detailed errors
    }
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col justify-between bg-[#101722] border-r border-[#273444]">
      <div className="p-3 space-y-4">
        {/* Brand */}
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size={26} />
            {(!sidebarCollapsed || isMobile) && (
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight text-[#F0F6FC] whitespace-nowrap">
                  Sentinel AI
                </div>
                <div className="text-[11px] font-medium text-[#2DD4BF] whitespace-nowrap">
                  Autonomous Resilience
                </div>
              </div>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded p-1 text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="rounded p-1 text-[#94A3B8] hover:bg-[#141D2B] hover:text-[#F0F6FC]"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Nav Groups */}
        <nav aria-label="Mission Control Navigation" className="space-y-3.5">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-0.5">
              {(!sidebarCollapsed || isMobile) && (
                <div className="px-2 pb-0.5 text-[11px] font-medium text-[#64748B]">
                  {group.heading}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = !theaterMode && workspace === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => {
                      setTheaterMode(false);
                      setWorkspace(item.id);
                      if (isMobile) setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#2DD4BF]/12 text-[#2DD4BF] border border-[#2DD4BF]/30'
                        : 'text-[#94A3B8] border border-transparent hover:bg-[#141D2B] hover:text-[#F0F6FC]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {(!sidebarCollapsed || isMobile) && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer Status */}
      <div className="border-t border-[#273444] p-3 space-y-1.5 text-[11px]">
        <div className="flex items-center gap-2 text-[#94A3B8]">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              wsConnected ? 'bg-[#46C98A]' : 'bg-[#E5AA57]'
            }`}
          />
          {(!sidebarCollapsed || isMobile) && (
            <span className="truncate">
              {wsConnected ? 'Live Stream Connected' : 'HTTP Polling Fallback'}
            </span>
          )}
        </div>
        {(!sidebarCollapsed || isMobile) && (
          <div className="flex items-center gap-2 text-[#94A3B8]">
            <Bot className="h-3.5 w-3.5 shrink-0 text-[#9D8DF1]" />
            <span className="truncate font-mono">
              {geminiConfigured ? geminiModel : 'AI Fallback Only'}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1018] text-[#F0F6FC] flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 h-full">{renderSidebarContent(true)}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#273444] bg-[#0B1018]/90 backdrop-blur px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden rounded-lg border border-[#273444] bg-[#101722] p-1.5 text-[#F0F6FC]"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#64748B] font-mono">TRIVORA // SENTINEL</span>
                <span className="text-[#273444]">/</span>
                <span className="font-semibold text-[#F0F6FC]">
                  {theaterMode ? 'Demonstration Theater' : currentNavLabel}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {lastUpdated && (
                <span className="hidden sm:inline font-mono text-[11px] text-[#94A3B8]">
                  Updated {lastUpdated}
                </span>
              )}
              <span
                className={`rounded border px-2 py-1 font-mono text-[11px] font-medium ${
                  emergencyStopped
                    ? 'border-[#F07178]/50 bg-[#F07178]/15 text-[#F07178]'
                    : recoveryMode === 'AUTONOMOUS'
                      ? 'border-[#46C98A]/40 bg-[#46C98A]/10 text-[#46C98A]'
                      : recoveryMode === 'COPILOT'
                        ? 'border-[#2DD4BF]/40 bg-[#2DD4BF]/10 text-[#2DD4BF]'
                        : 'border-[#222E3D] bg-[#0F1622] text-[#94A3B8]'
                }`}
              >
                Mode: {emergencyStopped ? 'EMERGENCY STOP' : recoveryMode.toLowerCase()}
              </span>

              <button
                type="button"
                onClick={handleTopBarEmergencyStop}
                title={
                  operatorToken.trim()
                    ? 'Toggle Live Lab Emergency Stop'
                    : 'Open Live Operations to enter Operator Token for Emergency Stop'
                }
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-medium transition-colors ${
                  emergencyStopped
                    ? 'border-[#F07178] bg-[#F07178] text-[#0B1018]'
                    : 'border-[#F07178]/40 bg-[#F07178]/10 text-[#F07178] hover:bg-[#F07178]/20'
                }`}
              >
                {emergencyStopped ? 'Reset Emergency Stop' : 'Emergency Stop'}
              </button>

              <button
                type="button"
                onClick={() => setTheaterMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition-colors ${
                  theaterMode
                    ? 'border-[#2DD4BF] bg-[#2DD4BF] text-[#0B1018]'
                    : 'border-[#222E3D] bg-[#0F1622] text-[#F0F6FC] hover:border-[#2DD4BF]/50'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                {theaterMode ? 'Exit Theater' : 'Demonstration Theater'}
              </button>
            </div>
          </div>
        </header>

        {/* Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-5">
          {theaterMode ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2DD4BF]/30 bg-[#101722] px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Columns2 className="h-4 w-4 text-[#2DD4BF]" />
                  <span className="font-semibold text-[#F0F6FC]">
                    Demonstration Theater — Split Operator &amp; Customer View
                  </span>
                </div>
                <span className="text-[#94A3B8]">
                  Left: Real Live Lab Telemetry · Right: CloudStore Synthetic Storefront
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <div className="xl:col-span-7">
                  <LiveLabPanel
                    liveLab={liveLab}
                    operatorAuthConfigured={Boolean(snapshot?.operator_auth_configured)}
                    operatorToken={operatorToken}
                    onTokenChange={handleTokenChange}
                    compactTheater
                  />
                </div>
                <div className="xl:col-span-5">
                  <CustomerStorefront compact />
                </div>
              </div>

              {/* Connected Recovery Timeline & Independent Verification Strip */}
              <div className="rounded-xl border border-[#273444] bg-[#101722] p-4 space-y-3">
                <RecoveryLifecycleTimeline
                  incident={liveLab?.active_incident ?? liveLab?.incidents?.[0] ?? null}
                  compact
                />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#273444] pt-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-[#46C98A]" />
                    <span className="font-semibold text-[#F0F6FC]">Verification:</span>
                    <span className="text-xs text-[#94A3B8]">
                      {latestVerifiedRecovery
                        ? `${latestVerifiedRecovery.verified ? 'VERIFIED RESOLVED' : 'FAILED / PENDING'} — ${latestVerifiedRecovery.consecutive_passed}/${latestVerifiedRecovery.consecutive_required} probes (${latestVerifiedRecovery.summary})`
                        : 'Awaiting post-recovery independent verification in this session.'}
                    </span>
                  </div>
                  {liveLab?.recovery?.metrics?.mean_time_to_verified_recovery_ms != null && (
                    <span
                      title={`Exact: ${formatDurationExact(liveLab.recovery.metrics.mean_time_to_verified_recovery_ms)}`}
                      className="font-mono text-sm font-bold text-[#2DD4BF]"
                    >
                      Session Mean:{' '}
                      {formatDurationHuman(
                        liveLab.recovery.metrics.mean_time_to_verified_recovery_ms
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              {workspace === 'overview' && (
                <OverviewWorkspace
                  liveLab={liveLab}
                  telemetrySamples={telemetrySamples}
                  analytics={snapshot?.analytics}
                  geminiConfigured={geminiConfigured}
                  geminiModel={geminiModel}
                  onOpenLiveOps={() => setWorkspace('live_lab')}
                  onOpenTimeMachine={() => setWorkspace('replay')}
                />
              )}

              {workspace === 'live_lab' && (
                <LiveLabPanel
                  liveLab={liveLab}
                  operatorAuthConfigured={Boolean(snapshot?.operator_auth_configured)}
                  operatorToken={operatorToken}
                  onTokenChange={handleTokenChange}
                />
              )}

              {workspace === 'replay' && <IncidentTimeMachine />}
              {workspace === 'trust' && <TrustCenterPanel />}

              {workspace === 'eval' && snapshot && (
                <EvalAndAuditTab
                  auditLogs={snapshot.audit_logs}
                  memory={snapshot.memory}
                  onRunEval={runEval}
                />
              )}

              {workspace === 'customer' && <CustomerStorefront />}

              {workspace === 'simulation' && snapshot && (
                <div className="space-y-4">
                  {/* Clear Synthetic Telemetry Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5AA57]/40 bg-[#101722] p-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Zap className="h-4 w-4 text-[#E5AA57]" />
                        <h2 className="text-sm font-bold tracking-wide text-[#F0F6FC] uppercase">
                          Simulation Sandbox — Synthetic Telemetry
                        </h2>
                        <span className="rounded-full border border-[#E5AA57]/40 bg-[#E5AA57]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#E5AA57] uppercase">
                          Synthetic · Non-Live
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#94A3B8]">
                        In-memory chaos engineering simulator (6 synthetic microservices) for
                        reproducible scenario testing. Separate from Live Infrastructure Lab.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleSimMode}
                        className="rounded-lg border border-[#273444] bg-[#141D2B] px-3 py-1.5 text-xs font-semibold text-[#F0F6FC] hover:border-[#2DD4BF]/50"
                      >
                        Sim Mode: {snapshot.analytics.operation_mode.toUpperCase()}
                      </button>
                      <button
                        type="button"
                        onClick={resetCluster}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#273444] bg-[#141D2B] px-3 py-1.5 text-xs font-semibold text-[#F0F6FC] hover:border-[#46C98A]/50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Reset Sim Cluster
                      </button>
                    </div>
                  </div>

                  {/* Chaos Fault Injection Controls */}
                  <div className="rounded-xl border border-[#273444] bg-[#101722] p-4">
                    <div className="mb-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                        <Flame className="h-4 w-4 text-[#E5AA57]" /> Inject Synthetic Chaos Fault
                      </div>
                      <span className="font-mono text-xs text-[#94A3B8]">
                        Healthy Sim Services: {healthyCount}/{services.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {CHAOS_BUTTONS.map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => injectChaos(btn.id)}
                          className={`rounded-lg border border-[#273444] bg-[#0B1018] px-3 py-1.5 text-xs font-medium text-[#F0F6FC] transition-colors ${btn.color}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Topology + Incident Panel */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <div className="lg:col-span-7 space-y-4">
                      <TopologyGraph
                        services={services}
                        selectedServiceId={selectedServiceId}
                        onSelectService={setSelectedServiceId}
                        blastRadius={blastRadius}
                      />
                      {selectedService && <MetricsChart service={selectedService} />}
                    </div>
                    <div className="lg:col-span-5">
                      <IncidentPanel
                        incidents={snapshot.incidents}
                        selectedIncidentId={activeIncident?.id ?? null}
                        onSelectIncident={setSelectedIncidentId}
                        onApprove={approveIncident}
                        onReject={rejectIncident}
                      />
                    </div>
                  </div>

                  {/* Synthetic Log Stream */}
                  <div className="rounded-xl border border-[#273444] bg-[#101722] p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F0F6FC]">
                        <Terminal className="h-4 w-4 text-[#2DD4BF]" /> Synthetic Service Logs
                      </div>
                      <select
                        aria-label="Filter synthetic logs by service"
                        value={logFilterService}
                        onChange={(e) => setLogFilterService(e.target.value)}
                        className="rounded-lg border border-[#273444] bg-[#0B1018] px-2.5 py-1 text-xs text-[#F0F6FC]"
                      >
                        <option value="all">All Sim Services</option>
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="max-h-52 overflow-y-auto space-y-1 font-mono text-[11px]">
                      {filteredLogs.slice(0, 30).map((l, idx) => (
                        <div
                          key={`${l.timestamp}-${idx}`}
                          className="flex items-start gap-2 rounded bg-[#0B1018] px-2.5 py-1"
                        >
                          <span className="text-[#64748B] shrink-0">
                            {new Date(l.timestamp).toLocaleTimeString()}
                          </span>
                          <span className="text-[#2DD4BF] shrink-0">[{l.service_id}]</span>
                          <span
                            className={
                              l.level === 'ERROR'
                                ? 'text-[#F07178]'
                                : l.level === 'WARN'
                                  ? 'text-[#E5AA57]'
                                  : 'text-[#94A3B8]'
                            }
                          >
                            {l.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
