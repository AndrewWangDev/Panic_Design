/**
 * Prompt boundary hygiene and application-level inference timeout utilities.
 *
 * Note on security boundaries: escaping delimiter tags reduces prompt structure breakage,
 * but is NOT a standalone security boundary. All authoritative authorization, parameter
 * clamping, SSRF checks, and schema validations remain strictly enforced server-side.
 */

export const DEFAULT_AI_CONTEXT_MAX_CHARS = 8192;
export const DEFAULT_AI_INFERENCE_TIMEOUT_MS = 25_000;

const PROMPT_DELIMITER_TAG_RE = /<(\/?\s*(?:untrusted_client_context|experiment_instruction|form_directive)\b[^>]*)>/gi;

/**
 * Escapes XML-like prompt wrapper tags embedded inside untrusted context or user text
 * so untrusted strings cannot prematurely close or inject wrapper blocks.
 */
export function sanitizePromptContextText(raw: string): string {
  return raw.replace(PROMPT_DELIMITER_TAG_RE, '&lt;$1&gt;');
}

/**
 * Pretty-prints an untrusted JSON context value (defaulting `null`/`undefined` to `{}`),
 * sanitizes delimiter tags, and validates the final serialized string length against
 * `maxChars` so prompt size enforcement matches what is actually sent to the model.
 */
export function serializeBoundedJsonContext(
  value: unknown,
  maxChars: number = DEFAULT_AI_CONTEXT_MAX_CHARS
): { ok: true; text: string } | { ok: false } {
  const safeValue = value === undefined || value === null ? {} : value;
  let formatted: string | undefined;
  try {
    formatted = JSON.stringify(safeValue, null, 2);
  } catch {
    return { ok: false };
  }
  if (typeof formatted !== 'string') {
    formatted = '{}';
  }
  const sanitized = sanitizePromptContextText(formatted);
  if (sanitized.length > maxChars) {
    return { ok: false };
  }
  return { ok: true, text: sanitized };
}

export class AiInferenceTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`AI inference exceeded the ${Math.round(timeoutMs / 1000)}s response deadline.`);
    this.name = 'AiInferenceTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Bounds the HTTP wait time for a Workers AI call using an application-level deadline.
 *
 * Important platform limitation: `Promise.race` stops the HTTP handler from hanging
 * indefinitely, but does NOT cancel underlying Workers AI GPU inference that has already
 * been dispatched. Callers must not claim cost cancellation based on this timeout alone.
 */
export async function runWithInferenceTimeout<T>(
  inferencePromise: Promise<T>,
  timeoutMs: number = DEFAULT_AI_INFERENCE_TIMEOUT_MS
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new AiInferenceTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  try {
    return await Promise.race([inferencePromise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}
