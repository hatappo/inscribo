import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const output = path.resolve('extension/.output/chrome-mv3');
const fixtureUrl = 'https://script.google.com/comments-fixture';
async function setup(t, locale = 'en-US', configured = true) {
  const profile = mkdtempSync(path.join(tmpdir(), 'portal-comments-'));
  // Grant bookmarks in an isolated fixture build; production keeps the permission optional.
  const fixtureOutput = path.join(profile, 'extension'); cpSync(output, fixtureOutput, {recursive:true});
  const manifestPath = path.join(fixtureOutput, 'manifest.json'), manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.permissions.push('bookmarks'); manifest.optional_permissions = manifest.optional_permissions.filter(value=>value!=='bookmarks');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 800, height: 800 }, locale, args: ['--disable-extensions-except=' + fixtureOutput, '--load-extension=' + fixtureOutput] });
  t.after(async () => { await context.close(); rmSync(profile, { recursive: true, force: true }); });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  await worker.evaluate(languagePreference => chrome.storage.local.set({languagePreference}), locale.startsWith('ja') ? 'ja' : 'en');
  await context.route('https://script.google.com/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><title>Comment fixture</title><style>body{font:18px/1.8 Georgia,serif;margin:80px;max-width:600px}p{margin:32px 0} .hide{display:none}</style></head><body><h1>A little room for ideas</h1><p>Make space for <strong id="quote">a thoughtful comment</strong> alongside your reading.</p><p id="multiline">A short <em>quotation</em><br>across lines.</p><p id="second">日本語の文章にもコメントを残せます。</p><p class="hide">Hidden text should not be included.</p><textarea>Private editing text</textarea><div style="height:1000px"></div></body></html>` }));
  const page = await context.newPage(); await page.goto(fixtureUrl);
  const panel = await context.newPage(); await panel.goto('chrome-extension://' + id + '/sidepanel.html');
  if (configured) assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'my-portal:comments',operation:'setup-storage'}))).ok,true);
  page.setDefaultTimeout(7000); panel.setDefaultTimeout(7000);
  // Exercise the production packaged content script on an already permitted host.
  // Native context-menu clicks / activeTab grants remain a manual Chrome smoke check.
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({})).find(tab => tab.url?.includes('comments-fixture')).id);
  const inject = () => worker.evaluate(async tabId => chrome.scripting.executeScript({ target: { tabId }, files: ['content-scripts/comments.js'] }), tabId);
  await inject();
  async function capture(selector = '#quote') {
    await page.locator(selector).evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); });
    const result = await worker.evaluate(async tabId => chrome.tabs.sendMessage(tabId, { type: 'my-portal:comments-capture' }), tabId);
    assert.ok(result.url, JSON.stringify(result));
    await panel.evaluate(({url,title,tabId}) => chrome.storage.session.set({ commentDraft: { url, title, tabId, requestId: crypto.randomUUID() } }), { url: result.url, title: result.title, tabId });
    return result.url;
  }
  return { context, worker, page, panel, tabId, inject, capture };
}

async function storedBookmarks(panel) {
  return panel.evaluate(async()=>{
    const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    const flatten=node=>[node,...(node.children??[]).flatMap(flatten)];
    return flatten((await chrome.bookmarks.getSubTree(id))[0]).filter(node=>node.url);
  });
}
async function selectMode(panel, mode) {
  await panel.locator('#comment-mode-' + mode).click();
  await panel.waitForFunction(mode => {
    const input = document.querySelector('.comment-display-control input[value="' + mode + '"]');
    return input?.checked && !input.disabled;
  }, mode);
}

