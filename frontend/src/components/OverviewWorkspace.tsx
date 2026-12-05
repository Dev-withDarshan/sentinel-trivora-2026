import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  History,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { AnalyticsSummary, LiveLabSnapshot } from '../types';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';
import { LiveTelemetryCharts, type LiveTelemetrySample } from './LiveTelemetryCharts';
import { LiveTopologyInteractive } from './LiveTopologyInteractive';

interface Props {
  liveLab: LiveLabSnapshot | undefined;
  telemetrySamples: LiveTelemetrySample[];
  analytics: AnalyticsSummary | undefined;
  geminiConfigured?: boolean;
  geminiModel?: string;
  onOpenLiveOps: () => void;
  onOpenTimeMachine: () => void;
}

const HEALTH_PILL: Record<string, string> = {
  healthy: 'border-[#46C98A]/40 bg-[#46C98A]/15 text-[#46C98A]',
  degraded: 'border-[#E5AA57]/40 bg-[#E5AA57]/15 text-[#E5AA57]',
  unavailable: 'border-[#F07178]/40 bg-[#F07178]/15 text-[#F07178]',
  recovering: 'border-[#2DD4BF]/40 bg-[#2DD4BF]/15 text-[#2DD4BF]',
  starting: 'border-[#E5AA57]/40 bg-[#E5AA57]/15 text-[#E5AA57]',
  inactive: 'border-[#334155] bg-[#141D2B] text-[#CBD5E1]',
  unknown: 'border-[#334155] bg-[#141D2B] text-[#CBD5E1]',
};

const HEALTH_DOT: Record<string, string> = {
  healthy: 'bg-[#46C98A]',
  degraded: 'bg-[#E5AA57]',
  unavailable: 'bg-[#F07178]',
  recovering: 'bg-[#2DD4BF]',
  starting: 'bg-[#E5AA57]',
  inactive: 'bg-[#94A3B8]',
  unknown: 'bg-[#94A3B8]',
};

