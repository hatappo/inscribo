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
  for(const key of ['Inscribo settings','Bookmark access was not granted.','Initialize Inscribo to allow bookmark access and prepare your note folder. This is only needed once.','Note list scope','Language']) {
    assert.notEqual(i18n.t(key,'ja'),key);assert.equal(i18n.t(key,'en'),key);
  }
});

test('New languages resolve browser variants in order and retain explicit preferences',()=>{
  for(const [variant,expected] of [['es-MX','es'],['es-ES','es'],['zh-CN','zh'],['zh-Hant-TW','zh'],['ZH-hans-SG','zh'],['la','la']]) {
    assert.equal(i18n.resolve('auto',[variant,'en-US']),expected);
    assert.equal(i18n.preference(expected),expected);
    assert.equal(i18n.resolve(expected,['ja-JP']),expected);
    assert.equal(i18n.normalize(expected),expected);
  }
  assert.equal(i18n.resolve('auto',['fr-FR','la','ja']),'la');
  assert.equal(i18n.resolve('auto',['en-US','es-MX']),'en');
  for(const value of [null,{},'constructor','__proto__','es-MX']) assert.equal(i18n.preference(value),'auto');
  assert.equal(i18n.t('An unknown message','es'),'An unknown message');
  assert.equal(i18n.t('constructor','zh'),'constructor');
  assert.equal(i18n.t('Missing {count}','la',{count:2}),'Missing 2');
});

test('Every locale covers the full message catalog and preserves placeholders',async()=>{
  const {translations,languageOptions}=await import('../extension/i18n.js');
  const keys=Object.keys(translations.ja).sort();
  assert.equal(languageOptions.length,5);
  for(const option of languageOptions) {
    const catalog=translations[option.value];assert.deepEqual(Object.keys(catalog).sort(),keys,option.value);
    for(const key of keys) {
      assert.ok(catalog[key].trim(),`${option.value}: ${key}`);
      assert.deepEqual(catalog[key].match(/\{\w+\}/g)??[],key.match(/\{\w+\}/g)??[],key);
      assert.equal(i18n.t(key,option.value),catalog[key]);
    }
  }
});

test('UI terminology uses notes and languages have a neutral stable order',async()=>{
  const {translations,languageOptions}=await import('../extension/i18n.js');
  assert.deepEqual(languageOptions.map(option=>option.value),['en','es','ja','la','zh']);
  assert.equal(i18n.t('Save comment','en'),'Save note');
  assert.equal(i18n.t('Comment','ja'),'ノート');
  for(const text of Object.values(translations.en)) assert.doesNotMatch(text,/\bcomments?\b/i);
  for(const text of Object.values(translations.ja)) assert.ok(!text.includes('コメント'));
  for(const text of Object.values(translations.la)) assert.doesNotMatch(text,/commentari/i);
});
