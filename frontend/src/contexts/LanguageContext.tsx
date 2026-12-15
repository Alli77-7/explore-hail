// اللغة الحالية (عربي/إنجليزي) متاحة لكل الصفحات عن طريق Context
import { createContext, useEffect, useState, type ReactNode } from 'react';
import type { Language } from '../types';
import { translations, type TranslationKey } from '../utils/translations';
import { readStorage, writeStorage } from '../utils/helpers';

// المفتاح القديم (exploreHailLang) كان يحفظ الإنجليزي لكل زائر حتى لو ما اختاره، فما نعتمد عليه
const STORAGE_KEY = 'exploreHailLangChoice';

export interface LanguageContextValue {
  lang: Language;
  isArabic: boolean;
  setLang: (lang: Language) => void;
  // يرجّع نص الواجهة باللغة الحالية من ملف الترجمات
  t: (key: TranslationKey) => string;
  // يختار بين نصين (للبيانات اللي فيها name و nameAr)
  pick: (en: string, ar: string) => string;
}

export const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  // العربي هو الافتراضي، والإنجليزي لمن اختاره بنفسه
  const [lang, setCurrentLang] = useState<Language>(() => (readStorage(STORAGE_KEY) === 'en' ? 'en' : 'ar'));
  const isArabic = lang === 'ar';

  // نحفظ اللغة فقط لما الزائر يختارها من الزر
  const setLang = (next: Language) => {
    setCurrentLang(next);
    writeStorage(STORAGE_KEY, next);
  };

  // كل ما تتغير اللغة: نحدّث لغة الصفحة واتجاهها
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isArabic ? 'rtl' : 'ltr';
  }, [lang, isArabic]);

  const value: LanguageContextValue = {
    lang,
    isArabic,
    setLang,
    t: key => translations[lang][key],
    // Falls back to the other language when one is missing, so a name never shows blank.
    pick: (en, ar) => (isArabic ? ar || en : en || ar),
  };

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
