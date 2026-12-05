import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup, storedBookmarks, selectMode, beginInline} from './fixtures.mjs';

test('Selected text can be saved, hovered, pinned, edited and deleted without page markup injection', { timeout: 60000 }, async t => {
  const { page, panel, capture } = await setup(t);
  const errors = []; page.on('pageerror', error => errors.push(error.message)); panel.on('pageerror', error => errors.push(error.message));
  const url = await capture();
  assert.match(url, /text=a%20thoughtful%20comment/);
  await panel.getByLabel('Note', { exact: true }).fill('A useful note.\n<img src=x onerror=alert(1)>');
  await panel.getByRole('button', { name: 'Save note', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
  const marker = page.getByRole('button', { name: 'Show note', exact: true });
  await marker.waitFor();
  const bubble = page.locator('[data-inscribo-comments] .bubble');
  assert.equal(await bubble.isVisible(), false);
  await marker.hover(); await bubble.waitFor();
  assert.match(await bubble.innerText(), /<img src=x onerror=alert\(1\)>/);
  assert.equal(await bubble.locator('img').count(), 0);
  await page.mouse.move(10, 10); await bubble.waitFor({ state: 'hidden' });
  await marker.click(); await bubble.waitFor(); await page.mouse.move(10, 10); assert.ok(await bubble.isVisible());
  await panel.setViewportSize({width:360,height:850});
  await panel.screenshot({ path: '/tmp/inscribo-comment-editor.png' });
  await bubble.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({ path: '/tmp/inscribo-comment-bubble.png' });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await bubble.getByRole('button', { name: 'Save note', exact: true }).click();
  await bubble.getByLabel('Note', { exact: true }).waitFor({state:'detached'});
  await selectMode(panel, 'expanded');
  const saved = await panel.evaluate(() => chrome.storage.local.get(null));
  assert.equal(Object.keys(saved).some(key=>key.startsWith('page-comment:')),false);
  const nodes = await storedBookmarks(panel);
  assert.equal(nodes.length,1); assert.equal(nodes[0].url,url);
  assert.equal(nodes[0].title,'A useful note.  <img src=x onerror=alert(1)>');
  assert.equal(saved.commentDisplayMode, 'expanded');
  await bubble.getByRole('button', { name: 'Delete', exact: true }).click();
  await bubble.getByText('Delete this note?',{exact:true}).waitFor();
  await bubble.getByRole('button', { name: 'Delete', exact: true }).click();
  await marker.waitFor({ state: 'detached' });
  assert.equal((await storedBookmarks(panel)).length,0);
  assert.deepEqual(errors, []);
});

test('Comments return automatically after reload; stale selections never attach to unrelated text', { timeout: 40000 }, async t => {
  const { page, panel, capture, inject } = await setup(t);
  const url = await capture();
  await panel.getByLabel('Note', { exact: true }).fill('Keep this note');
  await selectMode(panel, 'expanded');
  await panel.getByRole('button', { name: 'Save note', exact: true }).click();
  await page.getByRole('button', { name: 'Show note', exact: true }).waitFor();
  await page.reload();
  await page.locator('[data-inscribo-comments] .bubble').waitFor();
  await inject();
  // WXT invalidates the previous content-script context before restoring asynchronously.
  await page.locator('[data-inscribo-comments] .bubble').waitFor();
  assert.equal(await page.locator('[data-inscribo-comments] .marker').count(), 1, 'Repeated activation is idempotent');
  assert.equal(await page.locator('div[data-inscribo-comments]').count(), 1, 'Repeated activation leaves one overlay');
  await page.locator('#quote').evaluate(element => element.textContent = 'a different paragraph');
  await page.locator('[data-inscribo-comments] .marker').waitFor({ state: 'detached' });
  assert.ok((await storedBookmarks(panel)).some(node=>node.url===url));
  await panel.getByRole('status').filter({hasText:'The text could not be located'}).waitFor();
});

test('Japanese editor handles unsaved selections and rejects stale updates', { timeout: 40000 }, async t => {
  const { panel, capture } = await setup(t, 'ja-JP');
  const first = await capture();
  await panel.getByLabel('ノート', { exact: true }).fill('下書きを保持します');
  await capture('#second');
  await panel.getByRole('button', { name: '新しい選択箇所を開く' }).waitFor();
  assert.equal(await panel.getByLabel('ノート', { exact: true }).inputValue(), '下書きを保持します');
  await panel.getByRole('button', { name: 'ノートを保存', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: '保存しました' }).waitFor();
  const record = (await storedBookmarks(panel)).find(node=>node.url===first);
  await panel.evaluate(record => chrome.bookmarks.update(record.id,{title:'Another editor'}), record);
  await panel.getByLabel('ノート', { exact: true }).fill('Do not overwrite');
  await panel.getByRole('button', { name: 'ノートを保存', exact: true }).click();
  await panel.getByRole('alert').filter({ hasText: '別の画面で' }).waitFor();
  assert.equal((await storedBookmarks(panel)).find(node=>node.url===first).title,'Another editor');
  panel.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button',{name:'一覧に戻る',exact:true}).click();
  await panel.locator('.comment-row').first().click();
  await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='Another editor');
  assert.equal(await panel.getByLabel('ノート', {exact:true}).inputValue(), 'Another editor');
});

test('Website scripts cannot access extension storage or cause saves through postMessage', { timeout: 30000 }, async t => {
  const { page, panel, capture, worker, tabId } = await setup(t);
  await capture();
  const result = await worker.evaluate(async tabId => chrome.scripting.executeScript({ target: { tabId }, func: async () => { try { await chrome.storage.local.get(null); return 'accessible'; } catch { return 'denied'; } } }), tabId);
  assert.equal(result[0].result, 'denied');
  await page.evaluate(() => window.postMessage({ type: 'inscribo:comments', operation: 'save', record: { comment: 'malicious' } }, '*'));
  assert.equal((await storedBookmarks(panel)).length,0);
});

test('Multiline selections retain word boundaries and page-scoped reads exclude other pages', { timeout: 30000 }, async t => {
  const { page, panel, capture, worker, tabId } = await setup(t);
  const url = await capture('#multiline');
  assert.match(decodeURIComponent(url), /text=A short quotation across lines\./);
  await panel.getByLabel('Note', {exact:true}).fill('One note');
  await panel.getByRole('button', {name:'Save note',exact:true}).click();
  await page.getByRole('button', {name:'Show note',exact:true}).waitFor();
  await panel.evaluate(async()=>chrome.bookmarks.create({parentId:(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId,url:'https://example.test/#:~:text=secret',title:'Another page'}));
  const result = await worker.evaluate(async tabId => chrome.scripting.executeScript({target:{tabId},func:async()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'list'})}), tabId);
  assert.equal(result[0].result.records.length, 1);
  assert.equal(result[0].result.records[0].url, url);
  assert.equal(result[0].result.storage,undefined); assert.equal(result[0].result.legacyRecords,undefined);
});

