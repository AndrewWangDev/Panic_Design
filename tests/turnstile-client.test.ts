import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTurnstileController } from '../src/lib/turnstileController';
import { getTurnstileSiteKey } from '../src/lib/turnstileConfig';

describe('Turnstile Client Controller & Site Key Config (PD-007c, PD-009b)', () => {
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

  it('immediately rejects pending Promise on handleError instead of hanging forever (PD-007c)', async () => {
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

  it('reads NEXT_PUBLIC_TURNSTILE_SITE_KEY cleanly without hardcoded fallback (PD-009b)', () => {
    expect(getTurnstileSiteKey('  0x4TEST_SITE_KEY  ')).toBe('0x4TEST_SITE_KEY');
    expect(getTurnstileSiteKey('')).toBe('');
    expect(getTurnstileSiteKey(undefined)).toBe('');
  });
});
