import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root,'store/.output');
const manifest = JSON.parse(await readFile(path.join(root,'extension/.output/chrome-mv3/manifest.json'),'utf8'));
const metadata = JSON.parse(await readFile(path.join(output,'metadata.json'),'utf8'));
const expected = {
  'icon-128.png':[128,128],
  'screenshots/01-annotate.png':[1280,800],
  'screenshots/02-search.png':[1280,800],
  'screenshots/03-bookmarks.png':[1280,800],
  'screenshots/04-folders.png':[1280,800],
  'promotional/small-440x280.png':[440,280],
  'promotional/marquee-1400x560.png':[1400,560],
};
assert.equal(metadata.version,manifest.version,'Rebuild assets for the current extension version.');
assert.equal(metadata.images.length,Object.keys(expected).length);
for (const [file,dimensions] of Object.entries(expected)) {
  const buffer = await readFile(path.join(output,file));
  assert.equal(buffer.subarray(0,8).toString('hex'),'89504e470d0a1a0a',file+' must be PNG');
  assert.deepEqual([buffer.readUInt32BE(16),buffer.readUInt32BE(20)],dimensions,file);
  assert.equal(buffer[24],8,file+' must use 8-bit color channels');
  assert.equal(buffer[25],file==='icon-128.png' ? 6 : 2,file+' must use RGBA for the icon, RGB for listing artwork');
  if (file !== 'icon-128.png') {
    for (let offset = 8; offset < buffer.length; offset += 12 + buffer.readUInt32BE(offset)) {
      assert.notEqual(buffer.toString('ascii',offset+4,offset+8),'tRNS',file+' must be fully opaque');
    }
  }
  const record = metadata.images.find(image=>image.file===file);
  assert.ok(record,'Missing metadata for '+file);
  assert.equal(record.sha256,createHash('sha256').update(buffer).digest('hex'),file+' changed after generation');
}
assert.deepEqual(await readFile(path.join(output,'icon-128.png')),await readFile(path.join(root,'extension/.output/chrome-mv3',manifest.icons['128'])));
const description = await readFile(path.join(root,'store/listing/description.txt'),'utf8');
assert.ok(description.trim().length>100 && description.length<=16000);
// Validate the resolved metadata, not the __MSG_ reference length.
for (const locale of await readdir(path.join(root,'extension/.output/chrome-mv3/_locales'))) {
  const messages = JSON.parse(await readFile(path.join(root,'extension/.output/chrome-mv3/_locales',locale,'messages.json'),'utf8'));
  assert.ok(messages.extensionDescription.message.length<=132,locale+' description exceeds the store limit');
}
const disclosures = await readFile(path.join(root,'store/listing/privacy-practices.md'),'utf8');
for (const permission of [...manifest.permissions,...manifest.optional_permissions,...manifest.host_permissions]) {
  assert.ok(disclosures.includes(permission),'Undocumented permission: '+permission);
}
console.log('Verified store image dimensions, color formats, hashes, manifest icon, copy limits, version and permission coverage.');