test('Settings dismisses its tooltip and preserves the comment draft', { timeout: 30000 }, async t => {
  const { panel, capture } = await setup(t, 'ja-JP');
  await capture();await panel.getByLabel('ノート',{exact:true}).fill('下書きを保持');
  const trigger=panel.getByRole('button',{name:'Inscribo の設定',exact:true});
  await trigger.hover();await panel.getByRole('tooltip').waitFor();await trigger.click();
  await panel.locator('#settings').waitFor();await panel.getByRole('tooltip').waitFor({state:'hidden'});
  await panel.getByRole('button',{name:'設定を閉じる',exact:true}).click();
  assert.equal(await panel.getByLabel('ノート',{exact:true}).inputValue(),'下書きを保持');
});

test('One global body preference applies to existing and new notes without changing records or drafts', {timeout:40000}, async t => {
  const {panel, page, capture, inject, worker, tabId} = await setup(t);
  await capture();
  const toggle = panel.getByRole('radio', {name:'Show note markers',exact:true});
  await toggle.waitFor();
  assert.equal(await toggle.isChecked(),true,'Default is collapsed, even before saving any comments');
  await panel.getByLabel('Note',{exact:true}).fill('First note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await capture('#second'); await panel.getByLabel('Note',{exact:true}).fill('Second note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal(await panel.getByText('Always show the comment',{exact:true}).count(),0);
  const savedRecords = () => storedBookmarks(panel);
  const before = await savedRecords();
  await panel.getByLabel('Note',{exact:true}).fill('Unsaved second note');
  await selectMode(panel,'expanded');
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-inscribo-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===2);
  assert.deepEqual(await savedRecords(),before,'The global preference never rewrites notes or revisions');
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Unsaved second note');
  assert.equal(await page.getByRole('button',{name:'Close',exact:true}).count(),0,'Global ON has no per-comment hiding override');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await capture('#multiline'); await panel.getByLabel('Note',{exact:true}).fill('New note inherits the preference');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-inscribo-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===3);
  await page.reload(); await inject();
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-inscribo-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===3);
  await panel.reload();
  // Restored draft opens the comments screen after the side panel reloads.
  await toggle.waitFor();
  assert.equal(await panel.getByRole('radio',{name:'Show note text',exact:true}).isChecked(),true);
  await selectMode(panel,'markers');
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-inscribo-comments]').shadowRoot.querySelectorAll('.bubble')).every(el=>el.hidden));
  const denied = await worker.evaluate(async tabId => chrome.scripting.executeScript({target:{tabId},func:async()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'display-mode',mode:'expanded'})}),tabId);
  assert.equal(denied[0].result.ok,false,'Page scripts cannot change the global preference');
  await page.getByRole('button',{name:'Show note',exact:true}).first().hover();
  await page.locator('[data-inscribo-comments] .bubble').first().waitFor();
});

