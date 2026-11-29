import { useSyncExternalStore } from 'react';
import en from './locales/en.json';

export type MessageKey = keyof typeof en;
export type Language = 'en' | 'zh_CN' | 'zh_TW';
type Catalogue = Partial<Record<MessageKey, string>>;

export const LOADERS: Partial<Record<Language, () => Promise<{ default: Catalogue }>>> = {
  zh_CN: () => import('./locales/zh_CN.json'),
  zh_TW: () => import('./locales/zh_TW.json'),
};

let language: Language = 'en';
let catalogue: Catalogue = en;
const listeners = new Set<() => void>();

export function browserLanguage(tag: string = globalThis.navigator?.language ?? 'en'): Language {
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) return /tw|hk|mo|hant/.test(lower) ? 'zh_TW' : 'zh_CN';
  return 'en';
}

export function resolveLanguage(setting: string): Language {
  return setting === 'en' || setting === 'zh_CN' || setting === 'zh_TW' ? setting : browserLanguage();
}

export async function setLanguage(setting: string): Promise<void> {
  const next = resolveLanguage(setting);
  const loader = LOADERS[next];
  const loaded: Catalogue = loader ? (await loader()).default : en;
  language = loader ? next : 'en';
  catalogue = loaded;
  if (typeof document !== 'undefined') document.documentElement.lang = language.replace('_', '-');
  listeners.forEach(l => l());
}

export function currentLanguage(): Language {
  return language;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = catalogue[key] ?? en[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLanguage(): Language {
  const current = () => language;
  return useSyncExternalStore(subscribe, current, current);
}
