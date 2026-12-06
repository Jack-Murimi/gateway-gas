'use client';

import { useCallback, useEffect, useState } from 'react';
import { Locale } from './i18n';

const LOCALE_STORAGE_KEY = 'gwg_locale';
const LOCALE_EVENT = 'gwg-locale-change';

function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  return saved === 'sw' ? 'sw' : 'en';
}

export function setAppLocale(next: Locale) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
  window.dispatchEvent(new CustomEvent<Locale>(LOCALE_EVENT, { detail: next }));
}

export function useLocale(): [Locale, (next: Locale) => void] {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    setLocaleState(readStoredLocale());

    const handleCustom = (event: Event) => {
      const custom = event as CustomEvent<Locale>;
      if (custom.detail === 'en' || custom.detail === 'sw') {
        setLocaleState(custom.detail);
      } else {
        setLocaleState(readStoredLocale());
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY) {
        setLocaleState(readStoredLocale());
      }
    };

    window.addEventListener(LOCALE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOCALE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    setAppLocale(next);
  }, []);

  return [locale, updateLocale];
}