test('Three modes control restored comments, highlights and automatic registration on saved sites only', {timeout:40000}, async t=>{
  const {page,panel,capture,worker,context}=await setup(t);
  await capture('#multiline'); await panel.getByLabel('Note',{exact:true}).fill('Automatically restored');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const marker=page.getByRole('button',{name:'Show note',exact:true}); await marker.waitFor();
  assert.equal(await worker.evaluate(()=>chrome.permissions.contains({origins:['http://*/*','https://*/*']})),true);
  // The marker follows the first line, never the last line of a multi-line selection.
  const markerBox=await marker.boundingBox(), quoteBox=await page.locator('#multiline').boundingBox();
  assert.ok(Math.abs(markerBox.y-quoteBox.y)<8);
  assert.ok(markerBox.x<quoteBox.x);
  assert.equal(await marker.locator('svg').count(),1,'Speech bubble contains the Inscribo I artwork');
  await page.reload(); await marker.waitFor();
  let scripts=await worker.evaluate(()=>chrome.scripting.getRegisteredContentScripts());
  assert.equal(scripts.length,1); assert.deepEqual(scripts[0].matches,['https://reading.example.test/*']);
  assert.equal(scripts[0].persistAcrossSessions,true); assert.equal(scripts[0].allFrames,false);
  await context.route('https://example.test/**',route=>route.fulfill({body:'<p>Unrelated site</p>',contentType:'text/html'}));
  const unrelated=await context.newPage(); await unrelated.goto('https://example.test/');
  assert.equal(await unrelated.locator('[data-inscribo-comments]').count(),0);
  await selectMode(panel,'hidden');
  await marker.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>CSS.highlights.has('inscribo-comments')),false);
  await page.reload(); assert.equal(await page.locator('div[data-inscribo-comments]').count(),0);
  // Selecting visible injects into this already-open page without a reload.
  await selectMode(panel,'markers'); await marker.waitFor();
  assert.equal(await page.locator('[data-inscribo-comments] .bubble').isVisible(),false);
  await marker.click(); await page.locator('[data-inscribo-comments] .bubble').waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await selectMode(panel,'expanded'); await page.locator('[data-inscribo-comments] .bubble').waitFor();
  await page.locator('[data-inscribo-comments] .bubble').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({path:'/tmp/inscribo-comment-popover.png'});
});

test('Invalid display modes and untrusted changes are rejected', {timeout:30000}, async t=>{
  const {panel,worker,tabId}=await setup(t);
  for(const mode of ['invalid',true,null]) {
    const result=await panel.evaluate(mode=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'display-mode',mode}),mode);
    assert.equal(result.ok,false);
  }
  const result=await worker.evaluate(tabId=>chrome.scripting.executeScript({target:{tabId},func:()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'display-mode',mode:'hidden'})}),tabId);
  assert.equal(result[0].result.ok,false);
});

test('Footer display modes synchronize panels and retain selection on failure', {timeout:30000}, async t=>{
  const {panel,context}=await setup(t);
  await panel.getByRole('radio',{name:'Show note markers',exact:true}).waitFor();
  assert.equal(await panel.locator('#page-comments').count(),1);
  assert.equal(await panel.locator('.extension-footer .comment-display-control').getByRole('radio').count(),3);
  await selectMode(panel,'expanded');
  const other=await context.newPage(); await other.goto(panel.url());
  await other.waitForFunction(()=>document.querySelector('.comment-display-control input[value="expanded"]')?.checked);
  await selectMode(other,'hidden');
  await panel.waitForFunction(()=>document.querySelector('.comment-display-control input[value="hidden"]')?.checked);
  await panel.evaluate(()=>{const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=message=>message.operation==='display-mode'?Promise.resolve({ok:false}):send(message);});
  await panel.getByRole('radio',{name:'Hide notes',exact:true}).press('ArrowRight');
  await panel.getByRole('alert').filter({hasText:'Could not save note display settings'}).waitFor();
  assert.equal(await panel.getByRole('radio',{name:'Hide notes',exact:true}).isChecked(),true);
});


