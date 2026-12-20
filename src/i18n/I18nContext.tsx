import React, { createContext, useCallback, useContext, useMemo } from 'react';
import type { Locale, LocalizedText } from '../types/classics';

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  pick: (text: LocalizedText) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-TW',
  setLocale: () => {},
  pick: (t) => t['zh-TW'],
});

export const I18nProvider: React.FC<{
  locale: Locale;
  onChangeLocale: (loc: Locale) => void;
  children: React.ReactNode;
}> = ({ locale, onChangeLocale, children }) => {
  const pick = useCallback(
    (text: LocalizedText) => text[locale] ?? text['zh-TW'] ?? text.en,
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale: onChangeLocale, pick }),
    [locale, onChangeLocale, pick],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
