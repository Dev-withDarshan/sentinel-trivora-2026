import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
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

const HEALTH_DOT: Record<string, string> = {
  healthy: 'bg-[#46C98A]',
  degraded: 'bg-[#E5AA57]',
  unavailable: 'bg-[#F07178]',
  recovering: 'bg-[#2DD4BF]',
  starting: 'bg-[#E5AA57]',
  inactive: 'bg-[#64748B]',
  unknown: 'bg-[#64748B]',
};

const HEALTH_TEXT: Record<string, string> = {
  healthy: 'text-[#46C98A]',
  degraded: 'text-[#E5AA57]',
  unavailable: 'text-[#F07178]',
  recovering: 'text-[#2DD4BF]',
  starting: 'text-[#E5AA57]',
  inactive: 'text-[#94A3B8]',
  unknown: 'text-[#94A3B8]',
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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222E3D] pb-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight text-[#F0F6FC]">
            Operational Overview
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  labActive ? 'bg-[#46C98A]' : 'bg-[#64748B]'
                }`}
              />
              <span>{labActive ? 'Live Lab active' : 'Live Lab inactive'}</span>
            </span>
            <span className="text-[#334155]">·</span>
            <span className={telemetryStale && labActive ? 'text-[#E5AA57]' : 'text-[#94A3B8]'}>
              {!labActive
                ? 'Telemetry idle'
                : telemetryStale
                  ? 'Stale observation'
                  : 'Telemetry fresh'}
            </span>
            <span className="text-[#334155]">·</span>
            <span className="font-mono text-[#E2E8F0]">
              {services.length} supervised services
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLiveOps}
          className="inline-flex items-center gap-1.5 rounded border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 px-3 py-1.5 text-xs font-medium text-[#2DD4BF] transition-colors hover:bg-[#2DD4BF]/20"
        >
          Open Live Operations <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Single Compact Horizontal Metrics Strip */}
      <div className="grid grid-cols-2 divide-y divide-[#222E3D] rounded border border-[#222E3D] bg-[#0F1622] md:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#94A3B8]">Live services</div>
          <div className="mt-0.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span
              className={`text-base font-semibold ${
                labActive && healthyCount === services.length
                  ? 'text-[#46C98A]'
                  : labActive
                    ? 'text-[#E5AA57]'
                    : 'text-[#94A3B8]'
              }`}
            >
              {healthyCount}
            </span>
            <span className="text-xs text-[#64748B]">/ {services.length} healthy</span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#94A3B8]">Active incidents</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={`text-base font-semibold ${
                activeCount > 0 ? 'text-[#F07178]' : 'text-[#F0F6FC]'
              }`}
            >
              {activeCount}
            </span>
            <span className="text-[11px] text-[#64748B]">{incidents.length} session total</span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#94A3B8]">Checkout path</div>
          <div className="mt-0.5 font-mono text-xs font-medium">
            {!labActive ? (
              <span className="text-[#94A3B8]">Inactive</span>
            ) : liveLab?.transaction_availability ? (
              <span className="text-[#46C98A]">Available</span>
            ) : (
              <span className="text-[#F07178]">Degraded</span>
            )}
            <span className="ml-1.5 text-[11px] font-normal text-[#64748B]">
              {latestCustomerTx
                ? `${latestCustomerTx.ok ? '200' : latestCustomerTx.http_status ?? 'ERR'} (${latestCustomerTx.duration_ms}ms)`
                : 'no tx'}
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#94A3B8]">Operating mode</div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-xs font-semibold">
            <span className={emergencyStop ? 'text-[#F07178]' : 'text-[#F0F6FC]'}>
              {emergencyStop ? 'EMERGENCY STOP' : mode}
            </span>
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-1 text-[11px] text-[#94A3B8]">
            <span>Historical recovery</span>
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
          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#2DD4BF]">
            {formatDurationHuman(latestRecoveryMs)}
          </div>
          {showTechTiming && latestRecoveryMs !== null && (
            <div className="font-mono text-[10px] text-[#64748B]">
              {formatDurationExact(latestRecoveryMs)}
            </div>
          )}
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#94A3B8]">AI investigator</div>
          <div className="mt-0.5 truncate font-mono text-xs font-medium text-[#9D8DF1]">
            {aiLabel}
          </div>
          <div className="text-[10px] text-[#64748B]">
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
      <div className="rounded border border-[#222E3D] bg-[#0F1622]">
        <div className="flex items-center justify-between border-b border-[#222E3D] px-3.5 py-2">
          <h2 className="text-xs font-medium text-[#E2E8F0]">Monitored services</h2>
          <span className="font-mono text-[11px] text-[#64748B]">
            {labActive ? 'Live probes & psutil' : 'Process supervisor idle'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1B2533] text-[11px] font-medium text-[#64748B]">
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
            <tbody className="divide-y divide-[#1B2533] font-mono tabular-nums">
              {services.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3.5 py-4 text-center font-sans text-xs text-[#64748B]">
                    No supervised services reported yet.
                  </td>
                </tr>
              ) : (
                services.map((svc) => {
                  const state = svc.operational_state ?? (svc.process_alive ? 'healthy' : 'inactive');
                  return (
                    <tr key={svc.service} className="hover:bg-[#141D2B]/60">
                      <td className="px-3.5 py-2 font-medium text-[#F0F6FC]">{svc.service}</td>
                      <td className="px-3 py-2 text-[#94A3B8]">:{svc.port}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex items-center gap-1.5 ${HEALTH_TEXT[state] ?? 'text-[#94A3B8]'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${HEALTH_DOT[state] ?? 'bg-[#64748B]'}`} />
                          <span>{state}</span>
                          {svc.http_status ? (
                            <span className="text-[#64748B]">({svc.http_status})</span>
                          ) : null}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#94A3B8]">
                        {svc.process_alive && svc.pid ? `PID ${svc.pid}` : 'Stopped'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#E2E8F0]">
                        {svc.cpu_pct !== null && svc.cpu_pct !== undefined
                          ? `${svc.cpu_pct.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#E2E8F0]">
                        {svc.memory_mib !== null && svc.memory_mib !== undefined
                          ? `${svc.memory_mib.toFixed(1)} MiB`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#E2E8F0]">
                        {svc.latency_ms !== null && svc.latency_ms !== undefined
                          ? `${svc.latency_ms.toFixed(1)} ms`
                          : '—'}
                      </td>
                      <td className="px-3.5 py-2 text-right text-[#E2E8F0]">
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

        <div className="rounded border border-[#222E3D] bg-[#0F1622] p-3.5 xl:col-span-5 flex flex-col justify-between gap-3">
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <div>
                <h2 className="text-xs font-medium text-[#E2E8F0]">Recent incident activity</h2>
                <p className="text-[11px] text-[#64748B]">
                  Historical &amp; session recovery records (separate from live probes)
                </p>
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
              <div className="rounded border border-dashed border-[#222E3D] bg-[#0B1018]/60 px-3 py-4 text-center text-xs text-[#64748B]">
                No incidents recorded in this session yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {incidents.slice(0, 4).map((inc) => (
                  <div
                    key={inc.id}
                    className="flex items-center justify-between rounded border border-[#1B2533] bg-[#0B1018]/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-[#2DD4BF]">{inc.id}</span>
                        <span className="truncate text-[#E2E8F0]">{inc.suspected_component}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#64748B]">
                        {new Date(inc.detected_at).toLocaleTimeString()} ·{' '}
                        {inc.investigation?.provider ?? 'uninvestigated'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px]">
                      <div
                        className={
                          inc.status === 'resolved' ? 'text-[#46C98A]' : 'text-[#F07178]'
                        }
                      >
                        {inc.status}
                      </div>
                      {inc.stage_timings_ms?.fault_to_resolution_ms !== undefined && (
                        <div className="text-[#64748B]">
                          {inc.stage_timings_ms.fault_to_resolution_ms} ms
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#1B2533] pt-2.5 text-xs">
            <div className="text-[11px] text-[#64748B]">Latest independent verification</div>
            {latestResolved?.verification_result ? (
              <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="truncate text-[#46C98A]">
                  {String(latestResolved.verification_result.summary ?? 'Verified')}
                </span>
                <span className="shrink-0 text-[#94A3B8]">
                  {latestResolved.verification_result.consecutive_passed}/
                  {latestResolved.verification_result.consecutive_required}
                </span>
              </div>
            ) : (
              <div className="mt-1 text-[11px] text-[#64748B]">
                No independent verification run in this session.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
