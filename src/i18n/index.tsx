import React, { createContext, useContext, useState } from 'react';
import { fr, type Translations } from './fr';
import { en } from './en';

export type Locale = 'fr' | 'en';

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'fr',
  setLocale: () => {},
  t: fr,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>('fr');
  const t = (locale === 'fr' ? fr : en) as Translations;
  return React.createElement(I18nContext.Provider, { value: { locale, setLocale, t } }, children);
}

export function useI18n() {
  return useContext(I18nContext);
}