test('Comment text remains readable in both light and dark appearances', {timeout:30000}, async t=>{
  const {page,panel,capture}=await setup(t,'ja-JP');
  await capture(); await panel.getByLabel('ノート',{exact:true}).fill('読みやすさを確認するノート本文です。\n次の行もはっきり読めるように表示します。');
  await panel.getByRole('button',{name:'ノートを保存',exact:true}).click();
  await selectMode(panel,'expanded');
  const body=page.locator('[data-inscribo-comments] .body'); await body.waitFor();
  const samples=[];
  for(const scheme of ['light','dark']) {
    await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});
    const sample=await body.evaluate(el=>{
      const text=getComputedStyle(el), card=getComputedStyle(el.closest('.bubble'));
      const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(channel=>{const c=channel/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
      const foreground=luminance(text.color),background=luminance(card.backgroundColor);
      return {color:text.color,background:card.backgroundColor,fontSize:parseFloat(text.fontSize),lineHeight:parseFloat(text.lineHeight),contrast:(Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05)};
    });
    samples.push({scheme,...sample});
    await page.screenshot({path:'/tmp/inscribo-comment-text-'+scheme+'.png'});
  }
  t.diagnostic(JSON.stringify(samples));
  for(const sample of samples) {
    assert.ok(sample.contrast>=7,`${sample.scheme}: text contrast is ${sample.contrast.toFixed(2)}`);
    assert.ok(sample.fontSize>=14,`${sample.scheme}: body text is too small`);
    assert.ok(sample.lineHeight>=sample.fontSize*1.6);
  }
});

