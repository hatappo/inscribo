import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {test} from 'node:test';
const files=['README.md','README_es.md','README_ja.md','README_la.md','README_zh.md'];
test('Every translated README links all languages and covers installation, data and permission limits',()=>{
  for(const file of files) {
    const text=readFileSync(file,'utf8');
    const links=[...text.split('\n').slice(0,4).join('\n').matchAll(/\]\((README[^)]+)\)/g)].map(match=>match[1]);
    assert.deepEqual(links,files,file);
    for(const link of links) assert.ok(existsSync(link),link);
    for(const token of ['npm ci','npm run build','npm run check','npm run test:browser','npm run zip','extension/.output/chrome-mv3','Text Fragment','inscribo-bookmarks.html','UTF-16','4096','128','bookmarks','sidePanel','postMessage','LICENSE']) assert.ok(text.includes(token),`${file}: ${token}`);
    assert.equal((text.match(/^## /gm)??[]).length,7,file);
    assert.ok(existsSync('LICENSE'));
    assert.ok(!text.includes('](NOTICE)'),`${file}: removed NOTICE must not be linked`);
  }
  // Stable field names in code examples are not UI terminology.
  assert.doesNotMatch(readFileSync('README.md','utf8').replace(/`[^`]*`/g,''),/\bcomments?\b/i);
  assert.ok(!readFileSync('README_ja.md','utf8').includes('コメント'));
});
