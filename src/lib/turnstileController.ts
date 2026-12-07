export interface TurnstileControllerOptions {
  execute: () => boolean;
  reset: () => void;
  timeoutMs?: number;
  resetDelaySuccessMs?: number;
  resetDelayErrorMs?: number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

interface PendingTurnstileRequest {
  resolve: (token: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Single-settle state machine for invisible Cloudflare Turnstile challenges (`PD-007c`).
 * Guarantees every requested Promise settles exactly once across success, error, expire,
 * timeout, replacement, and component unmount paths—eliminating permanently pending Promises.
 */
export function createTurnstileController(options: TurnstileControllerOptions) {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const resetDelaySuccessMs = options.resetDelaySuccessMs ?? 500;
  const resetDelayErrorMs = options.resetDelayErrorMs ?? 2_000;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));

  let bufferedToken: string | null = null;
  let pending: PendingTurnstileRequest | null = null;
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const scheduleReset = (delayMs: number) => {
    if (disposed) return;
    if (resetTimer !== null) {
      clearTimer(resetTimer);
    }
    resetTimer = setTimer(() => {
      resetTimer = null;
      if (!disposed) {
        options.reset();
      }
    }, delayMs);
  };

  const rejectPending = (message: string) => {
    const current = pending;
    if (!current) return;
    pending = null;
    clearTimer(current.timer);
    current.reject(new Error(message));
  };

  const resolvePending = (token: string) => {
    const current = pending;
    if (!current) return false;
    pending = null;
    clearTimer(current.timer);
    current.resolve(token);
    return true;
  };

  return {
    requestToken(): Promise<string> {
      if (disposed) {
        return Promise.reject(new Error('Security component unmounted'));
      }

      if (bufferedToken) {
        const token = bufferedToken;
        bufferedToken = null;
        scheduleReset(resetDelaySuccessMs);
        return Promise.resolve(token);
      }

      if (pending) {
        rejectPending('Superseded by a newer security verification request');
      }

      return new Promise<string>((resolve, reject) => {
        const timer = setTimer(() => {
          rejectPending('Turnstile verification timeout');
        }, timeoutMs);

        pending = { resolve, reject, timer };

        const executed = options.execute();
        if (!executed) {
          rejectPending('Turnstile not mounted');
        }
      });
    },

    handleSuccess(token: string): void {
      if (disposed) return;
      if (resolvePending(token)) {
        scheduleReset(resetDelaySuccessMs);
      } else {
        bufferedToken = token;
      }
    },

    handleError(reason = 'Turnstile challenge failed'): void {
      bufferedToken = null;
      rejectPending(reason);
      scheduleReset(resetDelayErrorMs);
    },

    handleExpire(): void {
      bufferedToken = null;
      rejectPending('Turnstile verification expired');
      scheduleReset(resetDelaySuccessMs);
    },

    dispose(): void {
      disposed = true;
      bufferedToken = null;
      if (resetTimer !== null) {
        clearTimer(resetTimer);
        resetTimer = null;
      }
      rejectPending('Security component unmounted');
    },

    hasPending(): boolean {
      return pending !== null;
    }
  };
}