test('Page controls edit in place, retain drafts across refresh, confirm deletion and synchronize global modes', {timeout:60000}, async t => {
  const {page,panel,worker,capture}=await setup(t);
  await capture();
  await panel.getByLabel('Note',{exact:true}).fill('Original note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await page.getByRole('button',{name:'Show note',exact:true}).click();
  const bubble=page.locator('[data-inscribo-comments] .bubble');
  await bubble.getByRole('button',{name:'Edit',exact:true}).click();
  await bubble.getByLabel('Note',{exact:true}).fill('Page draft');
  assert.equal(await bubble.locator('.display-modes').count(),0);
  assert.equal(await bubble.getByRole('button',{name:'Close',exact:true}).count(),0);
  assert.equal(await bubble.getByRole('button').count(),2);
  // A real page mutation triggers reindexing; the editor must keep its unsaved text.
  await page.locator('h1').evaluate(el=>el.textContent='Updated heading');
  await page.waitForTimeout(600);
  assert.equal(await bubble.getByLabel('Note',{exact:true}).inputValue(),'Page draft');
  await page.mouse.move(10,10); assert.ok(await bubble.isVisible());
  await worker.evaluate(()=>{
    const update=chrome.bookmarks.update.bind(chrome.bookmarks);
    chrome.bookmarks.update=(...args)=>new Promise((resolve,reject)=>{globalThis.releaseNoteSave=()=>{chrome.bookmarks.update=update;update(...args).then(resolve,reject);};});
  });
  await bubble.getByRole('button',{name:'Save note',exact:true}).click();
  await worker.evaluate(async()=>{for(let n=0;n<100&&!globalThis.releaseNoteSave;n++)await new Promise(resolve=>setTimeout(resolve,10));if(!globalThis.releaseNoteSave)throw Error('Save did not start');});
  assert.equal(await bubble.locator('.display-modes').count(),0);
  assert.equal(await bubble.getByRole('button',{name:'Close',exact:true}).count(),0);
  assert.equal(await bubble.getByRole('button',{name:'Save note',exact:true}).isDisabled(),true);
  assert.equal(await bubble.getByRole('button',{name:'Cancel',exact:true}).isDisabled(),true);
  await worker.evaluate(()=>globalThis.releaseNoteSave());
  await bubble.getByLabel('Note',{exact:true}).waitFor({state:'detached'});
  // Saving now keeps the note open; clicking the marker here would close it.
  await bubble.getByText('Page draft',{exact:true}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'Page draft');
  assert.equal(await bubble.locator('.display-modes').count(),1);
  assert.equal(await bubble.getByRole('button',{name:'Close',exact:true}).count(),1);
  await bubble.getByRole('button',{name:'Show note text',exact:true}).click();
  await panel.waitForFunction(()=>document.querySelector('input[value=expanded]')?.checked);
  await page.mouse.move(10,10);
  // The page redraw follows the panel's storage update asynchronously.
  // Let the click wait for the replacement control to become visible and actionable.
  await bubble.getByRole('button',{name:'Delete',exact:true}).click();
  assert.equal(await bubble.getByRole('button',{name:'Close',exact:true}).count(),0);
  assert.equal(await bubble.locator('.display-modes').count(),0);
  assert.equal(await bubble.getByRole('button').count(),2);
  await bubble.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal((await storedBookmarks(panel)).length,1);
  await bubble.getByRole('button',{name:'Hide notes',exact:true}).click();
  await page.locator('[data-inscribo-comments] .marker').waitFor({state:'detached'});
  await panel.waitForFunction(()=>document.querySelector('input[value=hidden]')?.checked);
  await selectMode(panel,'expanded');
  await bubble.waitFor();
  await page.screenshot({path:'/tmp/inscribo-inline-controls.png'});
  await bubble.getByRole('button',{name:'Edit',exact:true}).click();
  await bubble.getByLabel('Note',{exact:true}).fill('Another draft');
  const [node]=await storedBookmarks(panel);
  await panel.evaluate(id=>chrome.bookmarks.update(id,{title:'Native edit'}),node.id);
  await page.waitForTimeout(500);
  assert.equal(await bubble.getByLabel('Note',{exact:true}).inputValue(),'Another draft');
  await bubble.getByRole('button',{name:'Save note',exact:true}).click();
  await bubble.getByRole('alert').waitFor();
  assert.match(await bubble.getByRole('alert').innerText(),/changed in another window/);
  assert.equal((await storedBookmarks(panel))[0].title,'Native edit');
  await bubble.getByRole('button',{name:'Cancel',exact:true}).click();
  await bubble.getByText('Native edit',{exact:true}).waitFor();
});

test('Page writes cannot create notes, modify other pages, or use synthetic page clicks', {timeout:40000}, async t => {
  const {page,panel,worker,tabId,capture}=await setup(t);
  const url=await capture();
  await panel.getByLabel('Note',{exact:true}).fill('Safe note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await selectMode(panel,'expanded');
  const bubble=page.locator('[data-inscribo-comments] .bubble');await bubble.waitFor();
  const record=(await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'list'}))).records[0];
  for(const operation of ['page-save','page-delete','page-display-mode']) {
    for(const badUrl of [url.replace('/comments-fixture','/other-page'),url.replace('a%20thoughtful%20comment','missing')]) {
      const [result]=await worker.evaluate(({tabId,record,operation})=>chrome.scripting.executeScript({target:{tabId},func:async(record,operation)=>chrome.runtime.sendMessage({type:'inscribo:comments',operation,record,expectedRevision:record.revision,mode:'hidden'}),args:[record,operation]}),{tabId,record:{...record,url:badUrl},operation});
      assert.equal(result.result.ok,false);assert.equal(result.result.error,'Comment access denied.');
    }
  }
  await bubble.getByRole('button',{name:'Edit',exact:true}).evaluate(el=>el.click());
  assert.equal(await bubble.locator('textarea').count(),0);
  await bubble.getByRole('button',{name:'Hide notes',exact:true}).evaluate(el=>el.click());
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'))).commentDisplayMode,'expanded');
  await bubble.getByRole('button',{name:'Delete',exact:true}).click();
  await bubble.getByRole('button',{name:'Delete',exact:true}).evaluate(el=>el.click());
  assert.equal((await storedBookmarks(panel)).length,1);
});


test('Page note actions use labelled icons on one row and Close preserves the note', {timeout:30000}, async t=>{
  const {page,panel,capture}=await setup(t);
  await capture();
  await panel.getByLabel('Note',{exact:true}).fill('A note with compact actions');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await page.setViewportSize({width:320,height:700});
  const marker=page.getByRole('button',{name:'Show note',exact:true});
  await marker.click();
  const bubble=page.locator('[data-inscribo-comments] .bubble');
  await bubble.waitFor();
  await bubble.evaluate(async el=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));});
  const positions=[];
  for (const name of ['Edit','Delete','Close']) {
    const button=bubble.getByRole('button',{name,exact:true});
    assert.equal(await button.getAttribute('title'),name);
    assert.equal(await button.innerText(),'');
    assert.equal(await button.locator('svg[aria-hidden=true]').count(),1);
    positions.push(await button.boundingBox());
  }
  assert.ok(positions.every(box=>Math.abs(box.y-positions[0].y)<1));
  assert.ok(positions[0].x<positions[1].x && positions[1].x<positions[2].x);
  assert.equal(await bubble.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await bubble.evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));});
  await page.screenshot({path:'/tmp/inscribo-note-action-icons.png'});
  await bubble.getByRole('button',{name:'Close',exact:true}).click();
  await bubble.waitFor({state:'hidden'});
  assert.equal((await storedBookmarks(panel)).length,1);
  await marker.click();
  await bubble.getByText('A note with compact actions',{exact:true}).waitFor();
});

