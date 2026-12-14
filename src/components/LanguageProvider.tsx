"use client";

import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { translate, type Language, type MessageKey, type Translate } from '@/lib/i18n';

export const LANGUAGE_STORAGE_KEY = 'panic-design-language';

const subscribers = new Set<() => void>();
let browserLanguage: Language | undefined;
let storageListenerAttached = false;

export function parseStoredLanguage(raw: string | null | undefined): Language | null {
  return raw === 'en' || raw === 'zh-CN' ? raw : null;
}

function detectBrowserLanguage(): Language {
  try {
    const preferred = window.navigator.languages?.[0] || window.navigator.language;
    return /^zh(?:-|$)/i.test(preferred) ? 'zh-CN' : 'en';
  } catch {
    return 'en';
  }
}

function notifySubscribers() {
  subscribers.forEach((callback) => callback());
}

function handleStorageEvent(event: StorageEvent) {
  try {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
  } catch {
    // Ignore storageArea access errors in restricted browser contexts.
  }

  if (event.key !== null && event.key !== LANGUAGE_STORAGE_KEY) return;

  if (event.key === null || event.newValue === null) {
    browserLanguage = undefined;
    notifySubscribers();
    return;
  }

  const parsed = parseStoredLanguage(event.newValue);
  if (!parsed) return;

  browserLanguage = parsed;
  notifySubscribers();
}

function attachStorageListener() {
  if (storageListenerAttached || typeof window === 'undefined') return;
  window.addEventListener('storage', handleStorageEvent);
  storageListenerAttached = true;
}

function detachStorageListener() {
  if (!storageListenerAttached || typeof window === 'undefined') return;
  window.removeEventListener('storage', handleStorageEvent);
  storageListenerAttached = false;
}

export function getLanguage(): Language {
  if (browserLanguage) return browserLanguage;
  try {
    const saved = parseStoredLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // The language control remains usable when browser storage is unavailable.
  }
  return detectBrowserLanguage();
}

function getServerLanguage(): Language {
  return 'en';
}

export function subscribeLanguage(callback: () => void) {
  subscribers.add(callback);
  if (subscribers.size === 1) {
    attachStorageListener();
  }
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      detachStorageListener();
    }
  };
}

export function setLanguage(language: Language) {
  browserLanguage = language;
  try {
    if (window.localStorage.getItem(LANGUAGE_STORAGE_KEY) !== language) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    }
  } catch {
    // The current page can still retain an in-memory preference.
  }
  notifySubscribers();
}

export function _resetLanguageStoreForTests() {
  browserLanguage = undefined;
  subscribers.clear();
  detachStorageListener();
}

const LanguageContext = createContext<{
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translate;
} | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(subscribeLanguage, getLanguage, getServerLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback<Translate>((message, values) => translate(language, message, values), [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
}

export function LocalizedText({ message, slots }: { message: MessageKey; slots: Readonly<Record<string, ReactNode>> }) {
  const { t } = useLanguage();
  return (
    <>
      {t(message)
        .split(/(\{\w+\})/)
        .map((part, index) => (
          <Fragment key={index}>{index % 2 === 0 ? part : slots[part.slice(1, -1)]}</Fragment>
        ))}
    </>
  );
}