test('Selected text can be saved, hovered, pinned, edited and deleted without page markup injection', { timeout: 60000 }, async t => {
  const { page, panel, capture } = await setup(t);
  const errors = []; page.on('pageerror', error => errors.push(error.message)); panel.on('pageerror', error => errors.push(error.message));
  const url = await capture();
  assert.match(url, /text=a%20thoughtful%20comment/);
  await panel.getByLabel('Comment', { exact: true }).fill('A useful note.\n<img src=x onerror=alert(1)>');
  await panel.getByRole('button', { name: 'Save comment', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
  const marker = page.getByRole('button', { name: 'Show comment', exact: true });
  await marker.waitFor();
  const bubble = page.locator('[data-my-portal-comments] .bubble');
  assert.equal(await bubble.isVisible(), false);
  await marker.hover(); await bubble.waitFor();
  assert.match(await bubble.innerText(), /<img src=x onerror=alert\(1\)>/);
  assert.equal(await bubble.locator('img').count(), 0);
  await page.mouse.move(10, 10); await bubble.waitFor({ state: 'hidden' });
  await marker.click(); await bubble.waitFor(); await page.mouse.move(10, 10); assert.ok(await bubble.isVisible());
  await panel.setViewportSize({width:360,height:850});
  await panel.screenshot({ path: '/tmp/my-portal-comment-editor.png' });
  await bubble.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({ path: '/tmp/my-portal-comment-bubble.png' });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await selectMode(panel, 'expanded');
  await panel.getByRole('button', { name: 'Save comment', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: 'Saved' }).waitFor();
  const saved = await panel.evaluate(() => chrome.storage.local.get(null));
  assert.equal(Object.keys(saved).some(key=>key.startsWith('page-comment:')),false);
  const nodes = await storedBookmarks(panel);
  assert.equal(nodes.length,1); assert.equal(nodes[0].url,url);
  assert.equal(nodes[0].title,'A useful note.  <img src=x onerror=alert(1)>');
  assert.equal(saved.commentDisplayMode, 'expanded');
  panel.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await marker.waitFor({ state: 'detached' });
  assert.equal((await storedBookmarks(panel)).length,0);
  assert.deepEqual(errors, []);
});

test('Comments return automatically after reload; stale selections never attach to unrelated text', { timeout: 40000 }, async t => {
  const { page, panel, capture, inject } = await setup(t);
  const url = await capture();
  await panel.getByLabel('Comment', { exact: true }).fill('Keep this note');
  await selectMode(panel, 'expanded');
  await panel.getByRole('button', { name: 'Save comment', exact: true }).click();
  await page.getByRole('button', { name: 'Show comment', exact: true }).waitFor();
  await page.reload();
  await page.locator('[data-my-portal-comments] .bubble').waitFor();
  await inject();
  // WXT invalidates the previous content-script context before restoring asynchronously.
  await page.locator('[data-my-portal-comments] .bubble').waitFor();
  assert.equal(await page.locator('[data-my-portal-comments] .marker').count(), 1, 'Repeated activation is idempotent');
  assert.equal(await page.locator('div[data-my-portal-comments]').count(), 1, 'Repeated activation leaves one overlay');
  await page.locator('#quote').evaluate(element => element.textContent = 'a different paragraph');
  await page.locator('[data-my-portal-comments] .marker').waitFor({ state: 'detached' });
  assert.ok((await storedBookmarks(panel)).some(node=>node.url===url));
  await panel.getByRole('status').filter({hasText:'The text could not be located'}).waitFor();
});

test('Japanese editor handles unsaved selections and rejects stale updates', { timeout: 40000 }, async t => {
  const { panel, capture } = await setup(t, 'ja-JP');
  const first = await capture();
  await panel.getByLabel('コメント', { exact: true }).fill('下書きを保持します');
  await capture('#second');
  await panel.getByRole('button', { name: '新しい選択箇所を開く' }).waitFor();
  assert.equal(await panel.getByLabel('コメント', { exact: true }).inputValue(), '下書きを保持します');
  await panel.getByRole('button', { name: 'コメントを保存', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: '保存しました' }).waitFor();
  const record = (await storedBookmarks(panel)).find(node=>node.url===first);
  await panel.evaluate(record => chrome.bookmarks.update(record.id,{title:'Another editor'}), record);
  await panel.getByLabel('コメント', { exact: true }).fill('Do not overwrite');
  await panel.getByRole('button', { name: 'コメントを保存', exact: true }).click();
  await panel.getByRole('alert').filter({ hasText: '別の画面で' }).waitFor();
  assert.equal((await storedBookmarks(panel)).find(node=>node.url===first).title,'Another editor');
  panel.once('dialog', dialog => dialog.accept());
  await panel.locator('.comment-row').first().click();
  assert.equal(await panel.getByLabel('コメント', {exact:true}).inputValue(), 'Another editor');
});

test('Website scripts cannot access extension storage or cause saves through postMessage', { timeout: 30000 }, async t => {
  const { page, panel, capture, worker, tabId } = await setup(t);
  await capture();
  const result = await worker.evaluate(async tabId => chrome.scripting.executeScript({ target: { tabId }, func: async () => { try { await chrome.storage.local.get(null); return 'accessible'; } catch { return 'denied'; } } }), tabId);
  assert.equal(result[0].result, 'denied');
  await page.evaluate(() => window.postMessage({ type: 'my-portal:comments', operation: 'save', record: { comment: 'malicious' } }, '*'));
  assert.equal((await storedBookmarks(panel)).length,0);
});

test('Multiline selections retain word boundaries and page-scoped reads exclude other pages', { timeout: 30000 }, async t => {
  const { page, panel, capture, worker, tabId } = await setup(t);
  const url = await capture('#multiline');
  assert.match(decodeURIComponent(url), /text=A short quotation across lines\./);
  await panel.getByLabel('Comment', {exact:true}).fill('One note');
  await panel.getByRole('button', {name:'Save comment',exact:true}).click();
  await page.getByRole('button', {name:'Show comment',exact:true}).waitFor();
  await panel.evaluate(async()=>chrome.bookmarks.create({parentId:(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId,url:'https://example.test/#:~:text=secret',title:'Another page'}));
  const result = await worker.evaluate(async tabId => chrome.scripting.executeScript({target:{tabId},func:async()=>chrome.runtime.sendMessage({type:'my-portal:comments',operation:'list'})}), tabId);
  assert.equal(result[0].result.records.length, 1);
  assert.equal(result[0].result.records[0].url, url);
  assert.equal(result[0].result.storage,undefined); assert.equal(result[0].result.legacyRecords,undefined);
});

test('Opening comments from the menu dismisses the tooltip and moves focus into the screen', { timeout: 30000 }, async t => {
  const { panel } = await setup(t, 'ja-JP');
  const trigger = panel.getByRole('button', {name:'その他の操作',exact:true});
  await trigger.hover(); await panel.getByRole('tooltip').waitFor();
  await trigger.click(); await panel.locator('#panel-controls').waitFor(); await panel.screenshot();
  await panel.getByRole('button', {name:'ページコメント',exact:true}).click();
  await panel.locator('#page-comments').waitFor();
  await panel.mouse.move(100, 200);
  await panel.getByRole('tooltip').waitFor({state:'hidden'});
  assert.ok(await panel.evaluate(() => !!document.activeElement?.closest('#page-comments')));
});

test('One global body preference applies to existing and new notes without changing records or drafts', {timeout:40000}, async t => {
  const {panel, page, capture, inject, worker, tabId} = await setup(t);
  await capture();
  const toggle = panel.getByRole('radio', {name:'Show comment markers',exact:true});
  await toggle.waitFor();
  assert.equal(await toggle.isChecked(),true,'Default is collapsed, even before saving any comments');
  await panel.getByLabel('Comment',{exact:true}).fill('First note');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await capture('#second'); await panel.getByLabel('Comment',{exact:true}).fill('Second note');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal(await panel.getByText('Always show the comment',{exact:true}).count(),0);
  const savedRecords = () => storedBookmarks(panel);
  const before = await savedRecords();
  await panel.getByLabel('Comment',{exact:true}).fill('Unsaved second note');
  await selectMode(panel,'expanded');
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-my-portal-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===2);
  assert.deepEqual(await savedRecords(),before,'The global preference never rewrites notes or revisions');
  assert.equal(await panel.getByLabel('Comment',{exact:true}).inputValue(),'Unsaved second note');
  assert.equal(await page.getByRole('button',{name:'Close',exact:true}).count(),0,'Global ON has no per-comment hiding override');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await capture('#multiline'); await panel.getByLabel('Comment',{exact:true}).fill('New note inherits the preference');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-my-portal-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===3);
  await page.reload(); await inject();
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-my-portal-comments]').shadowRoot.querySelectorAll('.bubble')).filter(el=>!el.hidden).length===3);
  await panel.reload();
  // Restored draft opens the comments screen after the side panel reloads.
  await toggle.waitFor();
  assert.equal(await panel.getByRole('radio',{name:'Show comment text',exact:true}).isChecked(),true);
  await selectMode(panel,'markers');
  await page.waitForFunction(()=>Array.from(document.querySelector('div[data-my-portal-comments]').shadowRoot.querySelectorAll('.bubble')).every(el=>el.hidden));
  const denied = await worker.evaluate(async tabId => chrome.scripting.executeScript({target:{tabId},func:async()=>chrome.runtime.sendMessage({type:'my-portal:comments',operation:'display-mode',mode:'expanded'})}),tabId);
  assert.equal(denied[0].result.ok,false,'Page scripts cannot change the global preference');
  await page.getByRole('button',{name:'Show comment',exact:true}).first().hover();
  await page.locator('[data-my-portal-comments] .bubble').first().waitFor();
});

