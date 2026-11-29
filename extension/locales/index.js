import en from './en.js';
import ja from './ja.js';
import es from './es.js';
import zh from './zh.js';
import la from './la.js';

/** @typedef {'en' | 'ja' | 'es' | 'zh' | 'la'} Language */
/** @typedef {'auto' | Language} LanguagePreference */
// Chrome does not support Latin; it remains available through the in-app picker.
/** @type {readonly {value: Language, label: string, chromeLocale: string | null}[]} */
export const languageOptions = [
  {value: 'en', label: 'English', chromeLocale: 'en'},
  {value: 'es', label: 'Español', chromeLocale: 'es'},
  {value: 'ja', label: '日本語', chromeLocale: 'ja'},
  {value: 'la', label: 'Latina', chromeLocale: null},
  {value: 'zh', label: '简体中文', chromeLocale: 'zh_CN'},
];
// Message keys retain their identity across UI terminology changes and background errors.
/** @type {Record<string, Record<string, string>>} */
export const translations = {en, es, ja, la, zh};
