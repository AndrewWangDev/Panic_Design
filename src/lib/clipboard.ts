export type CopyFeedbackState = { key: string; status: 'copied' | 'failed' } | null;

export interface CopyFeedbackControllerOptions {
  copiedResetMs?: number | null;
  failedResetMs?: number | null;
}

export async function writeTextToClipboard(
  text: string,
  clipboard?: Pick<Clipboard, 'writeText'> | null
): Promise<boolean> {
  const target = clipboard !== undefined
    ? clipboard
    : typeof navigator !== 'undefined'
      ? navigator.clipboard
      : null;

  if (!target || typeof target.writeText !== 'function') {
    return false;
  }

  try {
    await target.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function createCopyFeedbackController(
  onChange: (state: CopyFeedbackState) => void,
  writeText: (text: string) => Promise<boolean> = writeTextToClipboard,
  options: CopyFeedbackControllerOptions = {}
) {
  const copiedResetMs = options.copiedResetMs === undefined ? 2000 : options.copiedResetMs;
  const failedResetMs = options.failedResetMs === undefined ? 3500 : options.failedResetMs;

  let requestSeq = 0;
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  return {
    async copy(text: string, key: string): Promise<boolean> {
      const currentSeq = ++requestSeq;
      clearTimer();
      onChange(null);

      const succeeded = await writeText(text);
      if (requestSeq !== currentSeq) return false;

      onChange({ key, status: succeeded ? 'copied' : 'failed' });
      const resetDelay = succeeded ? copiedResetMs : failedResetMs;
      if (resetDelay !== null) {
        resetTimer = setTimeout(() => {
          if (requestSeq === currentSeq) {
            onChange(null);
            resetTimer = null;
          }
        }, resetDelay);
      }
      return succeeded;
    },
    cancel() {
      requestSeq += 1;
      clearTimer();
      onChange(null);
    },
  };
}