test('Three modes control restored comments, highlights and automatic registration on saved sites only', {timeout:40000}, async t=>{
  const {page,panel,capture,worker,context}=await setup(t);
  await capture('#multiline'); await panel.getByLabel('Comment',{exact:true}).fill('Automatically restored');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const marker=page.getByRole('button',{name:'Show comment',exact:true}); await marker.waitFor();
  assert.equal(await worker.evaluate(()=>chrome.permissions.contains({origins:['http://*/*','https://*/*']})),true);
  // The marker follows the first line, never the last line of a multi-line selection.
  const markerBox=await marker.boundingBox(), quoteBox=await page.locator('#multiline').boundingBox();
  assert.ok(Math.abs(markerBox.y-quoteBox.y)<8);
  assert.ok(markerBox.x<quoteBox.x);
  assert.equal(await marker.locator('svg').count(),2,'Speech bubble contains the Alcove letter artwork');
  await page.reload(); await marker.waitFor();
  let scripts=await worker.evaluate(()=>chrome.scripting.getRegisteredContentScripts());
  assert.equal(scripts.length,1); assert.deepEqual(scripts[0].matches,['https://script.google.com/*']);
  assert.equal(scripts[0].persistAcrossSessions,true); assert.equal(scripts[0].allFrames,false);
  await context.route('https://example.test/**',route=>route.fulfill({body:'<p>Unrelated site</p>',contentType:'text/html'}));
  const unrelated=await context.newPage(); await unrelated.goto('https://example.test/');
  assert.equal(await unrelated.locator('[data-my-portal-comments]').count(),0);
  await selectMode(panel,'hidden');
  await marker.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>CSS.highlights.has('my-portal-comments')),false);
  await page.reload(); assert.equal(await page.locator('div[data-my-portal-comments]').count(),0);
  // Selecting visible injects into this already-open page without a reload.
  await selectMode(panel,'markers'); await marker.waitFor();
  assert.equal(await page.locator('[data-my-portal-comments] .bubble').isVisible(),false);
  await marker.click(); await page.locator('[data-my-portal-comments] .bubble').waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await selectMode(panel,'expanded'); await page.locator('[data-my-portal-comments] .bubble').waitFor();
  await page.locator('[data-my-portal-comments] .bubble').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  await page.screenshot({path:'/tmp/my-portal-comment-popover.png'});
});

