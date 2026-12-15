import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate } from '@/lib/i18n';

vi.mock('@/components/AgentSkillModal.module.css', () => ({
  default: {},
}));

import {
  createCopyFeedbackController,
  type CopyFeedbackState,
  writeTextToClipboard,
} from '@/components/AgentSkillModal';

describe('AgentSkillModal clipboard helper', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for clipboard.writeText to resolve before reporting success', async () => {
    let resolveWrite: (() => void) | null = null;
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        })
    );

    let settled = false;
    const pending = writeTextToClipboard('https://panic.andrewwangdev.com/api/mcp', { writeText }).then((result) => {
      settled = true;
      return result;
    });

    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('https://panic.andrewwangdev.com/api/mcp');
    expect(settled).toBe(false);

    resolveWrite!();
    await expect(pending).resolves.toBe(true);
  });

  it('returns false when clipboard permission is denied', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));

    await expect(writeTextToClipboard('export PANIC_DESIGN_API_KEY="pd_live_..."', { writeText })).resolves.toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('returns false when Clipboard API is unavailable', async () => {
    await expect(writeTextToClipboard('https://panic.andrewwangdev.com/SKILL.md', null)).resolves.toBe(false);
    await expect(
      writeTextToClipboard('https://panic.andrewwangdev.com/SKILL.md', {} as Pick<Clipboard, 'writeText'>)
    ).resolves.toBe(false);
  });

  it('clears prior copied feedback immediately when clicking the same button again before the new write settles', async () => {
    vi.useFakeTimers();
    let currentState: CopyFeedbackState = null;
    const history: CopyFeedbackState[] = [];
    let resolveSecondWrite: ((value: boolean) => void) | null = null;

    const writeText = vi
      .fn<(text: string) => Promise<boolean>>()
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveSecondWrite = resolve;
          })
      );

    const controller = createCopyFeedbackController((next) => {
      currentState = next;
      history.push(next);
    }, writeText);

    await controller.copy('https://panic.andrewwangdev.com/api/mcp', 'mcp-url');
    expect(currentState).toEqual({ key: 'mcp-url', status: 'copied' });

    const secondAttempt = controller.copy('https://panic.andrewwangdev.com/api/mcp', 'mcp-url');
    expect(currentState).toBeNull();

    resolveSecondWrite!(false);
    await secondAttempt;
    expect(currentState).toEqual({ key: 'mcp-url', status: 'failed' });
    expect(history).toEqual([
      null,
      { key: 'mcp-url', status: 'copied' },
      null,
      { key: 'mcp-url', status: 'failed' },
    ]);

    vi.advanceTimersByTime(3500);
    expect(currentState).toBeNull();
  });

  it('ignores stale copy completions after a newer request or modal close', async () => {
    vi.useFakeTimers();
    let currentState: CopyFeedbackState = null;
    let resolveFirst: ((value: boolean) => void) | null = null;
    let resolveSecond: ((value: boolean) => void) | null = null;

    const writeText = vi
      .fn<(text: string) => Promise<boolean>>()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveSecond = resolve;
          })
      );

    const controller = createCopyFeedbackController((next) => {
      currentState = next;
    }, writeText);

    const first = controller.copy('first', 'mcp-url');
    const second = controller.copy('second', 'mcp-json');
    expect(currentState).toBeNull();

    resolveSecond!(true);
    await second;
    expect(currentState).toEqual({ key: 'mcp-json', status: 'copied' });

    resolveFirst!(false);
    await first;
    expect(currentState).toEqual({ key: 'mcp-json', status: 'copied' });

    controller.cancel();
    expect(currentState).toBeNull();
  });

  it('localizes the manual copy failure notice in English and Simplified Chinese', () => {
    expect(translate('en', 'Copy failed — copy manually')).toBe('Copy failed — copy manually');
    expect(translate('zh-CN', 'Copy failed — copy manually')).toBe('复制失败，请手动复制');
  });
});
