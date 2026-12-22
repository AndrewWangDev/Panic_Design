export interface RawWebProbePayload {
  gatewayUrl?: string;
  resolvedIp?: string;
  telemetry?: {
    t1?: number;
    t2?: number;
    t3?: number;
    w1?: [number, number] | null;
    w1Source?: 'edge_header' | 'colo_dict' | 'unknown' | 'missing';
    w2?: [number, number] | null;
    w3?: [number, number] | null;
    colo?: string;
    w1_colo?: string;
    w2_colo?: string;
    w3_colo?: string;
    w2_distance?: number;
    alpha_weight?: number | null;
    isHysteresisTriggered?: boolean;
    t1DeltaPercent?: number;
    t1DeltaSign?: string;
    skippedLgpaReason?: string | null;
    executedFault?: string | null;
    mutilatedStrategy?: string | null;
    [key: string]: unknown;
  } | null;
  status?: number;
  statusText?: string;
  responseBody?: string;
  bodyReadFailed?: boolean;
  totalLatency?: number;
  chaosReason?: string | null;
  chaosClientContext?: string | null;
  executedFault?: string | null;
  mutilatedStrategy?: string | null;
  isAuthError?: boolean;
  isGatewayError?: boolean;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

export type ClassifiedWebProbeResult =
  | {
      kind: 'control_plane_error';
      httpStatus: number;
      httpStatusText: string;
      errorMessage: string;
    }
  | {
      kind: 'gateway_rejection' | 'gateway_offline' | 'nxdomain';
      data: RawWebProbePayload;
      bodyReadFailed: boolean;
      isNxDomain: boolean;
    }
  | {
      kind: 'gateway_result';
      data: RawWebProbePayload & { telemetry: NonNullable<RawWebProbePayload['telemetry']> };
      bodyReadFailed: boolean;
    };

export function formatOptionalMs(value: unknown, multiplier: number = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '--';
  }
  return `${Math.round(value * multiplier)}ms`;
}

export function classifyWebProbeResponse(
  resOk: boolean,
  httpStatus: number,
  httpStatusText: string,
  rawData: unknown
): ClassifiedWebProbeResult {
  const data =
    rawData && typeof rawData === 'object' ? (rawData as RawWebProbePayload) : null;

  if (!resOk || !data) {
    const errorMessage =
      (typeof data?.message === 'string' && data.message.trim()) ||
      (typeof data?.error === 'string' && data.error.trim()) ||
      httpStatusText ||
      'Control Plane request failed';
    return {
      kind: 'control_plane_error',
      httpStatus,
      httpStatusText,
      errorMessage,
    };
  }

  const bodyReadFailed = data.bodyReadFailed === true;
  const isNxDomain = !bodyReadFailed && data.resolvedIp === 'Unresolved';
  const isGatewayRejection = data.isAuthError === true;
  const isGatewayOffline = data.isGatewayError === true && !isGatewayRejection && !isNxDomain;

  if (isNxDomain) {
    return { kind: 'nxdomain', data, bodyReadFailed, isNxDomain: true };
  }
  if (isGatewayRejection) {
    return { kind: 'gateway_rejection', data, bodyReadFailed, isNxDomain: false };
  }
  if (isGatewayOffline) {
    return { kind: 'gateway_offline', data, bodyReadFailed, isNxDomain: false };
  }
  if (!data.telemetry) {
    const errorMessage =
      (typeof data.message === 'string' && data.message.trim()) ||
      (typeof data.error === 'string' && data.error.trim()) ||
      'Gateway telemetry unavailable';
    return {
      kind: 'control_plane_error',
      httpStatus,
      httpStatusText,
      errorMessage,
    };
  }

  return {
    kind: 'gateway_result',
    data: data as RawWebProbePayload & { telemetry: NonNullable<RawWebProbePayload['telemetry']> },
    bodyReadFailed,
  };
}

export interface GatewayDisplayInfo {
  baseUrl: string;
  requestUrl: string;
  host: string;
  isHttps: boolean;
}

export function formatGatewayDisplay(baseUrl: string): GatewayDisplayInfo {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    return {
      baseUrl: trimmed,
      requestUrl: `${trimmed}/`,
      host: parsed.host,
      isHttps: parsed.protocol === 'https:',
    };
  } catch {
    return {
      baseUrl: trimmed,
      requestUrl: trimmed ? `${trimmed}/` : '',
      host: trimmed,
      isHttps: trimmed.startsWith('https://'),
    };
  }
}

export function buildGatewayCurlCommand(tokenValue: string, baseUrl: string): string {
  const { requestUrl } = formatGatewayDisplay(baseUrl);
  return `export PANIC_TOKEN="${tokenValue}"\ncurl -i -H "X-Chaos-Token: $PANIC_TOKEN" "${requestUrl}"`;
}