test('Invalid display modes and untrusted changes are rejected', {timeout:30000}, async t=>{
  const {panel,worker,tabId}=await setup(t);
  for(const mode of ['invalid',true,null]) {
    const result=await panel.evaluate(mode=>chrome.runtime.sendMessage({type:'my-portal:comments',operation:'display-mode',mode}),mode);
    assert.equal(result.ok,false);
  }
  const result=await worker.evaluate(tabId=>chrome.scripting.executeScript({target:{tabId},func:()=>chrome.runtime.sendMessage({type:'my-portal:comments',operation:'display-mode',mode:'hidden'})}),tabId);
  assert.equal(result[0].result.ok,false);
});

test('Header display modes work outside comments, synchronize panels and retain selection on failure', {timeout:30000}, async t=>{
  const {panel,context}=await setup(t);
  await panel.getByRole('radio',{name:'Show comment markers',exact:true}).waitFor();
  assert.equal(await panel.locator('#page-comments').count(),0);
  assert.equal(await panel.locator('.extension-header .comment-display-control').getByRole('radio').count(),3);
  await selectMode(panel,'expanded');
  const other=await context.newPage(); await other.goto(panel.url());
  await other.waitForFunction(()=>document.querySelector('.comment-display-control input[value="expanded"]')?.checked);
  await selectMode(other,'hidden');
  await panel.waitForFunction(()=>document.querySelector('.comment-display-control input[value="hidden"]')?.checked);
  await panel.evaluate(()=>{const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=message=>message.operation==='display-mode'?Promise.resolve({ok:false}):send(message);});
  await panel.getByRole('radio',{name:'Hide comments',exact:true}).press('ArrowRight');
  await panel.getByRole('alert').filter({hasText:'Could not save comment display settings'}).waitFor();
  assert.equal(await panel.getByRole('radio',{name:'Hide comments',exact:true}).isChecked(),true);
  await panel.locator('#privacy-toggle').click();
  assert.equal(await panel.locator('.comment-display-control').isVisible(),false);
  assert.equal(await panel.getByRole('alert').count(),0);
});