test('Native Add note opens an inline draft, gates creation to its document and saves without opening the panel', {timeout:30000},async t=>{
  const env=await setup(t,'en-US',true,true),{page,panel,worker,tabId}=env;
  await worker.evaluate(()=>{globalThis.panelOpens=0;chrome.sidePanel.open=async()=>{globalThis.panelOpens++;};});
  await beginInline(env);
  const bubble=page.locator('.bubble'),input=bubble.getByLabel('Note',{exact:true});
  assert.equal(await bubble.locator('.card-controls').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  const initial=await input.inputValue();assert.equal(initial,(await page.title())+'\n');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteOpened'))).tutorialNoteOpened,undefined);
  assert.equal(await input.evaluate(el=>el.selectionEnd-el.selectionStart),initial.length);
  assert.equal(await worker.evaluate(()=>globalThis.panelOpens),0);
  assert.equal(await panel.locator('#comment-body').count(),0);
  const intent=await worker.evaluate(async id=>(await chrome.storage.session.get('note-creation:'+id))['note-creation:'+id],tabId);
  // An authorized tab still cannot substitute a different anchor or page.
  const send=record=>worker.evaluate(async ({tabId,record,token})=>(await chrome.scripting.executeScript({target:{tabId},func:(record,token)=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'page-create',record,token}),args:[record,token]}))[0].result,{tabId,record,token:intent.token});
  assert.equal((await send({url:intent.url.replace('a%20thoughtful%20comment','not-allowed'),comment:'Injected',updatedAt:new Date().toISOString()})).ok,false);
  await input.fill('Created directly on the page');
  await bubble.getByRole('button',{name:'Save note',exact:true}).evaluate(el=>el.click());
  assert.equal((await storedBookmarks(panel)).length,0);
  await page.locator('body').evaluate(body=>body.append(document.createElement('hr')));
  await page.waitForTimeout(450);assert.equal(await input.inputValue(),'Created directly on the page');
  await bubble.getByRole('button',{name:'Save note',exact:true}).click();
  await bubble.getByText('Created directly on the page',{exact:true}).waitFor();
  await panel.locator('.comment-row').waitFor();
  assert.equal((await storedBookmarks(panel)).length,1);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteCreated'))).tutorialNoteCreated,true);
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialNoteOpened')).tutorialNoteOpened===true);
  assert.equal((await send({url:intent.url,comment:'Replay',updatedAt:new Date().toISOString()})).ok,false);
  assert.equal((await storedBookmarks(panel))[0].title,'Created directly on the page');
  await beginInline(env);await input.fill('Edited inline via menu');
  await bubble.getByRole('button',{name:'Save note',exact:true}).click();await bubble.getByText('Edited inline via menu',{exact:true}).waitFor();
  assert.equal((await storedBookmarks(panel)).length,1);
  assert.equal(await worker.evaluate(()=>globalThis.panelOpens),0);
  await page.screenshot({path:'/tmp/inscribo-inline-created.png'});
});

