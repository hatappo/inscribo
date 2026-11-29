import {mkdir, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {languageOptions, translations} from '../extension/locales/index.js';

// References only: translations live exclusively in extension/locales/*.js.
const chromeMessages = {
  extensionName: 'Inscribo',
  extensionDescription: 'Personal notes on any web page, saved in your Chrome bookmarks.',
  openExtension: 'Open Inscribo',
};

/** Build Chrome metadata catalogs without changing the in-app language preference. */
export function createChromeCatalogs() {
  /** @type {Record<string, Record<string, {message: string}>>} */
  const catalogs = {};
  for (const {value, chromeLocale} of languageOptions) {
    if (!chromeLocale) continue;
    catalogs[chromeLocale] = Object.fromEntries(Object.entries(chromeMessages).map(([id, key]) => {
      const message = translations[value]?.[key];
      if (!message?.trim()) throw new Error(`Missing Chrome translation: ${value}/${id}`);
      return [id, {message}];
    }));
  }
  return catalogs;
}

/** @param {string} directory */
export async function writeChromeLocales(directory) {
  const catalogs = createChromeCatalogs();
  // This directory is generated beneath .wxt, never the source catalogs.
  await rm(directory, {recursive: true, force: true});
  const files = [];
  for (const [locale, messages] of Object.entries(catalogs)) {
    const folder = path.join(directory, locale);
    await mkdir(folder, {recursive: true});
    const absoluteSrc = path.join(folder, 'messages.json');
    await writeFile(absoluteSrc, JSON.stringify(messages, null, 2) + '\n');
    files.push({absoluteSrc, relativeDest: `_locales/${locale}/messages.json`});
  }
  return files;
}