test('Comment text remains readable in both light and dark appearances', {timeout:30000}, async t=>{
  const {page,panel,capture}=await setup(t,'ja-JP');
  await capture(); await panel.getByLabel('コメント',{exact:true}).fill('読みやすさを確認するコメント本文です。\n次の行もはっきり読めるように表示します。');
  await panel.getByRole('button',{name:'コメントを保存',exact:true}).click();
  await selectMode(panel,'expanded');
  const body=page.locator('[data-my-portal-comments] .body'); await body.waitFor();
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
    await page.screenshot({path:'/tmp/my-portal-comment-text-'+scheme+'.png'});
  }
  t.diagnostic(JSON.stringify(samples));
  for(const sample of samples) {
    assert.ok(sample.contrast>=7,`${sample.scheme}: text contrast is ${sample.contrast.toFixed(2)}`);
    assert.ok(sample.fontSize>=14,`${sample.scheme}: body text is too small`);
    assert.ok(sample.lineHeight>=sample.fontSize*1.6);
  }
});

test('Migration automatically adopts a single existing folder and preserves unrelated bookmarks', {timeout:40000}, async t=>{
  const {panel,page,worker,capture}=await setup(t,'ja-JP',false);
  const existing=await worker.evaluate(async()=>{
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    await chrome.bookmarks.create({parentId:folder.id,title:'An ordinary bookmark',url:'https://example.test/'});
    return folder;
  });
  const url=await capture();
  await panel.evaluate(url=>chrome.storage.local.set({['page-comment:'+url]:{url,comment:'以前のメモ\n次の行',updatedAt:'2026-11-28T00:00:00.000Z'}}),url);
  await panel.getByRole('button',{name:'以前のコメントを移行',exact:true}).click();
  assert.equal(await panel.locator('#comment-folder').count(),0);
  await panel.setViewportSize({width:360,height:850});
  await panel.getByText('コメント本文はブックマーク名になります。改行は半角スペース2つで保存します。').waitFor();
  await panel.waitForFunction(async()=>!Object.keys(await chrome.storage.local.get(null)).some(key=>key.startsWith('page-comment:')));
  const saved=await storedBookmarks(panel);assert.equal(saved.length,2);assert.equal(saved.find(node=>node.url===url).title,'以前のメモ  次の行');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,existing.id);
  await page.getByRole('button',{name:'コメントを表示',exact:true}).waitFor();
  await panel.locator('.comment-row').first().click();
  assert.equal(await panel.getByLabel('コメント',{exact:true}).inputValue(),'以前のメモ\n次の行');
  await panel.screenshot({path:'/tmp/inscribo-ready-ja.png'});
});

test('Denied bookmark setup preserves drafts and local data without creating bookmarks', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  await capture();await panel.getByLabel('Comment',{exact:true}).fill('Unsaved but retained');
  await panel.evaluate(()=>{chrome.permissions.request=async()=>false;});
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'Bookmark access was not granted.'}).waitFor();
  assert.equal(await panel.getByLabel('Comment',{exact:true}).inputValue(),'Unsaved but retained');
  assert.equal(await panel.getByRole('button',{name:'Save comment',exact:true}).isDisabled(),false);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,undefined);
  assert.equal((await panel.evaluate(()=>chrome.bookmarks.search({title:'inscribo'}))).length,0);
});