test('Add note saves selected Notion block text and finds it again outside editing controls', {timeout:30000}, async t => {
  const env = await setup(t, 'en-US', true, true);
  const {page, panel, worker, tabId} = env;
  const body = `<main class="notion-page-content">
    <div data-block-id="paragraph"><div contenteditable="true" role="textbox" data-content-editable-leaf="true">
      <strong id="passage">Selected <em>passage</em></strong> in an editable paragraph.
    </div></div>
    <div data-block-id="other"><textarea>Private form text</textarea>
      <div contenteditable="true" id="draft">Selected passage</div>
    </div>
  </main>`;
  const url = 'https://www.notion.so/test-page';
  await env.context.route(url, route => route.fulfill({contentType:'text/html', body}));
  await page.goto(url);
  await beginInline(env, '#passage');
  const bubble = page.locator('.bubble');
  await bubble.getByLabel('Note', {exact:true}).fill('Remember this passage');
  await bubble.getByRole('button', {name:'Save note',exact:true}).click();
  await bubble.getByText('Remember this passage').waitFor();
  const [note] = await storedBookmarks(panel);
  assert.equal(note.url, url + '#:~:text=Selected%20passage');
  await page.reload();
  await page.getByRole('button', {name:'Show note',exact:true}).waitFor();
  await page.locator('#passage').evaluate(el => el.textContent = 'Changed passage');
  await page.locator('.marker').waitFor({state:'detached'});

  const capture = () => worker.evaluate(tabId => chrome.tabs.sendMessage(tabId, {type:'inscribo:comments-capture'}), tabId);
  for (const selector of ['#draft', 'textarea']) {
    await page.locator(selector).evaluate(el => {
      if (el instanceof HTMLTextAreaElement) { el.select(); return; }
      getSelection().selectAllChildren(el);
    });
    assert.equal((await capture()).error, 'Select some page text first.');
  }
  await page.route('https://reading.example.test/other-editor', route => route.fulfill({contentType:'text/html', body}));
  await page.goto('https://reading.example.test/other-editor');
  await env.inject();
  await page.locator('#passage').evaluate(el => getSelection().selectAllChildren(el));
  assert.equal((await capture()).error, 'Select some page text first.');
});

test('Inline drafts support initialization, cancellation and reject grants after navigation', {timeout:30000},async t=>{
  const env=await setup(t,'en-US',false,true),{page,panel,worker,tabId}=env;
  await beginInline(env);
  const bubble=page.locator('.bubble'),input=bubble.getByLabel('Note',{exact:true});
  await input.fill('Preserved through initialization');
  assert.equal(await bubble.getByRole('button',{name:'Save note',exact:true}).isDisabled(),true);
  await bubble.getByRole('button',{name:'Initialize Inscribo',exact:true}).waitFor();
  await panel.locator('#initialize-notes').click();
  await page.waitForFunction(()=>[...document.querySelector('div[data-inscribo-comments]').shadowRoot.querySelectorAll('button')].some(el=>el.textContent==='Save note'&&!el.disabled));
  assert.equal(await input.inputValue(),'Preserved through initialization');
  await bubble.getByRole('button',{name:'Cancel',exact:true}).click();await bubble.waitFor({state:'detached'});
  assert.equal((await storedBookmarks(panel)).length,0);
  await beginInline(env);const intent=await worker.evaluate(async id=>(await chrome.storage.session.get('note-creation:'+id))['note-creation:'+id],tabId);
  await page.reload();await env.inject();
  const [result]=await worker.evaluate(({tabId,intent})=>chrome.scripting.executeScript({target:{tabId},func:intent=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'page-create',record:{url:intent.url,comment:'Old document',updatedAt:new Date().toISOString()},token:intent.token}),args:[intent]}),{tabId,intent});
  assert.equal(result.result.ok,false);assert.equal((await storedBookmarks(panel)).length,0);
});


test('Inline creation preserves hidden mode on cancel and rejects an externally created conflict', {timeout:30000},async t=>{
  const env=await setup(t,'en-US',true,true),{page,panel,worker,tabId}=env;
  await selectMode(panel,'hidden');
  await beginInline(env);await page.locator('.bubble textarea').fill('Keep my draft');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'))).commentDisplayMode,'hidden');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.locator('.bubble').waitFor({state:'detached'});
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'))).commentDisplayMode,'hidden');
  await beginInline(env);await page.locator('.bubble textarea').fill('Keep my draft');
  const intent=await worker.evaluate(async id=>(await chrome.storage.session.get('note-creation:'+id))['note-creation:'+id],tabId);
  await panel.evaluate(async url=>{const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');await chrome.bookmarks.create({parentId,url,title:'Added elsewhere'});},intent.url);
  await page.getByRole('button',{name:'Save note',exact:true}).click();await page.locator('.bubble [role=alert]').waitFor();
  assert.equal(await page.locator('.bubble textarea').inputValue(),'Keep my draft');
  assert.equal((await storedBookmarks(panel)).length,1);assert.equal((await storedBookmarks(panel))[0].title,'Added elsewhere');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  // A different new passage still opens while globally hidden; saving makes markers visible.
  await beginInline(env,'#second');await page.locator('.bubble textarea').fill('New passage');
  await page.getByRole('button',{name:'Save note',exact:true}).click();await page.getByText('New passage',{exact:true}).waitFor();
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'))).commentDisplayMode,'markers');
  assert.equal((await storedBookmarks(panel)).length,2);
});


test('Inline creation keeps keyboard focus and selection through page reindexing without stealing focus', {timeout:30000}, async t=>{
  const env=await setup(t,'en-US',true,true),{page}=env;
  await beginInline(env);
  const input=page.locator('.bubble textarea');
  await page.waitForFunction(()=>{const root=document.querySelector('div[data-inscribo-comments]').shadowRoot;return root.activeElement===root.querySelector('textarea');});
  await page.keyboard.type('Typing a note');
  assert.equal(await input.inputValue(),'Typing a note');
  await input.evaluate(el=>{el.setSelectionRange(7,8);globalThis.originalNoteInput=el;el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));});
  await page.locator('body').evaluate(body=>body.append(document.createElement('hr')));
  await page.waitForTimeout(550);
  assert.equal(await input.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.equal(await input.evaluate(el=>el===globalThis.originalNoteInput),true,'Page mutations retain the composing textarea itself');
  await input.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[7,8]);
  await page.keyboard.type('the');assert.equal(await input.inputValue(),'Typing the note');
  await page.locator('body').evaluate(body=>{const field=document.createElement('input');field.id='page-input';body.append(field);field.focus();});
  await page.waitForTimeout(550);
  assert.equal(await page.locator('#page-input').evaluate(el=>document.activeElement===el),true);
});

