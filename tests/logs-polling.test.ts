import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAuditLogsUrl,
  createAuditLogsPoller,
  type AuditLogsPayload,
} from '@/lib/auditLogsPoller';

interface MockLog {
  id: string;
}

interface MockSummary {
  totalInjections: number;
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

describe('AuditLogsPoller', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds query URLs with trimmed target and active filters only', () => {
    expect(
      buildAuditLogsUrl({ sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '   ' })
    ).toBe('/api/audit/logs?limit=50');

    expect(
      buildAuditLogsUrl({
        sourceFilter: 'AGENT_API',
        faultFilter: 'DROP_444',
        targetSearch: '  api.example.com  ',
      })
    ).toBe('/api/audit/logs?limit=50&source=AGENT_API&fault=DROP_444&target=api.example.com');
  });

  it('allows 7s slow responses to complete under default 6s auto-refresh over 30s without starvation', async () => {
    vi.useFakeTimers();

    let startedCount = 0;
    let abortedCount = 0;
    let completedCount = 0;
    let settledCount = 0;
    const receivedSnapshots: MockLog[][] = [];

    const fetchLogs = vi.fn((_url: string, signal: AbortSignal) => {
      const reqId = ++startedCount;
      return new Promise<AuditLogsPayload<MockLog, MockSummary>>((resolve, reject) => {
        const timer = setTimeout(() => {
          completedCount += 1;
          resolve({
            success: true,
            logs: [{ id: `log-${reqId}` }],
            summary: { totalInjections: reqId },
          });
        }, 7_000);

        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            abortedCount += 1;
            reject(createAbortError());
          },
          { once: true }
        );
      });
    });

    const poller = createAuditLogsPoller<MockLog, MockSummary>({
      fetchLogs,
      pollIntervalMs: 6_000,
      isDocumentHidden: () => false,
      onData: ({ logs }) => {
        receivedSnapshots.push(logs);
      },
      onSettled: () => {
        settledCount += 1;
      },
    });

    void poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });

    // At 6s (previous regression point), request #1 must still be in-flight and NOT aborted.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(startedCount).toBe(1);
    expect(abortedCount).toBe(0);
    expect(completedCount).toBe(0);
    expect(poller.isInFlight()).toBe(true);

    // At 7s, request #1 completes and updates UI state.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(completedCount).toBe(1);
    expect(settledCount).toBe(1);
    expect(receivedSnapshots).toEqual([[{ id: 'log-1' }]]);
    expect(poller.isInFlight()).toBe(false);

    // Advance to 30s total:
    // T=13s -> req #2 starts; T=20s -> req #2 completes; T=26s -> req #3 starts.
    await vi.advanceTimersByTimeAsync(23_000);
    expect(abortedCount).toBe(0);
    expect(completedCount).toBe(2);
    expect(startedCount).toBe(3);
    expect(receivedSnapshots).toEqual([[{ id: 'log-1' }], [{ id: 'log-2' }]]);

    // At T=33s, request #3 completes cleanly as well.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(abortedCount).toBe(0);
    expect(completedCount).toBe(3);
    expect(receivedSnapshots).toEqual([[{ id: 'log-1' }], [{ id: 'log-2' }], [{ id: 'log-3' }]]);

    poller.dispose();
  });

  it('never cancels an in-flight slow manual refresh from 6s polling, visibility events, or duplicate clicks', async () => {
    vi.useFakeTimers();

    let reqIndex = 0;
    let abortedCount = 0;
    const refreshingHistory: boolean[] = [];
    const receivedIds: string[] = [];

    const fetchLogs = vi.fn((_url: string, signal: AbortSignal) => {
      const current = ++reqIndex;
      const delayMs = current === 1 ? 500 : 7_000;
      return new Promise<AuditLogsPayload<MockLog, MockSummary>>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve({
            success: true,
            logs: [{ id: `snap-${current}` }],
            summary: { totalInjections: current },
          });
        }, delayMs);

        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            abortedCount += 1;
            reject(createAbortError());
          },
          { once: true }
        );
      });
    });

    const poller = createAuditLogsPoller<MockLog, MockSummary>({
      fetchLogs,
      pollIntervalMs: 6_000,
      isDocumentHidden: () => false,
      onData: ({ logs }) => {
        receivedIds.push(logs[0]?.id ?? '');
      },
      onRefreshingChange: (value) => {
        refreshingHistory.push(value);
      },
    });

    void poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });

    // Complete fast initial query at T=500ms; next background poll scheduled for T=6500ms.
    await vi.advanceTimersByTimeAsync(500);
    expect(receivedIds).toEqual(['snap-1']);

    // At T=5500ms (1s before the scheduled poll), trigger manual refresh that takes 7s.
    await vi.advanceTimersByTimeAsync(5_000);
    const manualPromise = poller.refreshManual();
    expect(refreshingHistory).toEqual([true]);
    expect(poller.getInFlightTrigger()).toBe('manual');

    // Duplicate manual clicks, background triggers, and visibility wakeups must not abort it.
    const duplicatePromise = poller.refreshManual();
    expect(duplicatePromise).toBe(manualPromise);
    await poller.triggerBackgroundRefresh();
    poller.handleVisibilityChange();

    // Advance 6.5s (past the 6s polling window); manual refresh must remain intact.
    await vi.advanceTimersByTimeAsync(6_500);
    expect(abortedCount).toBe(0);
    expect(fetchLogs).toHaveBeenCalledTimes(2);
    expect(poller.getInFlightTrigger()).toBe('manual');

    // Finish manual refresh at +7s total.
    await vi.advanceTimersByTimeAsync(500);
    await manualPromise;
    expect(abortedCount).toBe(0);
    expect(receivedIds).toEqual(['snap-1', 'snap-2']);
    expect(refreshingHistory).toEqual([true, false]);

    // 6s after manual refresh settles, background polling resumes.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(fetchLogs).toHaveBeenCalledTimes(3);
    expect(poller.getInFlightTrigger()).toBe('background');

    poller.dispose();
  });

  it('aborts superseded requests on filter changes and ignores stale out-of-order responses', async () => {
    const signals: AbortSignal[] = [];
    const resolvers: Array<(payload: AuditLogsPayload<MockLog, MockSummary>) => void> = [];
    const urls: string[] = [];
    const receivedIds: string[] = [];
    const refreshingStates: boolean[] = [];

    const poller = createAuditLogsPoller<MockLog, MockSummary>({
      fetchLogs: (url, signal) => {
        urls.push(url);
        signals.push(signal);
        return new Promise<AuditLogsPayload<MockLog, MockSummary>>((resolve) => {
          resolvers.push(resolve);
        });
      },
      onData: ({ logs }) => {
        receivedIds.push(logs[0]?.id ?? '');
      },
      onRefreshingChange: (state) => {
        refreshingStates.push(state);
      },
      initialAutoRefresh: false,
    });

    // Initial query A
    const first = poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(signals[0].aborted).toBe(false);

    // Filter changes to B while A is still pending (even if A ignores AbortSignal)
    const second = poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'AGENT_API', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Resolve B first, then resolve stale A afterwards
    resolvers[1]({ success: true, logs: [{ id: 'filter-B' }], summary: { totalInjections: 2 } });
    await second;
    resolvers[0]({ success: true, logs: [{ id: 'stale-A' }], summary: { totalInjections: 1 } });
    await first;

    expect(urls).toEqual([
      '/api/audit/logs?limit=50',
      '/api/audit/logs?limit=50&source=AGENT_API',
    ]);
    expect(receivedIds).toEqual(['filter-B']);

    // Start a manual refresh, then change filter before it resolves: manual spinner must clear.
    const manual = poller.refreshManual();
    expect(refreshingStates).toEqual([true]);

    const third = poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'WEB_DASHBOARD', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(signals[2].aborted).toBe(true);
    expect(refreshingStates).toEqual([true, false]);

    resolvers[3]({ success: true, logs: [{ id: 'filter-C' }], summary: { totalInjections: 3 } });
    await third;
    resolvers[2]({ success: true, logs: [{ id: 'stale-manual' }], summary: { totalInjections: 99 } });
    await manual;

    expect(receivedIds).toEqual(['filter-B', 'filter-C']);
    poller.dispose();
  });

  it('respects Page Visibility, autoRefresh toggle, and error recovery without sticking spinners', async () => {
    vi.useFakeTimers();

    let hidden = false;
    let attempt = 0;
    let settledCount = 0;
    const errors: unknown[] = [];
    const refreshingStates: boolean[] = [];
    const receivedIds: string[] = [];

    const fetchLogs = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('Transient network failure');
      }
      return {
        success: true,
        logs: [{ id: `ok-${attempt}` }],
        summary: { totalInjections: attempt },
      };
    });

    const poller = createAuditLogsPoller<MockLog, MockSummary>({
      fetchLogs,
      pollIntervalMs: 6_000,
      isDocumentHidden: () => hidden,
      onData: ({ logs }) => {
        receivedIds.push(logs[0]?.id ?? '');
      },
      onSettled: () => {
        settledCount += 1;
      },
      onRefreshingChange: (state) => {
        refreshingStates.push(state);
      },
      onError: (err) => {
        errors.push(err);
      },
    });

    // Attempt 1 fails -> settles and schedules next poll for recovery
    await poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-1',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(errors).toHaveLength(1);
    expect(settledCount).toBe(1);
    expect(receivedIds).toEqual([]);

    // 6s later, attempt 2 succeeds automatically
    await vi.advanceTimersByTimeAsync(6_000);
    expect(receivedIds).toEqual(['ok-2']);

    // Tab goes hidden -> pending poll is cancelled and no requests fire while hidden
    hidden = true;
    poller.handleVisibilityChange();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchLogs).toHaveBeenCalledTimes(2);

    // Tab becomes visible again -> immediately refreshes once and resumes polling
    hidden = false;
    poller.handleVisibilityChange();
    await Promise.resolve();
    expect(fetchLogs).toHaveBeenCalledTimes(3);
    expect(receivedIds).toEqual(['ok-2', 'ok-3']);

    // Disable autoRefresh -> no further background polls fire
    poller.setAutoRefresh(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchLogs).toHaveBeenCalledTimes(3);

    // Manual refresh still works when autoRefresh is disabled
    await poller.refreshManual();
    expect(fetchLogs).toHaveBeenCalledTimes(4);
    expect(refreshingStates).toEqual([true, false]);

    // Re-enable autoRefresh -> polling resumes after 6s
    poller.setAutoRefresh(true);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(fetchLogs).toHaveBeenCalledTimes(5);

    poller.dispose();
  });

  it('clears state and aborts in-flight requests on logout, user switch, and dispose', async () => {
    vi.useFakeTimers();

    const signals: AbortSignal[] = [];
    const resolvers: Array<(payload: AuditLogsPayload<MockLog, MockSummary>) => void> = [];
    let resetCount = 0;
    const receivedIds: string[] = [];

    const poller = createAuditLogsPoller<MockLog, MockSummary>({
      fetchLogs: (_url, signal) => {
        signals.push(signal);
        return new Promise<AuditLogsPayload<MockLog, MockSummary>>((resolve) => {
          resolvers.push(resolve);
        });
      },
      onData: ({ logs }) => {
        receivedIds.push(logs[0]?.id ?? '');
      },
      onReset: () => {
        resetCount += 1;
      },
      pollIntervalMs: 6_000,
    });

    // User A starts request #1
    const reqA = poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-A',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });

    // Switch to User B before #1 resolves -> aborts #1, resets state, starts #2
    const reqB = poller.syncSessionAndQuery({
      active: true,
      userKey: 'user-B',
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(signals[0].aborted).toBe(true);
    expect(resetCount).toBe(1);

    // Late User A response must be ignored
    resolvers[0]({ success: true, logs: [{ id: 'user-A-leak' }], summary: { totalInjections: 1 } });
    await reqA;
    expect(receivedIds).toEqual([]);

    // User B resolves normally
    resolvers[1]({ success: true, logs: [{ id: 'user-B-ok' }], summary: { totalInjections: 2 } });
    await reqB;
    expect(receivedIds).toEqual(['user-B-ok']);

    // Logout clears state and stops future polling
    await poller.syncSessionAndQuery({
      active: false,
      userKey: null,
      query: { sourceFilter: 'ALL', faultFilter: 'ALL', targetSearch: '' },
    });
    expect(resetCount).toBe(2);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(signals).toHaveLength(2);

    poller.dispose();
  });
});
