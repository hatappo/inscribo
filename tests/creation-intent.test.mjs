import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createIntentStore} from '../extension/comments/creation-intent.ts';
test('Creation intents are bounded to one tab, document, anchor and expiration, and replace or revoke independently',async()=>{
  const data={};let now=1000;
  const store=createIntentStore({async get(key){return {[key]:data[key]};},async set(values){Object.assign(data,values);},async remove(key){delete data[key];}},()=>now);
  const url='https://example.test/page#:~:text=quote',page='https://example.test/page';
  const grant=await store.issue(1,'doc-one',url);
  assert.equal((await store.requireIntent(1,'doc-one',page,url,grant.token)).url,url);
  for(const args of [[2,'doc-one',page,url,grant.token],[1,'other-doc',page,url,grant.token],[1,'doc-one',page,url,'wrong'],[1,'doc-one',page,url+'x',grant.token],[1,'doc-one','https://else.test/',url,grant.token]]) await assert.rejects(()=>store.requireIntent(...args));
  const newer=await store.issue(1,'doc-one',url);await assert.rejects(()=>store.requireIntent(1,'doc-one',page,url,grant.token));
  now=newer.expiresAt;await assert.rejects(()=>store.requireIntent(1,'doc-one',page,url,newer.token),/expired/);
  const fresh=await store.issue(1,'doc-one',url);await store.clear(1);await assert.rejects(()=>store.requireIntent(1,'doc-one',page,url,fresh.token));
});
