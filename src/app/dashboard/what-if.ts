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
}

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
