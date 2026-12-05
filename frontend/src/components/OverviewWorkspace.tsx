import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Clock, Cpu, ShieldCheck, XCircle } from 'lucide-react';
import type { AnalyticsSummary, LiveLabSnapshot } from '../types';
import { formatDurationExact, formatDurationHuman } from '../utils/benchmarks';
import { LiveTopologyInteractive } from './LiveTopologyInteractive';

interface Props {
  liveLab: LiveLabSnapshot | undefined;
  analytics: AnalyticsSummary | undefined;
  geminiConfigured?: boolean;
  geminiModel?: string;
  onOpenLiveOps: () => void;
  onOpenTimeMachine: () => void;
}

export const OverviewWorkspace: React.FC<Props> = ({
  liveLab,
  analytics,
  geminiConfigured,
  geminiModel,
  onOpenLiveOps,
  onOpenTimeMachine,
}) => {
  const [showTechTiming, setShowTechTiming] = useState(false);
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
  const latestCustomerTx = (liveLab?.recent_transactions ?? []).find(
    (t) => t.tx_kind === 'customer' || !t.tx_kind
  );

  return (
    <div className="space-y-5">
      {/* Header + Operational Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#273444] bg-[#101722] p-5">
        <div>
          <div className="text-[11px] font-semibold tracking-wider text-[#2DD4BF] uppercase">
            Autonomous Resilience Engine · Don&apos;t just detect failures. Heal them.
          </div>
          <h1 className="mt-1 text-lg font-semibold text-[#F0F6FC]">Operational Overview</h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {liveLab?.lab_active
              ? activeCount > 0
                ? `${activeCount} active live incident detected across ${services.length} supervised services.`
                : `All ${healthyCount} of ${services.length} supervised services are healthy with ${
                    liveLab.transaction_availability ? 'checkout available' : 'checkout degraded'
                  }.`
              : 'Live Infrastructure Lab is currently inactive. Open Live Operations to start the real Order API and Payment Worker.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenLiveOps}
          className="inline-flex items-center gap-2 rounded-md bg-[#2DD4BF] px-4 py-2 text-xs font-semibold text-[#0B1018] transition hover:bg-[#5eead4]"
        >
          Open Live Operations <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Measured KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            Monitored Live Services
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-[#46C98A]">
              {healthyCount}
            </span>
            <span className="font-mono text-sm text-[#94A3B8]">/ {services.length} healthy</span>
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Lab status: {liveLab?.lab_active ? 'Active' : 'Inactive'}
          </div>
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            Active Unresolved Incidents
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold ${
              activeCount > 0 ? 'text-[#F07178]' : 'text-[#F0F6FC]'
            }`}
          >
            {activeCount}
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Total recorded: {incidents.length}
          </div>
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            Latest Verified Recovery
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#2DD4BF]">
            {formatDurationHuman(latestRecoveryMs)}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
            <span>
              {latestResolved ? `Incident ${latestResolved.id}` : 'No verified recovery in session'}
            </span>
            {latestRecoveryMs !== null && (
              <button
                type="button"
                onClick={() => setShowTechTiming((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[#2DD4BF] hover:underline"
              >
                Exact
                {showTechTiming ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>
          {showTechTiming && latestRecoveryMs !== null && (
            <div className="mt-1 font-mono text-[10px] text-[#94A3B8]">
              Measured exact: {formatDurationExact(latestRecoveryMs)}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            Transaction Availability
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold">
            {liveLab?.lab_active ? (
              liveLab.transaction_availability ? (
                <span className="inline-flex items-center gap-1.5 text-[#46C98A]">
                  <CheckCircle2 className="h-4 w-4" /> Available
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#F07178]">
                  <XCircle className="h-4 w-4" /> Unavailable
                </span>
              )
            ) : (
              <span className="text-[#94A3B8]">N/A (Lab inactive)</span>
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#94A3B8]">
            {latestCustomerTx
              ? `Latest: ${latestCustomerTx.ok ? '200 OK' : `HTTP ${latestCustomerTx.http_status ?? 'ERR'}`} (${latestCustomerTx.duration_ms}ms)`
              : 'No orders observed'}
          </div>
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            Live Operating Mode
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-lg font-semibold text-[#F0F6FC] uppercase">
            <ShieldCheck className="h-4 w-4 text-[#2DD4BF]" />
            {mode}
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            Emergency Stop: {liveLab?.recovery?.emergency_stop ? 'ACTIVE' : 'Clear'}
          </div>
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="text-[11px] font-medium text-[#94A3B8] uppercase">
            AI Investigation Provider
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-sm font-semibold text-[#9D8DF1]">
            <Cpu className="h-4 w-4" />
            {geminiConfigured
              ? geminiModel || 'gemini-3.5-flash-lite'
              : analytics?.ai_mode === 'live-gemini'
                ? 'Gemini Connected'
                : 'Deterministic Fallback Only'}
          </div>
          <div className="mt-1 text-[11px] text-[#94A3B8]">
            {geminiConfigured ? 'Live API key configured' : 'API key not configured'}
          </div>
        </div>
      </div>

      {/* Reused Live Infrastructure Topology */}
      <LiveTopologyInteractive
        services={services}
        labActive={Boolean(liveLab?.lab_active)}
        transactionAvailability={Boolean(liveLab?.transaction_availability)}
        activeIncident={liveLab?.active_incident ?? null}
      />

      {/* Recent Resolved Incidents & Verification Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
              Recent Resolved Incidents
            </h2>
            <button
              onClick={onOpenTimeMachine}
              className="text-xs font-medium text-[#2DD4BF] hover:underline"
            >
              Open Time Machine
            </button>
          </div>
          {resolvedIncidents.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">
              No resolved incidents recorded in this session yet.
            </p>
          ) : (
            <div className="space-y-2">
              {resolvedIncidents.slice(0, 4).map((inc) => (
                <div
                  key={inc.id}
                  className="flex items-center justify-between rounded-md border border-[#273444] bg-[#141D2B] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#2DD4BF]">{inc.id}</span>
                    <span className="ml-2 text-[#F0F6FC]">{inc.suspected_component}</span>
                    <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                      {new Date(inc.detected_at).toLocaleTimeString()} ·{' '}
                      {inc.investigation?.provider ?? 'no investigation'}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-[#46C98A]">
                    <div>RESOLVED</div>
                    {inc.stage_timings_ms?.fault_to_resolution_ms !== undefined && (
                      <div className="text-[#94A3B8]">
                        {inc.stage_timings_ms.fault_to_resolution_ms}ms
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[#273444] bg-[#101722] p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            <Clock className="h-3.5 w-3.5" /> Latest Verification Result
          </h2>
          {latestResolved?.verification_result ? (
            <div className="space-y-2 rounded-md border border-[#273444] bg-[#141D2B] p-3 text-xs">
              <div className="font-semibold text-[#46C98A]">
                {String(latestResolved.verification_result.summary ?? 'Verified')}
              </div>
              <div className="font-mono text-[11px] text-[#94A3B8]">
                Incident: {latestResolved.id} · Probes:{' '}
                {latestResolved.verification_result.consecutive_passed}/
                {latestResolved.verification_result.consecutive_required}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#94A3B8]">
              No independent recovery verification executed in this session yet.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
