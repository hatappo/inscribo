import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import {writeChromeLocales} from '../scripts/chrome-locales.mjs';
import {githubRepository} from '../scripts/repository';
const { version, repository } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const homepage = githubRepository(repository?.url ?? repository);

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  imports: false,
  zip: { artifactTemplate: `inscribo-${version}-{{browser}}.zip` },
  manifest: {
    name: '__MSG_extensionName__',
    default_locale: 'en',
    ...(homepage ? {homepage_url: homepage} : {}),
    version,
    description: '__MSG_extensionDescription__',
    minimum_chrome_version: '116',
    permissions: ['storage', 'activeTab', 'scripting', 'contextMenus', 'favicon'],
    optional_permissions: ['bookmarks'],
    // Required for restoring page comments without per-site setup. Scripts run only on saved-comment sites.
    host_permissions: ['http://*/*', 'https://*/*'],
    icons,
    action: { default_title: '__MSG_openExtension__', default_icon: icons },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'" },
  },
  hooks: {
    async 'build:publicAssets'(wxt, files) {
      files.push(...await writeChromeLocales(path.join(wxt.config.wxtDir, 'chrome-locales')));
      files.push({absoluteSrc: fileURLToPath(new URL('../LICENSE', import.meta.url)), relativeDest: 'LICENSE'});
      const directory = path.join(wxt.config.wxtDir, 'icons');
      // Run the Node-only artwork generator outside Vite's config bundle.
      execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-extension-icons.mjs', import.meta.url)), directory]);
      for (const mode of ['hidden', 'markers', 'expanded']) for (const size of [16, 32, 48, 128]) {
        const name = mode + '-' + size + '.png';
        files.push({absoluteSrc: path.join(directory, name), relativeDest: 'icons/' + name});
      }
      for (const [size, relativeDest] of Object.entries(icons)) {
        files.push({ absoluteSrc: path.join(directory, size + '.png'), relativeDest });
      }
    },
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});
