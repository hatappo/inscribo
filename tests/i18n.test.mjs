import assert from 'node:assert/strict';
import {test} from 'node:test';
import {i18n} from '../extension/i18n.js';
test('Language follows browser preferences with an English fallback and explicit override',()=>{
  assert.equal(i18n.resolve('auto',['ja-JP','en-US']),'ja');
  assert.equal(i18n.resolve('auto',['fr-FR','en-GB','ja']),'en');
  assert.equal(i18n.resolve('auto',['fr-FR']),'en');
  assert.equal(i18n.resolve('en',['ja-JP']),'en');
  assert.equal(i18n.preference('unknown'),'auto');
});
test('Standalone settings, storage guidance and permission errors are localized',()=>{
  for(const key of ['Inscribo settings','Bookmark access was not granted.','An inscribo bookmark folder is prepared automatically when you save.','Comment display','Language']) {
    assert.notEqual(i18n.t(key,'ja'),key);assert.equal(i18n.t(key,'en'),key);
  }
});
