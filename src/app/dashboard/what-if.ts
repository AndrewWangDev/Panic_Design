import type { W1CoordSource } from '@/lib/chaosParams';

interface WhatIfRunTelemetry {
  t1?: number;
  t2?: number;
  t3?: number;
  totalLatency?: number;
  status?: number;
  executedFault?: string | null;
  mutilatedStrategy?: string | null;
  isNxDomain?: boolean;
  isAuthError?: boolean;
  bodyReadFailed?: boolean;
}

type Coordinate = [number, number];

interface RunObservations extends WhatIfRunTelemetry {
  w1?: Coordinate | null;
  w2?: Coordinate | null;
  w3?: Coordinate | null;
  w1Source?: W1CoordSource;
  w1_colo?: string;
  w2_colo?: string;
  colo?: string;
  resolvedIp?: string;
  actualPacketLossRate?: string;
  chaosReason?: string | null;
}

export interface RunConfiguration {
  targetHost: string;
  fault: string | null;
  latency: number;
  jitter: number;
  distribution: string;
  packetLoss: number | string;
  mutilationStrategy: string;
}

export function createWhatIfRunSnapshot(id: number, config: RunConfiguration, observations: RunObservations) {
  const { w1, w2, w3, status, executedFault, actualPacketLossRate } = observations;
  const w1_colo = observations.w1_colo || 'UNKNOWN';
  const w2_colo = observations.w2_colo || observations.colo || 'UNKNOWN';
  const resolvedIp = observations.resolvedIp && !['Unknown IP', 'Unresolved'].includes(observations.resolvedIp)
    ? observations.resolvedIp : undefined;
  const roundTrip = (oneWay: number | undefined) =>
    typeof oneWay === 'number' && Number.isFinite(oneWay) && oneWay > 0 ? Math.round(oneWay * 2) : undefined;
  const t1_rtt = roundTrip(observations.t1);
  // RUN uses zero when the upstream RTT header is absent. Fault outcome is recorded separately.
  const t3_rtt = roundTrip(observations.t3);
  const t2 = typeof observations.t2 === 'number' && Number.isFinite(observations.t2) && observations.t2 >= 0
    ? observations.t2 : undefined;
  const confirmedStatus = typeof status === 'number' && status >= 100 && status <= 599 ? status : undefined;
  return {
    id,
    usable: !!confirmedStatus && !observations.isAuthError && !observations.isNxDomain &&
      (t1_rtt !== undefined || t2 !== undefined || t3_rtt !== undefined || !!executedFault),
    incomplete: observations.bodyReadFailed === true,
    w1Source: observations.w1Source,
    isNxDomain: observations.isNxDomain,
    mapFault: executedFault === 'DROP_444' || executedFault === '444' ? '444'
      : (observations.chaosReason ? 'latency' : config.fault || 'latency'),
    runDisplayT1: (config.fault === '429' || config.fault === '502') && !observations.chaosReason
      ? Math.round(observations.totalLatency ?? 0) : t1_rtt,
    baseline: {
      ...config,
      actualPacketLossRate,
      statusCodeBreakdown: confirmedStatus ? String(confirmedStatus) : undefined,
      resolvedIp,
      telemetry: selectWhatIfRunTelemetry(observations),
      w1_colo, w2_colo, t1_rtt, t2, t3_rtt,
      w1: w1 ? [...w1] as Coordinate : w1,
      w2: w2 ? [...w2] as Coordinate : w2,
      w3: w3 ? [...w3] as Coordinate : w3,
    },
  };
}

export type WhatIfRunSnapshot = ReturnType<typeof createWhatIfRunSnapshot>;

export function selectWhatIfRunTelemetry(telemetry: WhatIfRunTelemetry | null) {
  if (!telemetry) return null;

  // Topology is sent separately. Keep upstream response content in RUN.
  return {
    t1: telemetry.t1,
    t2: telemetry.t2,
    t3: telemetry.t3,
    totalLatency: telemetry.totalLatency,
    status: telemetry.status,
    executedFault: telemetry.executedFault,
    mutilatedStrategy: telemetry.mutilatedStrategy,
    isNxDomain: telemetry.isNxDomain,
    isAuthError: telemetry.isAuthError,
    bodyReadFailed: telemetry.bodyReadFailed,
  };
}

export function getWhatIfErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;

  if ('error_message' in payload && typeof payload.error_message === 'string' && payload.error_message.trim()) {
    return payload.error_message;
  }
  if ('error' in payload && typeof payload.error === 'string' && payload.error.trim()) {
    return payload.error;
  }
}
