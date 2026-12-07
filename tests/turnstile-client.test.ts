import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTurnstileController } from '../src/lib/turnstileController';
import { getTurnstileSiteKey } from '../src/lib/turnstileConfig';

describe('Turnstile Client Controller & Site Key Config', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves pending request on handleSuccess and schedules widget reset', async () => {
    const execute = vi.fn(() => true);
    const reset = vi.fn();
    const ctrl = createTurnstileController({ execute, reset, timeoutMs: 10_000, resetDelaySuccessMs: 500 });

    const p = ctrl.requestToken();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(ctrl.hasPending()).toBe(true);

    ctrl.handleSuccess('tok_success_1');
    await expect(p).resolves.toBe('tok_success_1');
    expect(ctrl.hasPending()).toBe(false);

    vi.advanceTimersByTime(500);
    expect(reset).toHaveBeenCalledTimes(1);
    ctrl.dispose();
  });

  it('immediately rejects pending Promise on handleError instead of hanging forever', async () => {
    const execute = vi.fn(() => true);
    const reset = vi.fn();
    const ctrl = createTurnstileController({ execute, reset, timeoutMs: 10_000, resetDelayErrorMs: 2_000 });

    const p = ctrl.requestToken();
    ctrl.handleError('Turnstile challenge failed');

    await expect(p).rejects.toThrow('Turnstile challenge failed');
    expect(ctrl.hasPending()).toBe(false);

    // Advancing past 10s must not trigger unhandled secondary rejections, and reset runs after 2s
    vi.advanceTimersByTime(10_500);
    expect(reset).toHaveBeenCalledTimes(1);
    ctrl.dispose();
  });

  it('rejects pending Promise on handleExpire, timeout, replacement, and dispose', async () => {
    const execute = vi.fn(() => true);
    const reset = vi.fn();
    const ctrl = createTurnstileController({ execute, reset, timeoutMs: 10_000 });

    // Expire path
    const pExpire = ctrl.requestToken();
    ctrl.handleExpire();
    await expect(pExpire).rejects.toThrow('Turnstile verification expired');

    // Timeout path
    const pTimeout = ctrl.requestToken();
    vi.advanceTimersByTime(10_000);
    await expect(pTimeout).rejects.toThrow('Turnstile verification timeout');

    // Replacement path
    const pFirst = ctrl.requestToken();
    const pSecond = ctrl.requestToken();
    await expect(pFirst).rejects.toThrow('Superseded');
    ctrl.handleSuccess('tok_second');
    await expect(pSecond).resolves.toBe('tok_second');

    // Dispose/unmount path
    const pUnmount = ctrl.requestToken();
    ctrl.dispose();
    await expect(pUnmount).rejects.toThrow('Security component unmounted');
  });

  it('prevents delayed reset after success from interfering with rapid consecutive requests', async () => {
    const events: string[] = [];
    const execute = vi.fn(() => {
      events.push('execute');
      return true;
    });
    const reset = vi.fn(() => {
      events.push('reset');
    });
    const ctrl = createTurnstileController({ execute, reset, timeoutMs: 10_000, resetDelaySuccessMs: 500 });

    const p1 = ctrl.requestToken();
    ctrl.handleSuccess('tok_1');
    await expect(p1).resolves.toBe('tok_1');

    // Second request starts 100ms later (before the 500ms delayed reset fires)
    vi.advanceTimersByTime(100);
    const p2 = ctrl.requestToken();
    expect(events).toEqual(['execute', 'reset', 'execute']);

    // Advancing past the original 500ms mark MUST NOT fire a stale reset while p2 is in-flight
    vi.advanceTimersByTime(600);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(ctrl.hasPending()).toBe(true);

    ctrl.handleSuccess('tok_2');
    await expect(p2).resolves.toBe('tok_2');

    // After p2 completes, its own delayed reset fires cleanly at +500ms
    vi.advanceTimersByTime(500);
    expect(reset).toHaveBeenCalledTimes(2);
    ctrl.dispose();
  });

  it('prevents delayed reset after error or timeout from interfering with immediate retries', async () => {
    const events: string[] = [];
    const execute = vi.fn(() => {
      events.push('execute');
      return true;
    });
    const reset = vi.fn(() => {
      events.push('reset');
    });
    const ctrl = createTurnstileController({
      execute,
      reset,
      timeoutMs: 10_000,
      resetDelaySuccessMs: 500,
      resetDelayErrorMs: 2_000
    });

    // 1. Error -> immediate retry before 2s error-reset timer fires
    const pErr = ctrl.requestToken();
    ctrl.handleError('network glitch');
    await expect(pErr).rejects.toThrow('network glitch');

    vi.advanceTimersByTime(200);
    const pRetry1 = ctrl.requestToken();
    expect(events).toEqual(['execute', 'reset', 'execute']);

    // Advancing past original 2s reset timer must NOT reset during pRetry1
    vi.advanceTimersByTime(3_000);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(ctrl.hasPending()).toBe(true);

    ctrl.handleSuccess('tok_after_error');
    await expect(pRetry1).resolves.toBe('tok_after_error');

    // 2. Timeout -> immediate retry before 2s post-timeout reset timer fires
    vi.advanceTimersByTime(500); // let success reset fire
    expect(reset).toHaveBeenCalledTimes(2);

    const pTimeout = ctrl.requestToken();
    vi.advanceTimersByTime(10_000);
    await expect(pTimeout).rejects.toThrow('Turnstile verification timeout');

    vi.advanceTimersByTime(100);
    const pRetry2 = ctrl.requestToken();
    // Synchronous reset ran before execute for pRetry2
    expect(reset).toHaveBeenCalledTimes(3);

    // Advancing past 2s must NOT trigger a stale reset while pRetry2 is pending
    vi.advanceTimersByTime(3_000);
    expect(reset).toHaveBeenCalledTimes(3);
    expect(ctrl.hasPending()).toBe(true);

    ctrl.handleSuccess('tok_after_timeout');
    await expect(pRetry2).resolves.toBe('tok_after_timeout');
    ctrl.dispose();
  });

  it('flushes delayed reset cleanly when a buffered token is consumed immediately before a second request', async () => {
    const events: string[] = [];
    const execute = vi.fn(() => {
      events.push('execute');
      return true;
    });
    const reset = vi.fn(() => {
      events.push('reset');
    });
    const ctrl = createTurnstileController({ execute, reset, timeoutMs: 10_000, resetDelaySuccessMs: 500 });

    // Passive pre-solved token buffered before first request
    ctrl.handleSuccess('tok_buffered');
    const p1 = ctrl.requestToken();
    await expect(p1).resolves.toBe('tok_buffered');
    expect(events).toEqual([]);

    // Immediate second request before 500ms reset fires
    vi.advanceTimersByTime(50);
    const p2 = ctrl.requestToken();
    expect(events).toEqual(['reset', 'execute']);

    vi.advanceTimersByTime(600);
    expect(reset).toHaveBeenCalledTimes(1);
    ctrl.handleSuccess('tok_second');
    await expect(p2).resolves.toBe('tok_second');
    ctrl.dispose();
  });

  it('reads NEXT_PUBLIC_TURNSTILE_SITE_KEY cleanly without hardcoded fallback', () => {
    expect(getTurnstileSiteKey('  0x4TEST_SITE_KEY  ')).toBe('0x4TEST_SITE_KEY');
    expect(getTurnstileSiteKey('')).toBe('');
    expect(getTurnstileSiteKey(undefined)).toBe('');
  });
});