test('Inline note keys stay inside the overlay while page shortcuts still work outside it', {timeout:30000},async t=>{
  const env=await setup(t,'en-US',true,true),{page}=env;
  await page.evaluate(()=>{
    globalThis.shortcutEvents=[];
    for(const type of ['keydown','keypress','keyup']) document.addEventListener(type,event=>{
      if(event.target instanceof HTMLElement && !event.target.matches('input,textarea,[contenteditable]')) globalThis.shortcutEvents.push([type,event.key]);
    });
  });
  await beginInline(env);
  await page.waitForFunction(()=>{const root=document.querySelector('div[data-inscribo-comments]').shadowRoot;return root.activeElement===root.querySelector('textarea');});
  await page.keyboard.type('jk');await page.keyboard.press('Enter');await page.keyboard.type('note');
  assert.equal(await page.locator('.bubble textarea').inputValue(),'jk\nnote');
  assert.deepEqual(await page.evaluate(()=>globalThis.shortcutEvents),[]);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.bubble').getByRole('button',{name:'Save note',exact:true}).evaluate(el=>el.getRootNode().activeElement===el),true);
  await page.locator('.bubble').getByRole('button',{name:'Cancel',exact:true}).click();
  await page.locator('body').click({position:{x:2,y:2}});await page.keyboard.press('k');
  assert.ok((await page.evaluate(()=>globalThis.shortcutEvents)).some(([type,key])=>type==='keydown'&&key==='k'));
});


test('Inline input restores its caret after a settings redraw and keeps keyboard editing available', {timeout:30000},async t=>{
  const env=await setup(t,'en-US',true,true),{page,panel}=env;
  await beginInline(env);const input=page.locator('.bubble textarea');
  await input.fill('Keep this draft');await input.evaluate(el=>el.setSelectionRange(5,9));
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'ja'}));
  await page.locator('.bubble').getByRole('button',{name:'ノートを保存',exact:true}).waitFor();
  assert.equal(await input.evaluate(el=>el.getRootNode().activeElement===el),true);
  assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[5,9]);
  await page.keyboard.type('my');assert.equal(await input.inputValue(),'Keep my draft');
});


test('Page note layout stays within a narrow viewport and follows scrolling after editing', {timeout:30000}, async t => {
  const {page, panel, capture} = await setup(t);
  await capture();
  await panel.locator('#comment-body').fill('A note near the viewport edge');
  await panel.getByRole('button', {name:'Save note', exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await selectMode(panel, 'expanded');
  await page.setViewportSize({width:360, height:600});
  const bubble = page.locator('[data-inscribo-comments] .bubble');
  await bubble.waitFor();
  await bubble.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
  const bounds = await bubble.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 360);
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 600);
  await bubble.getByRole('button', {name:'Edit', exact:true}).click();
  await bubble.getByLabel('Note', {exact:true}).fill('Edited without moving off screen');
  await bubble.getByRole('button', {name:'Save note', exact:true}).click();
  await bubble.getByText('Edited without moving off screen', {exact:true}).waitFor();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await bubble.waitFor({state:'hidden'});
  await page.evaluate(() => scrollTo(0, 0));
  await bubble.waitFor();
  assert.equal((await storedBookmarks(panel))[0].title, 'Edited without moving off screen');
});
