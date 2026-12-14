import { afterEach, describe, expect, it, vi } from 'vitest';
import { localizeText, translate, type Translate } from '@/lib/i18n';
import { zh } from '@/lib/i18n/messages';
import { CHANGELOG_CONTENT, type ChangeType } from '@/lib/i18n/changelog';
import { formatFaultDisplayName } from '@/lib/chaosParams';
import {
  _resetLanguageStoreForTests,
  getLanguage,
  LANGUAGE_STORAGE_KEY,
  setLanguage,
  subscribeLanguage,
} from '@/components/LanguageProvider';

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

vi.mock('@/app/dashboard/dashboard.module.css', () => ({
  default: {},
}));

import { formatAuditItemToText } from '@/components/dashboard/RollingLogs';

const makeTranslator = (language: 'en' | 'zh-CN'): Translate =>
  (message, values) => translate(language, message, values);

describe('i18n message catalog and helpers', () => {
  it('keeps placeholder slots identical between English keys and Chinese translations', () => {
    const extractSlots = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

    for (const [key, value] of Object.entries(zh)) {
      expect(extractSlots(value), `Slot mismatch for "${key}"`).toEqual(extractSlots(key));
    }
  });

  it('localizes minted JWT badge, 444 modal fault name, drop count parentheses, and Turnstile errors', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    expect(tZh('MINTED (SERVER-SIGNED)')).toBe('已签发（服务端签名）');
    expect(localizeText(tZh, formatFaultDisplayName('444'))).toBe('444 无响应（丢包信号）');
    expect(localizeText(tEn, formatFaultDisplayName('444'))).toBe('444 No Response');

    expect(tEn('({count} dropped)', { count: 3 })).toBe('(3 dropped)');
    expect(tZh('({count} dropped)', { count: 3 })).toBe('（丢包 3 次）');

    const turnstileErrors = [
      'Security component unmounted',
      'Superseded by a newer security verification request',
      'Turnstile verification timeout',
      'Turnstile not mounted',
      'Turnstile challenge failed',
      'Turnstile verification expired',
    ];
    for (const err of turnstileErrors) {
      expect(localizeText(tZh, err)).not.toBe(err);
    }
  });
});

