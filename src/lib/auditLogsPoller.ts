export type AuditLogsFetchTrigger = 'query' | 'manual' | 'background';

export interface AuditLogsQuery {
  sourceFilter: string;
  faultFilter: string;
  targetSearch: string;
}

export interface AuditLogsPayload<TLog = unknown, TSummary = unknown> {
  success?: boolean;
  logs?: TLog[];
  summary?: TSummary | null;
}

export interface AuditLogsSessionQuery {
  active: boolean;
  userKey: string | null;
  query: AuditLogsQuery;
}

export interface AuditLogsPollerOptions<TLog = unknown, TSummary = unknown> {
  fetchLogs: (url: string, signal: AbortSignal) => Promise<AuditLogsPayload<TLog, TSummary> | null>;
  onData: (payload: { logs: TLog[]; summary: TSummary | null }) => void;
  onSettled?: () => void;
  onRefreshingChange?: (isRefreshing: boolean) => void;
  onError?: (err: unknown) => void;
  onReset?: () => void;
  pollIntervalMs?: number;
  initialAutoRefresh?: boolean;
  isDocumentHidden?: () => boolean;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

export interface AuditLogsPoller {
  syncSessionAndQuery(next: AuditLogsSessionQuery): Promise<void>;
  refreshManual(): Promise<void>;
  triggerBackgroundRefresh(): Promise<void>;
  setAutoRefresh(enabled: boolean): void;
  handleVisibilityChange(): void;
  dispose(): void;
  isInFlight(): boolean;
  getInFlightTrigger(): AuditLogsFetchTrigger | null;
}

interface InFlightRequest {
  seq: number;
  trigger: AuditLogsFetchTrigger;
  controller: AbortController;
  promise: Promise<void>;
}

export function buildAuditLogsUrl(query: AuditLogsQuery): string {
  const params = new URLSearchParams({ limit: '50' });
  if (query.sourceFilter !== 'ALL') params.set('source', query.sourceFilter);
  if (query.faultFilter !== 'ALL') params.set('fault', query.faultFilter);
  if (query.targetSearch.trim()) params.set('target', query.targetSearch.trim());
  return `/api/audit/logs?${params.toString()}`;
}

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
}

/**
 * Coordinates audit log fetching, filter-change cancellation, manual refresh,
 * and post-settlement background polling.
 *
 * Key invariants:
 * - Background polling and visibility wakeups never abort an in-flight request.
 * - The next poll timer is scheduled only after the active request settles, preventing
 *   slow responses (> pollIntervalMs) from starving and never completing.
 * - Filter/query changes, account switches, and logout always abort superseded requests
 *   and reject stale out-of-order responses via a monotonic sequence number.
 */
