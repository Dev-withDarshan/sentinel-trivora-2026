import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import type { LiveLabIncident, LiveLabService } from '../types';

interface Props {
  services: LiveLabService[];
  labActive: boolean;
  transactionAvailability: boolean;
  activeIncident: LiveLabIncident | null;
}

const STATE_BADGE: Record<string, string> = {
  healthy: 'border-[#46C98A]/40 bg-[#46C98A]/10 text-[#46C98A]',
  degraded: 'border-[#E5AA57]/40 bg-[#E5AA57]/10 text-[#E5AA57]',
  unavailable: 'border-[#F07178]/40 bg-[#F07178]/10 text-[#F07178]',
  recovering: 'border-[#2DD4BF]/40 bg-[#2DD4BF]/10 text-[#2DD4BF]',
  starting: 'border-[#E5AA57]/40 bg-[#E5AA57]/10 text-[#E5AA57]',
  inactive: 'border-[#273444] bg-[#141D2B] text-[#94A3B8]',
  unknown: 'border-[#273444] bg-[#141D2B] text-[#94A3B8]',
};

export const LiveTopologyInteractive: React.FC<Props> = ({
  services,
  labActive,
  transactionAvailability,
  activeIncident,
}) => {
  const [selectedService, setSelectedService] = useState<string>('demo-payment-worker');
  const orderSvc = services.find((s) => s.service === 'demo-order-api');
  const paySvc = services.find((s) => s.service === 'demo-payment-worker');
  const inspected = services.find((s) => s.service === selectedService) ?? paySvc ?? orderSvc;

  const payFailed = paySvc && paySvc.operational_state === 'unavailable';

  return (
    <div className="rounded-lg border border-[#273444] bg-[#101722] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Live Infrastructure Topology &amp; Dependency Impact
          </h2>
          <p className="text-[11px] text-[#94A3B8]">
            Click a service node to inspect process tree, HTTP readiness, and resource telemetry.
          </p>
        </div>
        {activeIncident && (
          <span className="rounded border border-[#F07178]/40 bg-[#F07178]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#F07178]">
            Suspected Origin: {activeIncident.suspected_component}
          </span>
        )}
      </div>

      {/* 3-Node Horizontal Flow */}
      <div className="grid grid-cols-1 items-center gap-2 md:grid-cols-11">
        {/* Customer Transactions */}
        <div className="rounded-lg border border-[#273444] bg-[#141D2B] p-3 md:col-span-3">
          <div className="text-[10px] font-semibold text-[#94A3B8] uppercase">Entrypoint</div>
          <div className="mt-0.5 text-xs font-semibold text-[#F0F6FC]">Customer Orders</div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium">
            {!labActive ? (
              <span className="inline-flex items-center gap-1 text-[#94A3B8]">
                <HelpCircle className="h-3.5 w-3.5" /> Inactive
              </span>
            ) : transactionAvailability ? (
              <span className="inline-flex items-center gap-1 text-[#46C98A]">
                <CheckCircle2 className="h-3.5 w-3.5" /> Checkout Ready (Inferred)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[#F07178]">
                <XCircle className="h-3.5 w-3.5" /> Failing (502/504)
              </span>
            )}
          </div>
        </div>

        <div className="hidden justify-center md:col-span-1 md:flex">
          <ArrowRight
            className={`h-4 w-4 ${payFailed ? 'text-[#F07178]' : 'text-[#94A3B8]'}`}
          />
        </div>

        {/* Demo Order API */}
        {orderSvc && (
          <button
            type="button"
            onClick={() => setSelectedService('demo-order-api')}
            className={`rounded-lg border p-3 text-left transition md:col-span-3 ${
              selectedService === 'demo-order-api'
                ? 'border-[#2DD4BF] bg-[#141D2B]'
                : 'border-[#273444] bg-[#141D2B] hover:border-[#3b4d63]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xs font-semibold text-[#F0F6FC]">
                demo-order-api
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
                  STATE_BADGE[orderSvc.operational_state ?? 'unknown'] ?? STATE_BADGE.unknown
                }`}
              >
                {orderSvc.operational_state ?? 'unknown'}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-[#94A3B8]">
              {orderSvc.latency_ms !== null ? `${orderSvc.latency_ms}ms` : 'N/A'} ·{' '}
              {orderSvc.memory_mib !== null && orderSvc.memory_mib !== undefined
                ? `${orderSvc.memory_mib} MiB`
                : 'Mem N/A'}
            </div>
            <div className="mt-0.5 text-[10px] text-[#94A3B8]">
              Process: {orderSvc.process_alive ? 'Alive' : 'Down'} · /healthz:{' '}
              {orderSvc.readiness_ok ? '200' : orderSvc.error_class}
            </div>
          </button>
        )}

        <div className="hidden flex-col items-center justify-center md:col-span-1 md:flex">
          <ArrowRight
            className={`h-4 w-4 ${payFailed ? 'text-[#F07178]' : 'text-[#94A3B8]'}`}
          />
          <span className="text-[9px] text-[#94A3B8]">HTTP</span>
        </div>

        {/* Demo Payment Worker */}
        {paySvc && (
          <button
            type="button"
            onClick={() => setSelectedService('demo-payment-worker')}
            className={`rounded-lg border p-3 text-left transition md:col-span-3 ${
              selectedService === 'demo-payment-worker'
                ? 'border-[#2DD4BF] bg-[#141D2B]'
                : 'border-[#273444] bg-[#141D2B] hover:border-[#3b4d63]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-xs font-semibold text-[#F0F6FC]">
                demo-payment-worker
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
                  STATE_BADGE[paySvc.operational_state ?? 'unknown'] ?? STATE_BADGE.unknown
                }`}
              >
                {paySvc.operational_state ?? 'unknown'}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[11px] text-[#94A3B8]">
              {paySvc.latency_ms !== null ? `${paySvc.latency_ms}ms` : 'N/A'} ·{' '}
              {paySvc.memory_mib !== null && paySvc.memory_mib !== undefined
                ? `${paySvc.memory_mib} MiB`
                : 'Mem N/A'}
            </div>
            <div className="mt-0.5 text-[10px] text-[#94A3B8]">
              Process: {paySvc.process_alive ? 'Alive' : 'Down'} · /healthz:{' '}
              {paySvc.readiness_ok ? '200' : paySvc.error_class}
            </div>
          </button>
        )}
      </div>

      {/* Selected Service Detailed Telemetry Inspector */}
      {inspected && (
        <div className="grid grid-cols-2 gap-2 rounded-md border border-[#273444] bg-[#0B1018] p-3 text-xs sm:grid-cols-5">
          <div>
            <div className="text-[10px] text-[#94A3B8] uppercase">Inspected Service</div>
            <div className="font-mono font-semibold text-[#2DD4BF]">{inspected.service}</div>
            <div className="font-mono text-[10px] text-[#94A3B8]">
              Launcher PID: {inspected.pid ?? 'Stopped'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8] uppercase">Latency &amp; Baseline</div>
            <div className="font-mono text-[#F0F6FC]">
              {inspected.latency_ms !== null ? `${inspected.latency_ms} ms` : 'N/A'}
            </div>
            <div className="font-mono text-[10px] text-[#94A3B8]">
              {inspected.baseline?.state === 'ready'
                ? `Med ${inspected.baseline.median_ms}ms`
                : `Learning (${inspected.baseline?.sample_count ?? 0}/${inspected.baseline?.required_samples ?? 10})`}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8] uppercase">CPU / Memory</div>
            <div className="font-mono text-[#F0F6FC]">
              {inspected.cpu_pct !== null ? `${inspected.cpu_pct}%` : 'N/A'} /{' '}
              {inspected.memory_mib !== null && inspected.memory_mib !== undefined
                ? `${inspected.memory_mib} MiB`
                : 'N/A'}
            </div>
            <div className="font-mono text-[10px] text-[#94A3B8] leading-snug">
              {inspected.metrics_note}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8] uppercase">
              Probe Availability ({inspected.observation_window_size} samples)
            </div>
            <div className="font-mono text-[#46C98A]">
              {inspected.availability_pct !== null ? `${inspected.availability_pct}%` : 'N/A'}
            </div>
            <div className="font-mono text-[10px] text-[#94A3B8]">
              OK {inspected.probe_success_count} / Fail {inspected.probe_failed_count}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#94A3B8] uppercase">Last Probe</div>
            <div className="font-mono text-[#F0F6FC]">
              {inspected.last_probe_at
                ? new Date(inspected.last_probe_at).toLocaleTimeString()
                : 'Not probed'}
            </div>
            <div className="font-mono text-[10px] text-[#94A3B8]">
              HTTP {inspected.http_status ?? 'N/A'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
