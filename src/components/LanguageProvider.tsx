"use client";

import { Children, createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { translate, type Language, type MessageKey, type Translate } from '@/lib/i18n';

const storageKey = 'panic-design-language';
const subscribers = new Set<() => void>();
let browserLanguage: Language | undefined;

function getLanguage(): Language {
  if (browserLanguage) return browserLanguage;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === 'en' || saved === 'zh-CN') return saved;
  } catch {
    // The language control remains usable when browser storage is unavailable.
  }
  try {
    const preferred = window.navigator.languages?.[0] || window.navigator.language;
    return /^zh(?:-|$)/i.test(preferred) ? 'zh-CN' : 'en';
  } catch {
    return 'en';
  }
}

function getServerLanguage(): Language {
  return 'en';
}

function subscribe(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}

function setLanguage(language: Language) {
  browserLanguage = language;
  subscribers.forEach((callback) => callback());
}

const LanguageContext = createContext<{
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translate;
} | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const language = useSyncExternalStore(subscribe, getLanguage, getServerLanguage);

  useEffect(() => {
    // Wait for the browser snapshot before saving a preference after hydration.
    if (language !== getLanguage()) return;
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(storageKey, language);
    } catch {
      // The current page can still retain an in-memory preference.
    }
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
  return Children.toArray(t(message).split(/(\{\w+\})/).map((part, index) =>
    index % 2 === 0 ? part : slots[part.slice(1, -1)]
  ));
}