export function createAuditLogsPoller<TLog = unknown, TSummary = unknown>(
  options: AuditLogsPollerOptions<TLog, TSummary>
): AuditLogsPoller {
  const pollIntervalMs = options.pollIntervalMs ?? 6_000;
  const isDocumentHidden =
    options.isDocumentHidden ?? (() => typeof document !== 'undefined' && document.hidden);
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

  let requestSeq = 0;
  let active = false;
  let currentUserKey: string | null = null;
  let currentQueryUrl: string | null = null;
  let autoRefresh = options.initialAutoRefresh ?? true;
  let refreshing = false;
  let inFlight: InFlightRequest | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const setRefreshing = (next: boolean) => {
    if (refreshing === next) return;
    refreshing = next;
    options.onRefreshingChange?.(next);
  };

  const clearPollTimer = () => {
    if (pollTimer !== null) {
      clearTimer(pollTimer);
      pollTimer = null;
    }
  };

  const abortInFlight = () => {
    if (inFlight) {
      const prev = inFlight;
      inFlight = null;
      prev.controller.abort();
    }
  };

  const scheduleNextPoll = () => {
    if (disposed || !active || !autoRefresh || !currentQueryUrl) return;
    if (inFlight !== null) return;
    if (isDocumentHidden()) return;

    clearPollTimer();
    pollTimer = setTimer(() => {
      pollTimer = null;
      void runFetch('background');
    }, pollIntervalMs);
  };

  const runFetch = (trigger: AuditLogsFetchTrigger): Promise<void> => {
    if (disposed || !active || !currentQueryUrl) {
      return Promise.resolve();
    }

    if (trigger === 'background') {
      if (isDocumentHidden()) {
        return Promise.resolve();
      }
      // Never cancel or overlap an already in-flight request from a background poll.
      if (inFlight !== null) {
        return Promise.resolve();
      }
    } else if (trigger === 'manual') {
      // Avoid cancelling an already in-flight manual refresh.
      if (inFlight !== null && inFlight.trigger === 'manual') {
        return inFlight.promise;
      }
      clearPollTimer();
      abortInFlight();
      setRefreshing(true);
    } else {
      // Query / filter / session change supersedes any previous request.
      clearPollTimer();
      abortInFlight();
      setRefreshing(false);
    }

    clearPollTimer();
    const seq = ++requestSeq;
    const controller = new AbortController();
    const url = currentQueryUrl;

    const promise = (async () => {
      try {
        const data = await options.fetchLogs(url, controller.signal);
        if (!disposed && active && seq === requestSeq && data && data.success) {
          options.onData({
            logs: Array.isArray(data.logs) ? data.logs : [],
            summary: data.summary ?? null,
          });
        }
      } catch (err) {
        if (!controller.signal.aborted && !isAbortError(err)) {
          options.onError?.(err);
        }
      } finally {
        if (inFlight?.seq === seq) {
          inFlight = null;
        }
        if (!disposed && active && seq === requestSeq) {
          options.onSettled?.();
          setRefreshing(false);
          scheduleNextPoll();
        }
      }
    })();

    inFlight = { seq, trigger, controller, promise };
    return promise;
  };

  return {
    syncSessionAndQuery(next: AuditLogsSessionQuery): Promise<void> {
      if (disposed) return Promise.resolve();

      if (!next.active) {
        const wasActiveOrHadUser = active || currentUserKey !== null || inFlight !== null;
        active = false;
        currentUserKey = null;
        currentQueryUrl = null;
        requestSeq += 1;
        clearPollTimer();
        abortInFlight();
        if (wasActiveOrHadUser) {
          setRefreshing(false);
          options.onReset?.();
        }
        return Promise.resolve();
      }

      const nextUrl = buildAuditLogsUrl(next.query);
      const userChanged = currentUserKey !== null && currentUserKey !== next.userKey;
      const unchanged = active && !userChanged && currentQueryUrl === nextUrl;

      if (unchanged) {
        return Promise.resolve();
      }

      if (userChanged) {
        options.onReset?.();
      }

      active = true;
      currentUserKey = next.userKey;
      currentQueryUrl = nextUrl;
      return runFetch('query');
    },

    refreshManual(): Promise<void> {
      return runFetch('manual');
    },

    triggerBackgroundRefresh(): Promise<void> {
      return runFetch('background');
    },

    setAutoRefresh(enabled: boolean): void {
      if (disposed) return;
      autoRefresh = enabled;
      if (!enabled) {
        clearPollTimer();
      } else {
        scheduleNextPoll();
      }
    },

    handleVisibilityChange(): void {
      if (disposed || !active || !autoRefresh) return;
      if (isDocumentHidden()) {
        clearPollTimer();
        return;
      }
      if (inFlight !== null) {
        return;
      }
      void runFetch('background');
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      active = false;
      requestSeq += 1;
      clearPollTimer();
      abortInFlight();
    },

    isInFlight(): boolean {
      return inFlight !== null;
    },

    getInFlightTrigger(): AuditLogsFetchTrigger | null {
      return inFlight?.trigger ?? null;
    },
  };
}
