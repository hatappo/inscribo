import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
const destination = process.argv[2];
if (!destination) throw new Error('Provide an output directory for extension icons.');
const svg = readFileSync(new URL('../extension/assets/icon.svg', import.meta.url), 'utf8');
mkdirSync(destination, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  // The store's 128px icon reserves a transparent 16px margin around the artwork.
  const artwork = size === 128 ? svg.replace('viewBox="0 0 64 64"', 'viewBox="-10.666667 -10.666667 85.333334 85.333334"') : svg;
  const png = new Resvg(artwork, { fitTo: { mode: 'width', value: size }, font: { loadSystemFonts: false } }).render().asPng();
  writeFileSync(path.join(destination, `${size}.png`), png);
}

// The toolbar reuses the same three visibility symbols as the panel.
for (const [mode, file] of Object.entries({hidden: 'comment-hidden', markers: 'comment-marker', expanded: 'message-text'})) {
  const artwork = readFileSync(new URL('../extension/assets/' + file + '.svg', import.meta.url), 'utf8');
  for (const size of [16, 32, 48, 128]) {
    writeFileSync(path.join(destination, mode + '-' + size + '.png'), new Resvg(artwork, {
      fitTo: {mode: 'width', value: size}, font: {loadSystemFonts: false},
    }).render().asPng());
  }
}
