import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { currentAppPath } from '../lib/navigation';
import { applyPageMetadata, isPublicPath } from '../lib/seo';
import type { ConnectionMode, Stage, Stance } from '../types';
import {
  connectionMessageKeys,
  resolveLocale,
  stageMessageKeys,
  stanceMessageKeys,
  translate,
} from './messages';
import type { Locale, MessageKey, MessageParams } from './messages';

const LOCALE_STORAGE_KEY = 'live-debate-locale';

export type Translator = (key: MessageKey, params?: MessageParams) => string;

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translator;
  stageLabel: (stage: Stage) => string;
  stanceLabel: (stance: Stance) => string;
  connectionLabel: (mode: ConnectionMode) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

function initialLocale(): Locale {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    stored = null;
  }
  return resolveLocale(stored, navigator.languages?.length ? navigator.languages : [navigator.language]);
}

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const t = useCallback<Translator>((key, params) => translate(locale, key, params), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    const path = currentAppPath();
    if (isPublicPath(path)) applyPageMetadata(path, locale);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // The language still works for this tab when storage is unavailable.
    }
  }, [locale, t]);

  useEffect(() => {
    const syncLocale = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      if (event.newValue === 'zh-CN' || event.newValue === 'en') setLocale(event.newValue);
    };
    window.addEventListener('storage', syncLocale);
    return () => window.removeEventListener('storage', syncLocale);
  }, []);

  const value = useMemo<I18nValue>(() => ({
    locale,
    setLocale,
    t,
    stageLabel: (stage) => t(stageMessageKeys[stage]),
    stanceLabel: (stance) => t(stanceMessageKeys[stance]),
    connectionLabel: (mode) => t(connectionMessageKeys[mode]),
  }), [locale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

export { LOCALE_STORAGE_KEY };