test('Native bookmark changes update annotations; moving notes out and deleting folders clear them safely', {timeout:40000}, async t=>{
  const {panel,page,capture}=await setup(t);await capture();
  await panel.getByLabel('Comment',{exact:true}).fill('Original');await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await selectMode(panel,'expanded');
  const body=page.locator('[data-my-portal-comments] .body');await body.waitFor();
  const record=(await storedBookmarks(panel))[0];
  await panel.evaluate(async id=>{await chrome.bookmarks.update(id,{title:'Edited in Chrome  Next line'});},record.id);
  await page.waitForFunction(()=>document.querySelector('div[data-my-portal-comments]')?.shadowRoot.querySelector('.body')?.textContent==='Edited in Chrome\nNext line');
  await panel.locator('.comment-preview').filter({hasText:'Edited in Chrome'}).waitFor();
  assert.equal(await panel.getByLabel('Comment',{exact:true}).inputValue(),'Original','The editor keeps its original revision and does not silently overwrite a draft');
  const folderId=await panel.evaluate(async()=>{const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;await chrome.bookmarks.update(id,{title:'Renamed notes'});await chrome.bookmarks.move(id,{parentId:'1'});return id;});
  await panel.getByText('Renamed notes',{exact:true}).waitFor();
  await panel.evaluate(id=>chrome.bookmarks.move(id,{parentId:'2'}),record.id);
  await page.getByRole('button',{name:'Show comment',exact:true}).waitFor({state:'detached'});
  await panel.getByText('No comments yet.',{exact:true}).waitFor();
  await panel.evaluate(id=>chrome.bookmarks.remove(id),folderId);
  await panel.getByText('The comment folder is missing. Choose a folder again.',{exact:true}).waitFor();
  assert.equal((await panel.evaluate(()=>chrome.bookmarks.search({title:'inscribo'}))).length,0,'No implicit replacement folder');
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),record.id))[0].title,'Edited in Chrome  Next line');
});

test('Untrusted page contexts cannot select folders or migrate notes', {timeout:30000}, async t=>{
  const {worker,tabId}=await setup(t);
  for(const operation of ['setup-storage','migrate','save','delete']) {
    const result=await worker.evaluate(({tabId,operation})=>chrome.scripting.executeScript({target:{tabId},func:operation=>chrome.runtime.sendMessage({type:'my-portal:comments',operation}),args:[operation]}),{tabId,operation});
    assert.equal(result[0].result.ok,false);assert.equal(result[0].result.error,'Comment access denied.');
  }
});

test('First-time setup preserves the draft and stores multiline text in real Chrome bookmark titles', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);const url=await capture();
  await panel.getByLabel('Comment',{exact:true}).fill('My first note\n日本語のメモ');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByText('Comments are bookmark titles. Line breaks use two spaces.',{exact:true}).waitFor();
  assert.equal(await panel.getByLabel('Comment',{exact:true}).inputValue(),'My first note\n日本語のメモ');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const node=(await storedBookmarks(panel))[0];assert.equal(node.url,url);assert.equal(node.title,'My first note  日本語のメモ');
  await panel.reload();await panel.getByLabel('Comment',{exact:true}).waitFor();
  await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='My first note\n日本語のメモ');
  await panel.getByLabel('Comment',{exact:true}).fill('x'.repeat(9998)+'\nZ');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'x'.repeat(9998)+'  Z');
});

test('A conflicting existing bookmark retains old comments and offers export rather than overwriting', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);const url=await capture();
  const existing=await panel.evaluate(async url=>{
    await chrome.storage.local.set({['page-comment:'+url]:{url,comment:'Original local note',updatedAt:'2026-11-28T00:00:00.000Z'}});
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    return chrome.bookmarks.create({parentId:folder.id,url,title:'Existing bookmark note'});
  },url);
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'An existing bookmark conflicts'}).waitFor();
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'Existing bookmark note');
  assert.equal((await panel.evaluate(url=>chrome.storage.local.get('page-comment:'+url),url))['page-comment:'+url].comment,'Original local note');
  await panel.getByRole('button',{name:'Export previous comments',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Retry migration',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'An existing bookmark conflicts'}).waitFor();
  assert.equal((await storedBookmarks(panel)).length,1);
});

