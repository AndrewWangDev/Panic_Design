import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CopyFeedbackState,
  createCopyFeedbackController,
} from '@/lib/clipboard';
import { DOCS_ASK_AI_CONTENT } from '@/lib/docsAskAi';

describe('Docs Ask AI content and copy controller', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('matches the exact Chinese and English UI labels and helper copy', () => {
    expect(DOCS_ASK_AI_CONTENT['zh-CN'].buttonLabel).toBe('复制内容，去问 AI');
    expect(DOCS_ASK_AI_CONTENT['zh-CN'].helperText).toBe(
      '粘贴到你常用的 AI，了解 Panic Design 能做什么、怎么用。'
    );
    expect(DOCS_ASK_AI_CONTENT['zh-CN'].copiedLabel).toBe('已复制');

    expect(DOCS_ASK_AI_CONTENT.en.buttonLabel).toBe('Copy text to ask AI');
    expect(DOCS_ASK_AI_CONTENT.en.helperText).toBe(
      'Paste it into your AI assistant to learn what Panic Design does and how to get started.'
    );
    expect(DOCS_ASK_AI_CONTENT.en.copiedLabel).toBe('Copied');
  });

  it('includes grounded endpoints, headers, fault modes, and limits in both prompts without internal audit IDs', () => {
    const requiredSnippets = [
      'https://panic.andrewwangdev.com',
      'https://gateway.andrewwangdev.com',
      'https://panic.andrewwangdev.com/api/mcp',
      'https://panic.andrewwangdev.com/SKILL.md',
      'POST /api/v1/chaos/tokens',
      'GET /api/audit/logs',
      'X-Chaos-Token',
      'X-Chaos-Executed-Fault',
      'DROP_444',
      'pd_live_',
      'panic_mint_chaos_token',
      'chaos_resilience_experiment',
    ];

    for (const locale of ['zh-CN', 'en'] as const) {
      const prompt = DOCS_ASK_AI_CONTENT[locale].prompt;
      for (const snippet of requiredSnippets) {
        expect(prompt).toContain(snippet);
      }
      expect(prompt).not.toMatch(/\bPD-\d{3}\b/);
      expect(prompt).not.toContain('.workers.dev');
    }

    expect(DOCS_ASK_AI_CONTENT['zh-CN'].prompt).toContain('边缘原生');
    expect(DOCS_ASK_AI_CONTENT.en.prompt).toContain('edge-native');
  });

  it('keeps manual-copy failure state open until cancelled or succeeded on retry when failedResetMs is null', async () => {
    vi.useFakeTimers();
    let currentState: CopyFeedbackState = null;

    const writeText = vi
      .fn<(text: string) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const controller = createCopyFeedbackController(
      (next) => {
        currentState = next;
      },
      writeText,
      { copiedResetMs: 2000, failedResetMs: null }
    );

    const firstOk = await controller.copy(DOCS_ASK_AI_CONTENT['zh-CN'].prompt, 'zh-CN');
    expect(firstOk).toBe(false);
    expect(currentState).toEqual({ key: 'zh-CN', status: 'failed' });

    // Failure fallback must remain visible while the user manually selects text
    vi.advanceTimersByTime(60_000);
    expect(currentState).toEqual({ key: 'zh-CN', status: 'failed' });

    const retryOk = await controller.copy(DOCS_ASK_AI_CONTENT['zh-CN'].prompt, 'zh-CN');
    expect(retryOk).toBe(true);
    expect(currentState).toEqual({ key: 'zh-CN', status: 'copied' });

    vi.advanceTimersByTime(2000);
    expect(currentState).toBeNull();
  });

  it('cancels in-flight copy feedback on language switch', async () => {
    let currentState: CopyFeedbackState = null;
    let resolveWrite: ((ok: boolean) => void) | null = null;

    const writeText = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        })
    );

    const controller = createCopyFeedbackController(
      (next) => {
        currentState = next;
      },
      writeText,
      { copiedResetMs: 2000, failedResetMs: null }
    );

    const pending = controller.copy(DOCS_ASK_AI_CONTENT.en.prompt, 'en');
    controller.cancel();
    resolveWrite!(true);
    await pending;

    expect(currentState).toBeNull();
  });
});
