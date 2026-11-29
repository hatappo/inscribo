import {languageOptions, translations} from './locales/index.js';
export {languageOptions, translations} from './locales/index.js';
/** @typedef {import('./locales/index.js').Language} Language */
/** @typedef {import('./locales/index.js').LanguagePreference} LanguagePreference */

/** @param {unknown} value @returns {Language | undefined} */
function supported(value) {
  return languageOptions.find(option => option.value === value)?.value;
}
/** @param {unknown} language @returns {Language} */
const normalize = language => supported(language) ?? 'en';
/** @param {string} key @param {string} [language] @param {Record<string, string | number>} [values] */
function t(key, language = 'en', values = {}) {
  const catalog = translations[normalize(language)];
  const text = catalog && Object.hasOwn(catalog, key) ? catalog[key] ?? key : key;
  return text.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));
}
/** @param {unknown} value @returns {LanguagePreference} */
const preference = value => supported(value) ?? 'auto';
/** Respect explicit choices, then the browser's ordered language preferences.
 * Chinese variants currently use the Simplified Chinese catalog.
 * @param {unknown} value @param {readonly string[]} [languages] @returns {Language} */
function resolve(value, languages = []) {
  const selected = preference(value);
  if (selected !== 'auto') return selected;
  for (const language of languages) {
    const match = supported(language.toLowerCase().split('-')[0]);
    if (match) return match;
  }
  return 'en';
}
export const i18n = {normalize, preference, resolve, t};