test('New notes select the page title and newline without marking the untouched draft dirty', {timeout:30000}, async t=>{
  const {panel,page,capture}=await setup(t,'en-US',false);
  let dialogs=0;panel.on('dialog',async dialog=>{dialogs++;await dialog.dismiss();});
  await capture();const input=panel.getByLabel('Comment',{exact:true});
  await panel.waitForFunction(()=>{const el=document.querySelector('#comment-body');return el?.value==='Comment fixture\n' && el===document.activeElement && el.selectionStart===0 && el.selectionEnd===el.value.length;});
  await panel.setViewportSize({width:360,height:850});await panel.screenshot();await panel.screenshot({path:'/tmp/inscribo-first-save.png'});
  await panel.getByRole('button',{name:'Close comments',exact:true}).click();await panel.locator('#page-comments').waitFor({state:'hidden'});assert.equal(dialogs,0);
  await capture();await input.waitFor();await input.press('End');await input.press('ControlOrMeta+End');await input.pressSequentially('Keep the title');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'Comment fixture  Keep the title');
  await page.evaluate(()=>document.title='Changed page title');await capture();
  await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='Comment fixture\nKeep the title');
  await capture('#second');await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='Changed page title\n');
  await input.pressSequentially('Replaced title');assert.equal(await input.inputValue(),'Replaced title');assert.equal(dialogs,0);
});

test('First save chooses only when same-named folders are ambiguous, then continues saving the draft', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  const folders=await panel.evaluate(async()=>[await chrome.bookmarks.create({parentId:'1',title:'inscribo'}),await chrome.bookmarks.create({parentId:'2',title:'inscribo'})]);
  await capture();await panel.getByLabel('Comment',{exact:true}).fill('Choose my folder');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByLabel('Choose an existing inscribo folder').waitFor();assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,undefined);
  await panel.getByLabel('Choose an existing inscribo folder').selectOption(folders[1].id);
  await panel.getByRole('button',{name:'Use this folder',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].parentId,folders[1].id);
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.getChildren(id),folders[0].id)).length,0);
});

test('Automatic adoption reports existing bookmarks and never overwrites a matching note without reopening it', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);const url=await capture();
  const existing=await panel.evaluate(async url=>{
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    await chrome.bookmarks.create({parentId:folder.id,title:'Normal bookmark',url:'https://example.test/'});
    return chrome.bookmarks.create({parentId:folder.id,title:'Existing note',url});
  },url);
  await panel.getByLabel('Comment',{exact:true}).fill('Do not overwrite the unseen note');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'another window'}).waitFor();
  await panel.getByRole('status').filter({hasText:'Using an existing folder. Existing bookmarks: 2'}).waitFor();
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'Existing note');
  assert.equal(await panel.getByLabel('Comment',{exact:true}).inputValue(),'Do not overwrite the unseen note');
});

test('Moving a note into nested folders keeps it visible and editable in place', {timeout:30000}, async t=>{
  const {panel,page,capture}=await setup(t);await capture();await panel.getByLabel('Comment',{exact:true}).fill('Nested note');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const note=(await storedBookmarks(panel))[0];
  const target=await panel.evaluate(async note=>{
    const domain=await chrome.bookmarks.create({parentId:note.parentId,title:'script.google.com'});
    const articles=await chrome.bookmarks.create({parentId:domain.id,title:'Articles'});
    await chrome.bookmarks.move(note.id,{parentId:articles.id});return articles.id;
  },note);
  await page.getByRole('button',{name:'Show comment',exact:true}).waitFor();assert.equal(await panel.locator('.comment-row').count(),1);
  await panel.getByLabel('Comment',{exact:true}).fill('Edited in the nested folder');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const updated=(await storedBookmarks(panel))[0];assert.equal(updated.parentId,target);assert.equal(updated.id,note.id);
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Show comment',exact:true}).waitFor({state:'detached'});
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.getChildren(id),target)).length,0);
});

test('Cancelling a draft during folder selection allows connecting the folder without saving that draft', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  await panel.evaluate(async()=>{await chrome.bookmarks.create({parentId:'1',title:'inscribo'});await chrome.bookmarks.create({parentId:'2',title:'inscribo'});});
  await capture();await panel.getByLabel('Comment',{exact:true}).fill('Discard this draft');
  await panel.getByRole('button',{name:'Save comment',exact:true}).click();await panel.getByLabel('Choose an existing inscribo folder').waitFor();
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Cancel',exact:true}).click();
  await panel.getByRole('button',{name:'Use this folder',exact:true}).click();
  await panel.getByText('Comments are bookmark titles. Line breaks use two spaces.',{exact:true}).waitFor();
  assert.equal((await storedBookmarks(panel)).length,0);
  assert.equal(await panel.locator('#comment-body').count(),0);
});