describe('RollingLogs formatAuditItemToText execution outcome fidelity', () => {
  const baseItem = {
    id: 'log-1',
    source: 'WEB_DASHBOARD',
    targetUrl: 'https://api.example.com/v1/orders',
    edgeColo: 'SJC',
    rayId: 'ray-SJC',
    executedAt: '2026-12-14T12:00:00.000Z',
  };

  it('formats all 6-tier execution outcomes accurately in English and Chinese', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    const dropLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'DROP_444',
      latencyMs: 0,
      faultPolicy: { fault: 'DROP_444', latency: 1200, jitter: 300, packetLoss: 30, mutilationStrategy: 'Unexpected EOF' },
    });
    expect(dropLine.prefixColor).toBe('#f87171');
    expect(dropLine.renderText(tEn)).toContain('Dropped (444)');
    expect(dropLine.renderText(tZh)).toContain('已丢包（444）');

    const mutationLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'MUTATION:Type Poisoning',
      latencyMs: 320,
      faultPolicy: { fault: 'MUTATION:Type Poisoning', latency: 500, jitter: 0, packetLoss: 0, mutilationStrategy: 'Type Poisoning' },
    });
    expect(mutationLine.prefixColor).toBe('#f87171');
    expect(mutationLine.renderText(tEn)).toContain('+320ms Latency [Type Poisoning]');
    expect(mutationLine.renderText(tZh)).toContain('延迟 +320 ms [类型污染]');

    const noFaultLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'NO_FAULT_TRIGGERED',
      latencyMs: 0,
      faultPolicy: { fault: 'NO_FAULT_TRIGGERED', latency: 0, jitter: 0, packetLoss: 20, mutilationStrategy: 'None' },
    });
    expect(noFaultLine.prefixColor).toBe('#10b981');
    expect(noFaultLine.renderText(tEn)).toContain('No Fault Triggered');
    expect(noFaultLine.renderText(tZh)).toContain('未触发故障');

    const upstreamErrLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'UPSTREAM_ERROR',
      latencyMs: 0,
      faultPolicy: { fault: 'UPSTREAM_ERROR', latency: 200, jitter: 0, packetLoss: 0, mutilationStrategy: 'None' },
    });
    expect(upstreamErrLine.prefixColor).toBe('#94a3b8');
    expect(upstreamErrLine.renderText(tEn)).toContain('Upstream Error (502)');
    expect(upstreamErrLine.renderText(tZh)).toContain('上游错误（502）');

    const passErrLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'PASSTHROUGH_UPSTREAM_ERROR',
      latencyMs: 0,
      faultPolicy: { fault: 'PASSTHROUGH_UPSTREAM_ERROR', latency: 0, jitter: 0, packetLoss: 0, mutilationStrategy: 'None' },
    });
    expect(passErrLine.prefixColor).toBe('#94a3b8');
    expect(passErrLine.renderText(tEn)).toContain('Passthrough (Upstream Error)');
    expect(passErrLine.renderText(tZh)).toContain('直通（上游错误）');
  });

  it('does not claim unexecuted drop or mutation on pure latency events', () => {
    const tEn = makeTranslator('en');
    const tZh = makeTranslator('zh-CN');

    const latencyLine = formatAuditItemToText({
      ...baseItem,
      injectedFault: 'latency',
      latencyMs: 410,
      faultPolicy: {
        fault: 'latency',
        latency: 1200,
        jitter: 300,
        packetLoss: 30,
        mutilationStrategy: 'Unexpected EOF',
      },
    });
    expect(latencyLine.prefixColor).toBe('#06b6d4');
    const enText = latencyLine.renderText(tEn);
    const zhText = latencyLine.renderText(tZh);
    expect(enText).toContain('+410ms Latency');
    expect(enText).not.toContain('Drop');
    expect(enText).not.toContain('Unexpected EOF');
    expect(zhText).toContain('延迟 +410 ms');
    expect(zhText).not.toContain('丢包');
    expect(zhText).not.toContain('意外 EOF');
  });
});

describe('Changelog bilingual parity', () => {
  it('keeps en and zh-CN releases, change counts, and change types strictly aligned', () => {
    const en = CHANGELOG_CONTENT.en;
    const zhCn = CHANGELOG_CONTENT['zh-CN'];

    expect(en.releases.length).toBeGreaterThanOrEqual(10);
    expect(zhCn.releases.length).toBe(en.releases.length);

    const changeTypes: ChangeType[] = ['Feature', 'Bugfix', 'Security', 'Tooling'];
    for (const type of changeTypes) {
      expect(en.typeLabels[type].trim().length).toBeGreaterThan(0);
      expect(zhCn.typeLabels[type].trim().length).toBeGreaterThan(0);
    }

    en.releases.forEach((enRelease, idx) => {
      const zhRelease = zhCn.releases[idx];
      const enSemver = enRelease.version.split(' ')[0];
      const zhSemver = zhRelease.version.split(' ')[0];
      expect(zhSemver).toBe(enSemver);
      expect(zhRelease.date.trim().length).toBeGreaterThan(0);
      expect(zhRelease.changes.length).toBe(enRelease.changes.length);

      enRelease.changes.forEach((enChange, cIdx) => {
        const zhChange = zhRelease.changes[cIdx];
        expect(zhChange.type).toBe(enChange.type);
        expect(zhChange.text.trim().length).toBeGreaterThan(0);
      });
    });
  });
});