export const OverviewWorkspace: React.FC<Props> = ({
  liveLab,
  telemetrySamples,
  analytics,
  geminiConfigured,
  geminiModel,
  onOpenLiveOps,
  onOpenTimeMachine,
}) => {
  const [showTechTiming, setShowTechTiming] = useState(false);

  const labActive = Boolean(liveLab?.lab_active);
  const telemetryStale = Boolean(liveLab?.telemetry_stale);
  const services = liveLab?.services ?? [];
  const healthyCount = services.filter((s) => s.operational_state === 'healthy').length;
  const incidents = liveLab?.incidents ?? [];
  const activeCount = incidents.filter((i) =>
    ['open', 'reopened', 'recovering'].includes(i.status)
  ).length;
  const resolvedIncidents = incidents.filter((i) => i.status === 'resolved');
  const latestResolved = resolvedIncidents[0] ?? null;
  const latestRecoveryMs =
    latestResolved?.stage_timings_ms?.fault_to_resolution_ms ??
    liveLab?.recovery?.metrics?.mean_time_to_verified_recovery_ms ??
    null;

  const mode = liveLab?.recovery?.mode ?? 'observe';
  const emergencyStop = Boolean(liveLab?.recovery?.emergency_stop);
  const latestCustomerTx = (liveLab?.recent_transactions ?? []).find(
    (t) => t.tx_kind === 'customer' || !t.tx_kind
  );

  const aiLabel = geminiConfigured
    ? geminiModel || 'gemini-3.5-flash-lite'
    : analytics?.ai_mode === 'live-gemini'
      ? 'Gemini Connected'
      : 'Deterministic Fallback';

  return (
    <div className="space-y-3">
      {/* Compact Page Heading + Environment Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#273444] bg-[#101722] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight text-[#F0F6FC]">
            Operational Overview
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-medium ${
                labActive
                  ? 'border-[#46C98A]/40 bg-[#46C98A]/15 text-[#46C98A]'
                  : 'border-[#334155] bg-[#141D2B] text-[#CBD5E1]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  labActive ? 'bg-[#46C98A]' : 'bg-[#94A3B8]'
                }`}
              />
              {labActive ? 'Live Lab active' : 'Live Lab inactive'}
            </span>
            <span
              className={`rounded border px-2 py-0.5 ${
                !labActive
                  ? 'border-[#273444] bg-[#141D2B] text-[#94A3B8]'
                  : telemetryStale
                    ? 'border-[#E5AA57]/40 bg-[#E5AA57]/15 text-[#E5AA57]'
                    : 'border-[#2DD4BF]/40 bg-[#2DD4BF]/10 text-[#2DD4BF]'
              }`}
            >
              {!labActive
                ? 'Telemetry idle'
                : telemetryStale
                  ? 'Stale observation'
                  : 'Telemetry fresh'}
            </span>
            <span className="font-mono text-[#CBD5E1]">
              {services.length} supervised services
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLiveOps}
          className="inline-flex items-center gap-1.5 rounded bg-[#2DD4BF] px-3.5 py-1.5 text-xs font-semibold text-[#0B1018] transition-colors hover:bg-[#5eead4]"
        >
          Open Live Operations <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Single Compact Horizontal Metrics Strip */}
      <div className="grid grid-cols-2 divide-y divide-[#273444] rounded border border-[#273444] bg-[#101722] md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="border-t-2 border-t-[#46C98A] px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <Server className="h-3.5 w-3.5 text-[#46C98A]" />
            <span>Live services</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span
              className={`text-base font-semibold ${
                labActive && healthyCount === services.length
                  ? 'text-[#46C98A]'
                  : labActive
                    ? 'text-[#E5AA57]'
                    : 'text-[#F0F6FC]'
              }`}
            >
              {healthyCount}
            </span>
            <span className="text-xs text-[#94A3B8]">/ {services.length} healthy</span>
          </div>
        </div>

        <div
          className={`border-t-2 px-3.5 py-2.5 ${
            activeCount > 0 ? 'border-t-[#F07178]' : 'border-t-[#2DD4BF]'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <AlertTriangle
              className={`h-3.5 w-3.5 ${activeCount > 0 ? 'text-[#F07178]' : 'text-[#2DD4BF]'}`}
            />
            <span>Active incidents</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={`text-base font-semibold ${
                activeCount > 0 ? 'text-[#F07178]' : 'text-[#F0F6FC]'
              }`}
            >
              {activeCount}
            </span>
            <span className="text-[11px] text-[#94A3B8]">{incidents.length} session total</span>
          </div>
        </div>

        <div
          className={`border-t-2 px-3.5 py-2.5 ${
            !labActive
              ? 'border-t-[#E5AA57]'
              : liveLab?.transaction_availability
                ? 'border-t-[#46C98A]'
                : 'border-t-[#F07178]'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <Activity className="h-3.5 w-3.5 text-[#E5AA57]" />
            <span>Checkout path</span>
          </div>
          <div className="mt-1 font-mono text-xs font-semibold">
            {!labActive ? (
              <span className="text-[#E5AA57]">Inactive</span>
            ) : liveLab?.transaction_availability ? (
              <span className="text-[#46C98A]">Available</span>
            ) : (
              <span className="text-[#F07178]">Degraded</span>
            )}
            <span className="ml-1.5 text-[11px] font-normal text-[#CBD5E1]">
              {latestCustomerTx
                ? `${latestCustomerTx.ok ? '200' : latestCustomerTx.http_status ?? 'ERR'} (${latestCustomerTx.duration_ms}ms)`
                : 'no tx'}
            </span>
          </div>
        </div>

        <div
          className={`border-t-2 px-3.5 py-2.5 ${
            emergencyStop
              ? 'border-t-[#F07178]'
              : mode === 'autonomous'
                ? 'border-t-[#46C98A]'
                : 'border-t-[#2DD4BF]'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2DD4BF]" />
            <span>Operating mode</span>
          </div>
          <div className="mt-1 flex items-center gap-2 font-mono text-xs font-semibold">
            <span
              className={
                emergencyStop
                  ? 'text-[#F07178]'
                  : mode === 'autonomous'
                    ? 'text-[#46C98A]'
                    : 'text-[#2DD4BF]'
              }
            >
              {emergencyStop ? 'EMERGENCY STOP' : mode}
            </span>
          </div>
        </div>

        <div className="border-t-2 border-t-[#2DD4BF] px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#CBD5E1]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#2DD4BF]" />
              <span>Historical recovery</span>
            </span>
            {latestRecoveryMs !== null && (
              <button
                type="button"
                onClick={() => setShowTechTiming((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[10px] text-[#2DD4BF] hover:underline"
              >
                Exact
                {showTechTiming ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
          <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#2DD4BF]">
            {formatDurationHuman(latestRecoveryMs)}
          </div>
          {showTechTiming && latestRecoveryMs !== null && (
            <div className="font-mono text-[10px] text-[#CBD5E1]">
              {formatDurationExact(latestRecoveryMs)}
            </div>
          )}
        </div>

        <div className="border-t-2 border-t-[#9D8DF1] px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1]">
            <Cpu className="h-3.5 w-3.5 text-[#9D8DF1]" />
            <span>AI investigator</span>
          </div>
          <div className="mt-1 truncate font-mono text-xs font-semibold text-[#9D8DF1]">
            {aiLabel}
          </div>
          <div className="text-[10px] text-[#94A3B8]">
            {geminiConfigured ? 'Key configured' : 'Fallback only'}
          </div>
        </div>
      </div>

      {/* Four Live Time-Series Graphs (2x2 Grid) */}
      <LiveTelemetryCharts
        samples={telemetrySamples}
        labActive={labActive}
        telemetryStale={telemetryStale}
        incidents={incidents}
      />

      {/* Monitored Services Table */}
      <div className="rounded border border-[#273444] bg-[#101722]">
        <div className="flex items-center justify-between border-b border-[#273444] px-3.5 py-2">
          <div className="flex items-center gap-2">
            <Server className="h-3.5 w-3.5 text-[#2DD4BF]" />
            <h2 className="text-xs font-semibold text-[#F0F6FC]">Monitored services</h2>
          </div>
          <span className="font-mono text-[11px] text-[#94A3B8]">
            {labActive ? 'Live probes & psutil' : 'Process supervisor idle'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#273444] bg-[#141D2B]/50 text-[11px] font-medium text-[#CBD5E1]">
                <th className="px-3.5 py-2">Service</th>
                <th className="px-3 py-2">Port</th>
                <th className="px-3 py-2">Health</th>
                <th className="px-3 py-2">Process</th>
                <th className="px-3 py-2 text-right">CPU</th>
                <th className="px-3 py-2 text-right">Memory</th>
                <th className="px-3 py-2 text-right">Latency</th>
                <th className="px-3.5 py-2 text-right">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
              {services.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3.5 py-4 text-center font-sans text-xs text-[#94A3B8]">
                    No supervised services reported yet.
                  </td>
                </tr>
              ) : (
                services.map((svc) => {
                  const state = svc.operational_state ?? (svc.process_alive ? 'healthy' : 'inactive');
                  return (
                    <tr key={svc.service} className="hover:bg-[#141D2B]">
                      <td className="px-3.5 py-2 font-semibold text-[#F0F6FC]">{svc.service}</td>
                      <td className="px-3 py-2 text-[#2DD4BF]">:{svc.port}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${
                            HEALTH_PILL[state] ?? HEALTH_PILL.unknown
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${HEALTH_DOT[state] ?? 'bg-[#94A3B8]'}`} />
                          <span>{state}</span>
                          {svc.http_status ? <span className="opacity-80">({svc.http_status})</span> : null}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#CBD5E1]">
                        {svc.process_alive && svc.pid ? `PID ${svc.pid}` : 'Stopped'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#F0F6FC]">
                        {svc.cpu_pct !== null && svc.cpu_pct !== undefined
                          ? `${svc.cpu_pct.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#F0F6FC]">
                        {svc.memory_mib !== null && svc.memory_mib !== undefined
                          ? `${svc.memory_mib.toFixed(1)} MiB`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#E5AA57]">
                        {svc.latency_ms !== null && svc.latency_ms !== undefined
                          ? `${svc.latency_ms.toFixed(1)} ms`
                          : '—'}
                      </td>
                      <td className="px-3.5 py-2 text-right text-[#46C98A]">
                        {svc.availability_pct !== null && svc.availability_pct !== undefined
                          ? `${svc.availability_pct.toFixed(1)}%`
                          : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact Dependency Topology + Recent Incident Activity */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <LiveTopologyInteractive
            services={services}
            labActive={labActive}
            transactionAvailability={Boolean(liveLab?.transaction_availability)}
            activeIncident={liveLab?.active_incident ?? null}
          />
        </div>

        <div className="flex flex-col justify-between gap-3 rounded border border-[#273444] bg-[#101722] p-3.5 xl:col-span-5">
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-3.5 w-3.5 text-[#9D8DF1]" />
                <div>
                  <h2 className="text-xs font-semibold text-[#F0F6FC]">Recent incident activity</h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    Historical &amp; session recovery records (separate from live probes)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenTimeMachine}
                className="text-xs font-medium text-[#2DD4BF] hover:underline"
              >
                Time Machine
              </button>
            </div>

            {incidents.length === 0 ? (
              <div className="rounded border border-dashed border-[#273444] bg-[#0B1018]/70 px-3 py-4 text-center text-xs text-[#94A3B8]">
                No incidents recorded in this session yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {incidents.slice(0, 4).map((inc) => (
                  <div
                    key={inc.id}
                    className="flex items-center justify-between rounded border border-[#273444] bg-[#141D2B] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[#2DD4BF]">{inc.id}</span>
                        <span className="truncate text-[#F0F6FC]">{inc.suspected_component}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                        {new Date(inc.detected_at).toLocaleTimeString()} ·{' '}
                        {inc.investigation?.provider ?? 'uninvestigated'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px]">
                      <div
                        className={
                          inc.status === 'resolved'
                            ? 'font-semibold text-[#46C98A]'
                            : 'font-semibold text-[#F07178]'
                        }
                      >
                        {inc.status}
                      </div>
                      {inc.stage_timings_ms?.fault_to_resolution_ms !== undefined && (
                        <div className="text-[#CBD5E1]">
                          {inc.stage_timings_ms.fault_to_resolution_ms} ms
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#273444] pt-2.5 text-xs">
            <div className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#46C98A]" />
              <span>Latest independent verification</span>
            </div>
            {latestResolved?.verification_result ? (
              <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="truncate text-[#46C98A]">
                  {String(latestResolved.verification_result.summary ?? 'Verified')}
                </span>
                <span className="shrink-0 text-[#CBD5E1]">
                  {latestResolved.verification_result.consecutive_passed}/
                  {latestResolved.verification_result.consecutive_required}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-[11px] text-[#94A3B8]">
                No independent verification run in this session.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
