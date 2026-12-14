import { zh } from './messages';

export type Language = 'en' | 'zh-CN';
export type MessageKey = keyof typeof zh;
type MessageValues = Readonly<Record<string, string | number>>;
export type Translate = (message: MessageKey, values?: MessageValues) => string;

export function translate(language: Language, message: MessageKey, values?: MessageValues): string {
  const text = language === 'zh-CN' ? zh[message] : message;
  return values ? text.replace(/\{(\w+)\}/g, (slot, name: string) => values[name]?.toString() ?? slot) : text;
}

// API values and messages without a matching UI translation retain their original text.
export function localizeText(t: Translate, text: string): string {
  return Object.hasOwn(zh, text) ? t(text as MessageKey) : text;
}