describe('LanguageProvider cross-tab storage synchronization', () => {
  const originalWindow = globalThis.window;

  function installMockWindow(initialLang = 'en-US') {
    const store = new Map<string, string>();
    const listeners = new Map<string, Set<(event: StorageEvent) => void>>();

    const localStorageMock = {
      getItem: vi.fn((key: string) => (store.has(key) ? store.get(key)! : null)),
      setItem: vi.fn((key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        store.delete(key);
      }),
      clear: vi.fn(() => {
        store.clear();
      }),
    };

    const mockWindow = {
      localStorage: localStorageMock,
      navigator: {
        language: initialLang,
        languages: [initialLang],
      },
      addEventListener: vi.fn((type: string, cb: (event: StorageEvent) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: StorageEvent) => void) => {
        listeners.get(type)?.delete(cb);
      }),
      dispatchStorageEvent: (partial: {
        key: string | null;
        newValue: string | null;
        storageArea?: unknown;
      }) => {
        const event = {
          key: partial.key,
          newValue: partial.newValue,
          storageArea: 'storageArea' in partial ? partial.storageArea : localStorageMock,
        } as StorageEvent;
        listeners.get('storage')?.forEach((cb) => cb(event));
      },
    };

    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      configurable: true,
      writable: true,
    });

    return { mockWindow, localStorageMock, store, listeners };
  }

  afterEach(() => {
    _resetLanguageStoreForTests();
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('syncs language updates across tabs via storage events and cleans up listeners', () => {
    const { mockWindow, localStorageMock, store, listeners } = installMockWindow('en-US');
    const onStoreChange = vi.fn();

    expect(getLanguage()).toBe('en');

    const unsubscribe = subscribeLanguage(onStoreChange);
    expect(mockWindow.addEventListener).toHaveBeenCalledTimes(1);
    expect(listeners.get('storage')?.size).toBe(1);

    // Simulate another tab updating localStorage to zh-CN before storage event fires
    store.set(LANGUAGE_STORAGE_KEY, 'zh-CN');
    mockWindow.dispatchStorageEvent({ key: LANGUAGE_STORAGE_KEY, newValue: 'zh-CN' });
    expect(getLanguage()).toBe('zh-CN');
    expect(onStoreChange).toHaveBeenCalledTimes(1);
    // Syncing from another tab must not write back to localStorage
    expect(localStorageMock.setItem).not.toHaveBeenCalled();

    // Switch back to en from another tab
    store.set(LANGUAGE_STORAGE_KEY, 'en');
    mockWindow.dispatchStorageEvent({ key: LANGUAGE_STORAGE_KEY, newValue: 'en' });
    expect(getLanguage()).toBe('en');
    expect(onStoreChange).toHaveBeenCalledTimes(2);

    // Ignore unrelated keys and invalid values
    mockWindow.dispatchStorageEvent({ key: 'theme', newValue: 'light' });
    mockWindow.dispatchStorageEvent({ key: LANGUAGE_STORAGE_KEY, newValue: 'fr' });
    mockWindow.dispatchStorageEvent({
      key: LANGUAGE_STORAGE_KEY,
      newValue: 'zh-CN',
      storageArea: {},
    });
    expect(getLanguage()).toBe('en');
    expect(onStoreChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    expect(mockWindow.removeEventListener).toHaveBeenCalledTimes(1);
    expect(listeners.get('storage')?.size).toBe(0);
  });

  it('falls back to browser locale when storage is cleared and skips redundant writes', () => {
    const { mockWindow, localStorageMock, store } = installMockWindow('zh-CN');
    const onStoreChange = vi.fn();
    const unsubscribe = subscribeLanguage(onStoreChange);

    // Explicit local switch writes to localStorage once
    setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(localStorageMock.setItem).toHaveBeenCalledTimes(1);
    expect(localStorageMock.setItem).toHaveBeenCalledWith(LANGUAGE_STORAGE_KEY, 'en');

    // Repeating same language does not write to localStorage again
    setLanguage('en');
    expect(localStorageMock.setItem).toHaveBeenCalledTimes(1);

    // Another tab executes localStorage.clear() (key === null)
    store.clear();
    mockWindow.dispatchStorageEvent({ key: null, newValue: null });
    expect(getLanguage()).toBe('zh-CN');

    unsubscribe();
  });
});
