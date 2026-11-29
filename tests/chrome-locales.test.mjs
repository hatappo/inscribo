import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, readFile, readdir, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createChromeCatalogs, writeChromeLocales} from '../scripts/chrome-locales.mjs';
import {translations} from '../extension/locales/index.js';

test('Chrome metadata uses the same translations with supported Chrome locale codes', () => {
  const catalogs = createChromeCatalogs();
  assert.deepEqual(Object.keys(catalogs), ['en', 'es', 'ja', 'zh_CN']);
  for (const [locale, source] of [['en','en'], ['es','es'], ['ja','ja'], ['zh_CN','zh']]) {
    const messages = catalogs[locale];
    assert.equal(messages.extensionName.message, translations[source].Inscribo);
    assert.equal(messages.extensionDescription.message, translations[source]['Personal notes on any web page, saved in your Chrome bookmarks.']);
    assert.equal(messages.openExtension.message, translations[source]['Open Inscribo']);
    assert.ok(messages.extensionDescription.message.length <= 132);
    for (const [key, {message}] of Object.entries(messages)) {
      assert.match(key, /^[a-zA-Z0-9_]+$/);
      assert.ok(message.trim());
      assert.ok(!message.includes('$'), 'Metadata must not accidentally introduce Chrome placeholders');
    }
  }
  assert.ok(translations.la['Open Inscribo'], 'Latin remains available in the app');
  assert.equal(catalogs.la, undefined, 'Chrome ignores unsupported locales');
});

test('Chrome catalogs are generated as public assets and stale generated files are removed', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'inscribo-locales-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  await mkdir(path.join(directory, 'obsolete'));
  await writeFile(path.join(directory, 'obsolete/messages.json'), '{}');
  const catalogs = createChromeCatalogs();
  const files = await writeChromeLocales(directory);
  assert.deepEqual((await readdir(directory)).sort(), Object.keys(catalogs).sort());
  assert.equal(files.length, 4);
  for (const file of files) {
    const locale = file.relativeDest.split('/')[1];
    assert.equal(file.relativeDest, `_locales/${locale}/messages.json`);
    assert.deepEqual(JSON.parse(await readFile(file.absoluteSrc, 'utf8')), catalogs[locale]);
  }
  assert.deepEqual(await writeChromeLocales(directory), files, 'Repeated builds are deterministic');
});
