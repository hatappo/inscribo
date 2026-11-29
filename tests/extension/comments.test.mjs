import {chooseLanguage} from './language-picker.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const output = path.resolve('extension/.output/chrome-mv3');
const fixtureUrl = 'https://reading.example.test/comments-fixture';
async function setup(t, locale = 'en-US', configured = true, traceActionMenu = false, sampleRepository = false) {
  const profile = mkdtempSync(path.join(tmpdir(), 'inscribo-comments-'));
  // Grant bookmarks in an isolated fixture build; production keeps the permission optional.
  const fixtureOutput = path.join(profile, 'extension'); cpSync(output, fixtureOutput, {recursive:true});
  const manifestPath = path.join(fixtureOutput, 'manifest.json'), manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.permissions.push('bookmarks'); manifest.optional_permissions = manifest.optional_permissions.filter(value=>value!=='bookmarks');
  if (sampleRepository) manifest.homepage_url='https://github.com/example/inscribo'; else delete manifest.homepage_url;
  writeFileSync(manifestPath, JSON.stringify(manifest));
  if (traceActionMenu) {
    // Headless Chrome has no native toolbar menu. Trace real menu API calls and
    // invoke its registered click handlers only inside this isolated test build.
    const backgroundPath=path.join(fixtureOutput,manifest.background.service_worker);
    const instrumentation=`(() => {
      globalThis.testActionMenus={};globalThis.testMenuCreates=[];globalThis.testMenuClicks=[];
      const create=chrome.contextMenus.create.bind(chrome.contextMenus);
      const update=chrome.contextMenus.update.bind(chrome.contextMenus);
      const addListener=chrome.contextMenus.onClicked.addListener.bind(chrome.contextMenus.onClicked);
      chrome.contextMenus.create=(properties,callback)=>create(properties,()=>{
        if(!chrome.runtime.lastError && properties.contexts?.includes('action')) {
          globalThis.testActionMenus[properties.id]={...properties};globalThis.testMenuCreates.push(properties.id);
        }
        callback?.();
      });
      chrome.contextMenus.update=async(id,properties)=>{
        const result=await update(id,properties);
        if(properties.contexts?.includes('action') || globalThis.testActionMenus[id]) {
          globalThis.testActionMenus[id]={...globalThis.testActionMenus[id],...properties};
        }
        return result;
      };
      chrome.contextMenus.onClicked.addListener=listener=>{globalThis.testMenuClicks.push(listener);addListener(listener);};
    })();
`;
    writeFileSync(backgroundPath,instrumentation+readFileSync(backgroundPath,'utf8'));
  }

  const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 800, height: 800 }, locale, args: ['--disable-extensions-except=' + fixtureOutput, '--load-extension=' + fixtureOutput] });
  t.after(async () => { await context.close(); rmSync(profile, { recursive: true, force: true }); });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  await worker.evaluate(languagePreference => chrome.storage.local.set({languagePreference}), locale.startsWith('ja') ? 'ja' : 'en');
  await context.route('https://reading.example.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><title>Comment fixture</title><style>body{font:18px/1.8 Georgia,serif;margin:80px;max-width:600px}p{margin:32px 0} .hide{display:none}</style></head><body><h1>A little room for ideas</h1><p>Make space for <strong id="quote">a thoughtful comment</strong> alongside your reading.</p><p id="multiline">A short <em>quotation</em><br>across lines.</p><p id="second">日本語の文章にもノートを残せます。</p><p class="hide">Hidden text should not be included.</p><textarea>Private editing text</textarea><div style="height:1000px"></div></body></html>` }));
  const page = await context.newPage(); await page.goto(fixtureUrl);
  const panel = await context.newPage(); await panel.goto('chrome-extension://' + id + '/sidepanel.html');
  if (configured) assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'setup-storage'}))).ok,true);
  page.setDefaultTimeout(7000); panel.setDefaultTimeout(7000);
  // Exercise the production packaged content script on an already permitted host.
  // Native context-menu clicks / activeTab grants remain a manual Chrome smoke check.
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({})).find(tab => tab.url?.includes('comments-fixture')).id);
  const inject = () => worker.evaluate(async tabId => chrome.scripting.executeScript({ target: { tabId }, files: ['content-scripts/comments.js'] }), tabId);
  await inject();
  async function capture(selector = '#quote') {
    await page.locator(selector).evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); });
    const result = await worker.evaluate(async tabId => chrome.tabs.sendMessage(tabId, { type: 'inscribo:comments-capture' }), tabId);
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
  await panel.locator('#privacy-toggle').click();
  assert.equal(await panel.locator('.comment-display-control').isVisible(),false);
  assert.equal(await panel.getByRole('alert').count(),0);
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

test('Migration automatically adopts a single existing folder and preserves unrelated bookmarks', {timeout:40000}, async t=>{
  const {panel,page,worker,capture}=await setup(t,'ja-JP',false);
  const existing=await worker.evaluate(async()=>{
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    await chrome.bookmarks.create({parentId:folder.id,title:'An ordinary bookmark',url:'https://example.test/'});
    return folder;
  });
  const url=await capture();
  await panel.evaluate(url=>chrome.storage.local.set({['page-comment:'+url]:{url,comment:'以前のメモ\n次の行',updatedAt:'2026-11-28T00:00:00.000Z'}}),url);
  await panel.getByRole('button',{name:'以前のノートを移行',exact:true}).click();
  assert.equal(await panel.locator('#comment-folder').count(),0);
  await panel.setViewportSize({width:360,height:850});
  await panel.getByRole('button',{name:'Inscribo の設定',exact:true}).click();
  await panel.getByText('ノート本文はブックマーク名になります。').waitFor();
  await panel.getByRole('button',{name:'設定を閉じる',exact:true}).click();
  await panel.waitForFunction(async()=>!Object.keys(await chrome.storage.local.get(null)).some(key=>key.startsWith('page-comment:')));
  const saved=await storedBookmarks(panel);assert.equal(saved.length,2);assert.equal(saved.find(node=>node.url===url).title,'以前のメモ  次の行');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,existing.id);
  await page.getByRole('button',{name:'ノートを表示',exact:true}).waitFor();
  await panel.getByRole('button',{name:'一覧に戻る',exact:true}).click();
  await panel.locator('.comment-row').first().click();
  assert.equal(await panel.getByLabel('ノート',{exact:true}).inputValue(),'以前のメモ\n次の行');
  await panel.screenshot({path:'/tmp/inscribo-ready-ja.png'});
});

test('Denied bookmark setup preserves drafts and local data without creating bookmarks', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  await capture();await panel.getByLabel('Note',{exact:true}).fill('Unsaved but retained');
  await panel.evaluate(()=>{chrome.permissions.request=async()=>false;});
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'Bookmark access was not granted.'}).waitFor();
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Unsaved but retained');
  assert.equal(await panel.getByRole('button',{name:'Save note',exact:true}).isDisabled(),true);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,undefined);
  assert.equal((await panel.evaluate(()=>chrome.bookmarks.search({title:'inscribo'}))).length,0);
});

test('Native bookmark changes update annotations; moving notes out and deleting folders clear them safely', {timeout:40000}, async t=>{
  const {panel,page,capture}=await setup(t);await capture();
  await panel.getByLabel('Note',{exact:true}).fill('Original');await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await selectMode(panel,'expanded');
  const body=page.locator('[data-inscribo-comments] .body');await body.waitFor();
  const record=(await storedBookmarks(panel))[0];
  await panel.evaluate(async id=>{await chrome.bookmarks.update(id,{title:'Edited in Chrome  Next line'});},record.id);
  await page.waitForFunction(()=>document.querySelector('div[data-inscribo-comments]')?.shadowRoot.querySelector('.body')?.textContent==='Edited in Chrome\nNext line');
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Original','The editor keeps its original revision and does not silently overwrite a draft');
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.locator('.comment-preview').filter({hasText:'Edited in Chrome'}).waitFor();
  const folderId=await panel.evaluate(async()=>{const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;await chrome.bookmarks.update(id,{title:'Renamed notes'});await chrome.bookmarks.move(id,{parentId:'1'});return id;});
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await panel.getByText('Renamed notes',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Close settings',exact:true}).click();
  await panel.evaluate(id=>chrome.bookmarks.move(id,{parentId:'2'}),record.id);
  await page.getByRole('button',{name:'Show note',exact:true}).waitFor({state:'detached'});
  await panel.getByText('No notes yet.',{exact:true}).waitFor();
  await panel.evaluate(id=>chrome.bookmarks.remove(id),folderId);
  await panel.getByText('The note folder is missing. Choose a folder again.',{exact:true}).waitFor();
  assert.equal((await panel.evaluate(()=>chrome.bookmarks.search({title:'inscribo'}))).length,0,'No implicit replacement folder');
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),record.id))[0].title,'Edited in Chrome  Next line');
});

test('Untrusted page contexts cannot select folders or migrate notes', {timeout:30000}, async t=>{
  const {worker,tabId}=await setup(t);
  for(const operation of ['setup-storage','initialize-storage','migrate','save','delete','refresh']) {
    const result=await worker.evaluate(({tabId,operation})=>chrome.scripting.executeScript({target:{tabId},func:operation=>chrome.runtime.sendMessage({type:'inscribo:comments',operation}),args:[operation]}),{tabId,operation});
    assert.equal(result[0].result.ok,false);assert.equal(result[0].result.error,'Comment access denied.');
  }
});

test('First-time setup preserves the draft and stores multiline text in real Chrome bookmark titles', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);const url=await capture();
  await panel.getByLabel('Note',{exact:true}).fill('My first note\n日本語のメモ');
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.waitForFunction(async()=>(await chrome.runtime.sendMessage({type:'inscribo:comments',operation:'list'})).storage.state==='ready');
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'My first note\n日本語のメモ');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const node=(await storedBookmarks(panel))[0];assert.equal(node.url,url);assert.equal(node.title,'My first note  日本語のメモ');
  await panel.reload();await panel.getByLabel('Note',{exact:true}).waitFor();
  await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='My first note\n日本語のメモ');
  await panel.getByLabel('Note',{exact:true}).fill('x'.repeat(9998)+'\nZ');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'x'.repeat(9998)+'  Z');
});

test('A conflicting existing bookmark retains old comments and offers export rather than overwriting', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);const url=await capture();
  const existing=await panel.evaluate(async url=>{
    await chrome.storage.local.set({['page-comment:'+url]:{url,comment:'Original local note',updatedAt:'2026-11-28T00:00:00.000Z'}});
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    return chrome.bookmarks.create({parentId:folder.id,url,title:'Existing bookmark note'});
  },url);
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'An existing bookmark conflicts'}).waitFor();
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'Existing bookmark note');
  assert.equal((await panel.evaluate(url=>chrome.storage.local.get('page-comment:'+url),url))['page-comment:'+url].comment,'Original local note');
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await panel.getByRole('button',{name:'Export previous notes',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Close settings',exact:true}).click();
  await panel.getByRole('button',{name:'Retry migration',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'An existing bookmark conflicts'}).waitFor();
  assert.equal((await storedBookmarks(panel)).length,1);
});

test('New notes select the page title and newline without marking the untouched draft dirty', {timeout:30000}, async t=>{
  const {panel,page,capture}=await setup(t,'en-US',false);
  let dialogs=0;panel.on('dialog',async dialog=>{dialogs++;await dialog.dismiss();});
  await capture();const input=panel.getByLabel('Note',{exact:true});
  await panel.waitForFunction(()=>{const el=document.querySelector('#comment-body');return el?.value==='Comment fixture\n' && el===document.activeElement && el.selectionStart===0 && el.selectionEnd===el.value.length;});
  await panel.setViewportSize({width:360,height:850});await panel.screenshot();await panel.screenshot({path:'/tmp/inscribo-first-save.png'});
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();await panel.locator('#comment-body').waitFor({state:'hidden'});assert.equal(dialogs,0);
  await capture();await input.waitFor();await input.press('End');await input.press('ControlOrMeta+End');await input.pressSequentially('Keep the title');
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'Comment fixture  Keep the title');
  await page.evaluate(()=>document.title='Changed page title');await capture();
  await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='Comment fixture\nKeep the title');
  await capture('#second');await panel.waitForFunction(()=>document.querySelector('#comment-body')?.value==='Changed page title\n');
  await input.pressSequentially('Replaced title');assert.equal(await input.inputValue(),'Replaced title');assert.equal(dialogs,0);
});

test('Initialization asks only for ambiguous folders and preserves the unsaved draft', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  const folders=await panel.evaluate(async()=>[await chrome.bookmarks.create({parentId:'1',title:'inscribo'}),await chrome.bookmarks.create({parentId:'2',title:'inscribo'})]);
  await capture();await panel.getByLabel('Note',{exact:true}).fill('Choose my folder');
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.getByLabel('Choose an existing inscribo folder').waitFor();assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentBookmarkFolderId'))).commentBookmarkFolderId,undefined);
  await panel.getByLabel('Choose an existing inscribo folder').selectOption(folders[1].id);
  await panel.getByRole('button',{name:'Use this folder',exact:true}).click();
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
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
  await panel.getByLabel('Note',{exact:true}).fill('Do not overwrite the unseen note');
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'another window'}).waitFor();
  await panel.locator('[data-scope=toast][data-part=root]').filter({hasText:'Using the existing note folder.'}).waitFor();
  assert.equal(await panel.locator('.comment-storage [role=status]').count(),0);
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'Existing note');
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Do not overwrite the unseen note');
});

test('Moving a note into nested folders keeps it visible and editable in place', {timeout:30000}, async t=>{
  const {panel,page,capture}=await setup(t);await capture();await panel.getByLabel('Note',{exact:true}).fill('Nested note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const note=(await storedBookmarks(panel))[0];
  const target=await panel.evaluate(async note=>{
    const domain=await chrome.bookmarks.create({parentId:note.parentId,title:'reading.example.test'});
    const articles=await chrome.bookmarks.create({parentId:domain.id,title:'Articles'});
    await chrome.bookmarks.move(note.id,{parentId:articles.id});return articles.id;
  },note);
  await page.getByRole('button',{name:'Show note',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.locator('.comment-row').waitFor();assert.equal(await panel.locator('.comment-row').count(),1);
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').waitFor();
  await panel.getByLabel('Note',{exact:true}).fill('Edited in the nested folder');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const updated=(await storedBookmarks(panel))[0];assert.equal(updated.parentId,target);assert.equal(updated.id,note.id);
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Show note',exact:true}).waitFor({state:'detached'});
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.getChildren(id),target)).length,0);
});

test('Cancelling a draft during folder selection allows connecting the folder without saving that draft', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t,'en-US',false);
  await panel.evaluate(async()=>{await chrome.bookmarks.create({parentId:'1',title:'inscribo'});await chrome.bookmarks.create({parentId:'2',title:'inscribo'});});
  await capture();await panel.getByLabel('Note',{exact:true}).fill('Discard this draft');
  await panel.getByRole('button',{name:'Initialize Inscribo',exact:true}).click();await panel.getByLabel('Choose an existing inscribo folder').waitFor();
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.getByRole('button',{name:'Use this folder',exact:true}).click();
  await panel.waitForFunction(async()=>(await chrome.runtime.sendMessage({type:'inscribo:comments',operation:'list'})).storage.state==='ready');
  assert.equal((await storedBookmarks(panel)).length,0);
  assert.equal(await panel.locator('#comment-body').count(),0);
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
  await bubble.waitFor({state:'visible'});
  assert.ok(await bubble.isVisible());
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


test('List scope follows the active page; exports and folder access live only in settings', {timeout:40000}, async t => {
  const {panel,worker,page,tabId}=await setup(t);
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    for(const [url,title] of [
      ['https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment','This page'],
      ['https://reading.example.test/another#:~:text=quote','Same domain'],
      ['https://different.example.test/elsewhere#:~:text=quote','Another domain'],
    ]) await chrome.bookmarks.create({parentId,url,title});
  });
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===3);
  assert.equal(await panel.getByRole('heading',{name:'Notes',exact:true}).count(),0);
  assert.equal(await panel.locator('.empty-notes').getByText('Select text on a page, then right-click to add a note.',{exact:true}).count(),0);
  assert.equal(await panel.getByRole('button',{name:'Export',exact:true}).count(),0);
  assert.equal(await panel.locator('.folder-link').count(),0);
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.locator('#note-scope-page').click();
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===1);
  assert.match(await panel.locator('.comment-list').innerText(),/This page/);
  await page.goto('https://reading.example.test/no-notes');
  await panel.locator('#note-scope-page').click();
  await panel.getByText('No notes on this page.',{exact:true}).waitFor();
  await panel.locator('.empty-notes').waitFor();
  assert.equal(await panel.locator('#note-search').count(),0);
  assert.equal(await panel.getByRole('heading',{name:'Notes',exact:true}).count(),0);
  await panel.locator('#note-scope-all').click();
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===3);
  await panel.locator('#note-scope-page').click();
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await panel.locator('#settings .folder-link').waitFor();
  const download=panel.waitForEvent('download');
  await panel.getByRole('button',{name:'Export',exact:true}).click();
  const file=await download;
  assert.equal(file.suggestedFilename(),'inscribo-bookmarks.html');
  const exported=readFileSync(await file.path(),'utf8');
  assert.equal((exported.match(/<A HREF=/g)??[]).length,3,'Export includes every note, independent of list scope');
  await panel.setViewportSize({width:360,height:820});
  await panel.screenshot({path:'/tmp/inscribo-note-settings.png'});
  await panel.getByRole('button',{name:'Close settings',exact:true}).click();
  await panel.screenshot({path:'/tmp/inscribo-scoped-list.png'});
});

test('Opening a saved note reveals only that note after hidden mode and consumes the intent', {timeout:40000}, async t => {
  const {panel,context,worker,page}=await setup(t);
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment',title:'Requested note'});
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=Japanese',title:'Missing anchor'});
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=A%20short%20quotation',title:'Other note'});
  });
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===3);
  await selectMode(panel,'hidden');
  await panel.evaluate(()=>chrome.storage.local.remove('tutorialVisibilityChanged'));
  const opened=context.waitForEvent('page');
  await panel.locator('.comment-list li').filter({hasText:'Requested note'}).getByRole('link',{name:'Open note on page',exact:true}).click();
  const target=await opened;
  await target.waitForURL('https://reading.example.test/comments-fixture*');
  await target.locator('.bubble').filter({hasText:'Requested note'}).waitFor();
  assert.equal(await target.locator('.bubble:visible').count(),1);
  assert.equal(await target.locator('.bubble').filter({hasText:'Other note'}).isVisible(),false);
  assert.equal(await panel.getByRole('radio',{name:'Show note markers',exact:true}).isChecked(),true);
  assert.match(target.url(),/#:~:text=a%20thoughtful%20comment$/);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialVisibilityChanged'))).tutorialVisibilityChanged,undefined);
  await panel.waitForFunction(async()=>Object.keys(await chrome.storage.session.get(null)).every(key=>!key.startsWith('open-note:')));
  await target.mouse.move(10,10);assert.ok(await target.locator('.bubble').filter({hasText:'Requested note'}).isVisible());
  await target.reload();
  await target.getByRole('button',{name:'Show note',exact:true}).first().waitFor();
  assert.equal(await target.locator('.bubble:visible').count(),0,'Ordinary reload does not reopen consumed navigation intent');
  const before=(await worker.evaluate(()=>chrome.tabs.query({}))).length;
  const denied=await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'open',url:'https://unrelated.test/#:~:text=not-saved'}));
  assert.equal(denied.ok,false);assert.equal((await worker.evaluate(()=>chrome.tabs.query({}))).length,before);
  // A content script cannot open tabs through the panel-only operation.
  const id=await worker.evaluate(async()=> (await chrome.tabs.query({})).find(tab=>tab.url?.includes('comments-fixture')).id);
  const [result]=await worker.evaluate(id=>chrome.scripting.executeScript({target:{tabId:id},func:()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'open',url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment'})}),id);
  assert.equal(result.result.ok,false);
  assert.equal(await page.locator('.bubble:visible').count(),0,'The previously open page stays in marker mode');
});


test('Manual bookmark refresh rereads data, updates page annotations and preserves the editor draft', {timeout:40000}, async t=>{
  const {panel,page,worker,capture}=await setup(t);
  await capture();await panel.getByLabel('Note',{exact:true}).fill('Saved note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal(await panel.locator('.permission-help').count(),0);
  await selectMode(panel,'expanded');
  await page.locator('.body').filter({hasText:'Saved note'}).waitFor();
  await panel.getByLabel('Note',{exact:true}).fill('Unsaved draft');
  const [node]=await storedBookmarks(panel);
  // Freeze read results to simulate stale display data while native bookmarks change.
  await worker.evaluate(async()=>{
    const original=chrome.bookmarks.getSubTree.bind(chrome.bookmarks);
    const {commentBookmarkFolderId:id}=await chrome.storage.local.get('commentBookmarkFolderId');
    const previous=await original(id);
    globalThis.testFreshReads=false;globalThis.testReadCount=0;
    chrome.bookmarks.getSubTree=async id=>{globalThis.testReadCount++;return globalThis.testFreshReads?original(id):previous;};
  });
  await panel.evaluate(id=>chrome.bookmarks.update(id,{title:'Native update'}),node.id);
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  const before=await worker.evaluate(()=>{globalThis.testFreshReads=true;return globalThis.testReadCount;});
  await panel.getByRole('button',{name:'Refresh',exact:true}).click();
  await panel.locator('[data-scope=toast][data-part=root]').filter({hasText:'Notes refreshed.'}).waitFor();
  assert.ok(await worker.evaluate(()=>globalThis.testReadCount)>before);
  await page.locator('.body').filter({hasText:'Native update'}).waitFor();
  await panel.getByRole('button',{name:'Close settings',exact:true}).click();
  assert.equal(await panel.locator('.comment-list').count(),0);
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Unsaved draft');
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await panel.evaluate(()=>{const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=message=>message.operation==='refresh'?Promise.resolve({ok:false}):send(message);});
  await panel.getByRole('button',{name:'Refresh',exact:true}).click();
  await panel.getByRole('alert').filter({hasText:'Could not refresh notes'}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Refresh',exact:true}).isDisabled(),false);
});


test('Favicons use Chrome resources without note fragments or extension image storage, and fail gracefully', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t);
  const requests=[];panel.on('request',request=>requests.push(request.url()));
  const url=await capture();
  await panel.getByLabel('Note',{exact:true}).fill('A note with a favicon');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const detailSource=await panel.locator('.comment-page .favicon img').getAttribute('src');
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  const image=panel.locator('.comment-row .favicon img');await image.waitFor();
  await image.evaluate(img=>img.decode());
  const src=new URL(await image.getAttribute('src'));
  assert.equal(src.protocol,'chrome-extension:');assert.equal(src.host,new URL(panel.url()).host);
  assert.equal(src.pathname,'/_favicon/');assert.equal(src.searchParams.get('pageUrl'),fixtureUrl);
  assert.equal(src.searchParams.get('size'),'32');assert.equal(src.href.includes('thoughtful'),false);
  assert.equal(await image.evaluate(img=>img.getBoundingClientRect().width),16);
  assert.equal(detailSource,src.href);
  assert.ok(requests.some(request=>request.includes('/_favicon/')));
  assert.ok(!requests.some(request=>/^https?:/.test(request)));
  const stored=await panel.evaluate(()=>chrome.storage.local.get(null));
  assert.equal(Object.keys(stored).some(key=>/favicon|image/i.test(key)),false);
  assert.equal((await storedBookmarks(panel))[0].url,url);
  await image.evaluate(img=>img.dispatchEvent(new Event('error')));
  await panel.locator('.comment-row .favicon svg').waitFor();
  assert.equal(await panel.locator('.comment-row .favicon').evaluate(el=>el.getBoundingClientRect().width),16);
  assert.match(await panel.locator('.comment-preview').innerText(),/A note with a favicon/);
});

test('Empty scopes hide search and show a modest empty state; a populated scope restores search', {timeout:30000}, async t=>{
  const {panel}=await setup(t);
  for(const scope of ['all','page']) {
    await panel.locator('#note-scope-'+scope).click();
    await panel.locator('.empty-notes').waitFor();
  assert.equal(await panel.locator('#note-search').count(),0);
    assert.equal(await panel.getByRole('heading',{name:'Notes',exact:true}).count(),0);
  }
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId,url:'https://other.test/#:~:text=quote',title:'Other domain'});
  });
  await panel.locator('#note-scope-all').click();
  await panel.locator('.comment-row').waitFor();assert.equal(await panel.locator('.empty-notes').count(),0);
  for(const scope of ['page']) {
    await panel.locator('#note-scope-'+scope).click();await panel.locator('.empty-notes').waitFor();
  }
});

test('Custom icons resize locally, retain transparency, update CSP-restricted pages and reset without changing notes', {timeout:45000}, async t=>{
  const {panel,page,context,capture,inject}=await setup(t);
  const requests=[];panel.on('request',request=>requests.push(request.url()));
  await capture();await panel.locator('#comment-body').fill('Keep my note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const original=await storedBookmarks(panel);
  await context.route(fixtureUrl,route=>route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"default-src 'none'; img-src 'none'; style-src 'unsafe-inline'"},body:'<!doctype html><style>body{margin:80px}</style><p>a thoughtful comment</p>'}));
  await page.reload();await inject();await page.locator('.marker svg').waitFor();
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  const file=panel.locator('#marker-image-file');
  const png=await panel.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(0,0,512,256);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await file.setInputFiles({name:'icon.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await panel.locator('.marker-preview img').waitFor();await page.locator('.marker canvas').waitFor();
  const value=await panel.evaluate(async()=> (await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage);
  assert.match(value,/^data:image\/png;base64,/);assert.ok(value.length<137000);
  const pixels=await page.locator('.marker canvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d');return {width:canvas.width,height:canvas.height,edge:[...ctx.getImageData(64,0,1,1).data],middle:[...ctx.getImageData(64,64,1,1).data]};
  });
  assert.deepEqual(pixels,{width:128,height:128,edge:[0,0,0,0],middle:[255,0,0,255]});
  assert.ok(!requests.some(url=>/^https?:/.test(url)));
  // Unsupported and oversized inputs keep the last valid icon.
  for(const fixture of [
    {name:'bad.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')},
    {name:'huge.png',mimeType:'image/png',buffer:Buffer.alloc(5*1024*1024+1)},
  ]) {
    await file.setInputFiles(fixture);await panel.getByRole('alert').waitFor();
    assert.equal(await panel.evaluate(async()=> (await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage),value);
  }
  // Exercise native decoding of the other accepted formats as well as PNG.
  let previous=value;
  for(const type of ['image/jpeg','image/webp']) {
    const encoded=await panel.evaluate(type=>{
      const canvas=document.createElement('canvas');canvas.width=40;canvas.height=80;
      const ctx=canvas.getContext('2d');ctx.fillStyle=type==='image/jpeg'?'#00ff00':'#0000ff';ctx.fillRect(0,0,40,80);
      return canvas.toDataURL(type).split(',')[1];
    },type);
    await file.setInputFiles({name:'icon.'+type.split('/')[1],mimeType:type,buffer:Buffer.from(encoded,'base64')});
    await panel.waitForFunction(async previous=>(await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage!==previous,previous);
    previous=await panel.evaluate(async()=>(await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage);
    assert.match(previous,/^data:image\/png;base64,/);
    await panel.locator('.marker-preview img').evaluate(img=>img.decode());
    assert.equal(await panel.locator('.marker-preview img').evaluate(img=>img.naturalWidth),128);
  }
  await panel.setViewportSize({width:360,height:840});await panel.screenshot({path:'/tmp/inscribo-custom-icon.png'});
  await panel.getByRole('button',{name:'Restore default icon',exact:true}).click();
  await page.locator('.marker svg').waitFor();assert.equal(await page.locator('.marker canvas').count(),0);
  assert.equal(await panel.evaluate(async()=> (await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage),undefined);
  assert.deepEqual(await storedBookmarks(panel),original);
});

test('All reserves the same context-line space as This page', {timeout:30000}, async t=>{
  const {panel,worker,tabId}=await setup(t);
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.locator('.empty-notes').waitFor();
  await panel.locator('.comment-storage').waitFor({state:'detached'});
  const positions=[];
  for(const scope of ['all','page']) {
    await panel.locator('#note-scope-'+scope).click();
    await panel.locator('.empty-notes').waitFor();
    const context=panel.locator('.scope-context');assert.ok((await context.innerText()).length>0);
    if(scope==='all') assert.equal(await context.innerText(),'Notes from all pages');
    else await panel.waitForFunction(()=>document.querySelector('.scope-context')?.textContent.includes('reading.example.test'));
    positions.push(await panel.locator('.empty-notes').evaluate(el=>el.getBoundingClientRect().top));
  }
  assert.ok(Math.max(...positions)-Math.min(...positions)<1,positions.join(', '));
});

test('Language changes reach existing page annotations and context menus without changing note text', {timeout:45000},async t=>{
  const {panel,page,worker,capture}=await setup(t);
  await capture();await panel.locator('#comment-body').fill('Original note remains unchanged');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await selectMode(panel,'expanded');await page.locator('.bubble').waitFor();
  await worker.evaluate(()=>{
    globalThis.testMenuTitles=[];const create=chrome.contextMenus.create.bind(chrome.contextMenus);
    chrome.contextMenus.create=(properties,...args)=>{globalThis.testMenuTitles.push(properties.title);return create(properties,...args);};
  });
  await panel.locator('#settings-toggle').click();
  for(const [language,edit,marker,menu] of [
    ['es','Editar','Mostrar nota','Añadir nota'],
    ['zh','编辑','显示笔记','添加笔记'],
    ['la','Emenda','Monstra notam','Adde notam'],
  ]) {
    await chooseLanguage(panel,language);
    await page.getByRole('button',{name:edit,exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:marker,exact:true}).count(),1);
    assert.equal(await page.locator('div[data-inscribo-comments]').getAttribute('lang'),language);
    assert.equal(await page.locator('.body').innerText(),'Original note remains unchanged');
    assert.ok((await worker.evaluate(()=>globalThis.testMenuTitles)).includes(menu));
  }
  assert.equal((await storedBookmarks(panel))[0].title,'Original note remains unchanged');
});

test('Note details replace the list; Back preserves scope and protects unsaved edits', {timeout:45000},async t=>{
  const {panel,page,worker,tabId,capture}=await setup(t);
  await capture();await panel.locator('#comment-body').fill('Saved original');
  assert.equal(await panel.locator('.comment-list').count(),0);
  assert.equal(await panel.locator('.scope-control').count(),0);
  assert.equal(await panel.getByRole('button',{name:'Cancel',exact:true}).count(),1);
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();await panel.locator('.comment-row').waitFor();
  assert.equal(await panel.locator('#comment-body').count(),0);
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.locator('#note-scope-page').click();await panel.locator('.comment-row').waitFor();
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').fill('Unsaved change');
  panel.once('dialog',dialog=>dialog.dismiss());await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  assert.equal(await panel.locator('#comment-body').inputValue(),'Unsaved change');assert.equal(await panel.locator('.comment-list').count(),0);
  await panel.setViewportSize({width:360,height:850});await panel.screenshot({path:'/tmp/inscribo-note-details.png'});
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.locator('.comment-row').waitFor();assert.equal(await panel.getByRole('radio',{name:'This page',exact:true}).isChecked(),true);
  assert.equal(await panel.locator('.comment-row').evaluate(el=>el===document.activeElement),true);
  assert.equal((await storedBookmarks(panel))[0].title,'Saved original');
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').waitFor();
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Delete',exact:true}).click();
  await panel.locator('.empty-notes').waitFor();assert.equal(await panel.locator('#comment-body').count(),0);
  assert.equal((await storedBookmarks(panel)).length,0);await page.bringToFront();
});

test('Search filters loaded notes without bookmark calls and survives scopes and detail navigation', {timeout:45000},async t=>{
  const {panel,worker,tabId}=await setup(t);
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    for(const [url,title] of [
      ['https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment','ＡＢＣ 設計'],
      ['https://reading.example.test/another#:~:text=Quote%20only','abc elsewhere'],
      ['https://different.example.test/#:~:text=Third%20quote','ABC remote'],
    ]) await chrome.bookmarks.create({parentId,url,title});
  });
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===3);
  // Let the debounced bookmark-change reconciliation finish before measuring typing.
  await panel.waitForTimeout(250);
  await worker.evaluate(()=>{
    const read=chrome.bookmarks.getSubTree.bind(chrome.bookmarks);globalThis.searchReadCount=0;
    chrome.bookmarks.getSubTree=(...args)=>{globalThis.searchReadCount++;return read(...args);};
  });
  const settingsBefore=await panel.evaluate(()=>chrome.storage.local.get(null));
  const search=panel.getByRole('combobox',{name:'Search notes',exact:true});
  assert.equal(await search.getAttribute('placeholder'),null);
  const placeholder=panel.locator('.search-placeholder');
  assert.equal(await placeholder.getAttribute('aria-hidden'),'true');
  assert.equal(await placeholder.locator('svg').count(),1);
  const iconBox=await placeholder.boundingBox();
  await panel.mouse.click(iconBox.x+iconBox.width/2,iconBox.y+iconBox.height/2);
  assert.equal(await search.evaluate(el=>el===document.activeElement),true);

  await search.fill('ａｂｃ　THOUGHT');
  assert.equal(await placeholder.count(),0);
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='1 / 3');
  assert.match(await panel.locator('.comment-preview').innerText(),/設計/);
  await search.fill('Quote only');await panel.locator('.comment-preview').filter({hasText:'abc elsewhere'}).waitFor();
  await search.fill('different.example');await panel.locator('.comment-preview').filter({hasText:'ABC remote'}).waitFor();
  await search.fill('nonexistent');await panel.getByText('No matching notes.',{exact:true}).waitFor();
  assert.equal(await panel.locator('.empty-notes').getByText('Select text on a page, then right-click to add a note.',{exact:true}).count(),0);
  await panel.getByRole('button',{name:'Clear search',exact:true}).click();
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===3);
  assert.equal(await search.inputValue(),'');assert.equal(await search.evaluate(el=>el===document.activeElement),true);
  await placeholder.waitFor();
  await panel.screenshot({path:'/tmp/inscribo-search-placeholder-icon.png'});
  assert.equal(await worker.evaluate(()=>globalThis.searchReadCount),0);
  assert.deepEqual(await panel.evaluate(()=>chrome.storage.local.get(null)),settingsBefore);
  await search.fill('abc');
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  assert.equal(await search.inputValue(),'abc');
  await panel.locator('#note-scope-page').click();await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='1 / 1');
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').waitFor();assert.equal(await search.count(),0);
  await panel.locator('#comment-body').fill('Updated without the search word');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();await search.waitFor();
  assert.equal(await search.inputValue(),'abc');await panel.getByText('No matching notes.',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('radio',{name:'This page',exact:true}).isChecked(),true);
  await panel.locator('#note-scope-all').click();await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='2 / 3');
  await panel.setViewportSize({width:320,height:850});
  await panel.locator('.scope-control').evaluate(async el=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{})));});
  await panel.screenshot({path:'/tmp/inscribo-note-search.png'});
  assert.equal(await panel.locator('#page-comments').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await panel.reload();await panel.getByRole('combobox',{name:'Search notes',exact:true}).waitFor();
  assert.equal(await search.inputValue(),'');
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='3 / 3');
});

test('Search waits for IME confirmation and localizes no-results without initial-use guidance', {timeout:30000},async t=>{
  const {panel}=await setup(t,'ja-JP');
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment',title:'会議のメモ'});
  });
  await panel.locator('.comment-row').waitFor();
  const search=panel.getByRole('combobox',{name:'ノートを検索',exact:true});
  await search.evaluate(input=>{
    input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));input.value='変換中';
    input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  assert.equal(await panel.locator('.comment-row').count(),1);
  await search.evaluate(input=>input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await panel.getByText('一致するノートはありません。',{exact:true}).waitFor();
  assert.equal(await panel.locator('.empty-notes p').count(),1);
  await panel.getByRole('button',{name:'検索をクリア',exact:true}).click();await panel.locator('.comment-row').waitFor();
});

test('This page has a concise empty hint and counts stay above the search field at the inline end', {timeout:30000},async t=>{
  const {panel,context,worker,tabId}=await setup(t);
  const unsupported=await context.newPage();await unsupported.goto('about:blank');
  await panel.locator('#note-scope-page').waitFor({state:'attached'});
  assert.equal(await panel.locator('input[name=note-scope]').count(),2);
  assert.equal(await panel.locator('#note-scope-domain').count(),0);
  await panel.locator('#note-scope-page').click();
  await panel.getByText('Open a web page.',{exact:true}).waitFor();
  assert.equal(await panel.locator('#notes-heading .result-count').count(),0);
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.waitForFunction(()=>document.querySelector('.scope-context')?.textContent.includes('reading.example.test'));
  await panel.setViewportSize({width:320,height:850});
  const positions=await panel.evaluate(()=>{
    const box=selector=>document.querySelector(selector).getBoundingClientRect();
    const row=box('.scope-summary'),count=box('.count-summary'),context=box('.scope-context');
    return {end:Math.abs(row.right-count.right),overlap:context.right>count.left,overflow:document.querySelector('#page-comments').scrollWidth>document.querySelector('#page-comments').clientWidth};
  });
  assert.ok(positions.end<1);assert.equal(positions.overlap,false);assert.equal(await panel.locator('#note-search').count(),0);assert.equal(positions.overflow,false);
  await panel.locator('.scope-control').evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{})));});
  await panel.screenshot({path:'/tmp/inscribo-search-count-position.png'});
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

test('Panel editor actions use text Save and Cancel, an end-aligned Delete icon and Skeleton tooltips', {timeout:30000}, async t=>{
  const {panel,capture}=await setup(t);
  await capture();
  const save=panel.getByRole('button',{name:'Save note',exact:true});
  assert.equal(await save.getAttribute('title'),null);
  assert.equal(await save.innerText(),'Save note');
  assert.equal(await save.locator('svg').count(),0);
  await save.hover();
  await panel.waitForTimeout(450);
  assert.equal(await panel.getByRole('tooltip').count(),0);
  assert.equal(await save.getAttribute('aria-describedby'),null);
  await panel.getByLabel('Note',{exact:true}).click();
  await panel.getByRole('tooltip').waitFor({state:'hidden'});
  await panel.getByLabel('Note',{exact:true}).fill('   ');
  assert.equal(await save.isDisabled(),true);
  await panel.getByLabel('Note',{exact:true}).fill('An icon button note');
  await save.click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const remove=panel.getByRole('button',{name:'Delete',exact:true});
  assert.equal(await remove.getAttribute('title'),null);
  await remove.hover();
  await panel.getByRole('tooltip',{name:'Delete',exact:true}).waitFor();
  await panel.getByLabel('Note',{exact:true}).click();
  await panel.getByRole('tooltip').waitFor({state:'hidden'});
  assert.equal(await remove.innerText(),'');
  assert.equal(await remove.locator('svg[aria-hidden=true]').count(),1);
  await panel.setViewportSize({width:320,height:850});
  const cancel=panel.getByRole('button',{name:'Cancel',exact:true});
  const boxes=await Promise.all([save.boundingBox(),cancel.boundingBox(),remove.boundingBox()]);
  assert.ok(boxes.every(box=>Math.abs(box.y+box.height/2-boxes[0].y-boxes[0].height/2)<1),JSON.stringify(boxes));
  assert.ok(boxes[2].x>boxes[1].x+boxes[1].width+20);
  const row=await panel.locator('.editor-actions').boundingBox();
  assert.ok(Math.abs(boxes[2].x+boxes[2].width-row.x-row.width)<1);
  await panel.getByLabel('Note',{exact:true}).fill('Unsaved draft');
  panel.once('dialog',dialog=>dialog.dismiss());await cancel.click();
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),'Unsaved draft');
  panel.once('dialog',dialog=>dialog.accept());await cancel.click();
  await panel.locator('.comment-row').waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'An icon button note');
  await panel.locator('.comment-row').click();
  await panel.getByLabel('Note',{exact:true}).waitFor();
  await panel.screenshot({path:'/tmp/inscribo-panel-action-icons.png'});
  panel.once('dialog',dialog=>dialog.dismiss());
  await remove.click();
  assert.equal((await storedBookmarks(panel)).length,1);
  panel.once('dialog',dialog=>dialog.accept());
  await remove.click();
  await panel.locator('#comment-body').waitFor({state:'detached'});
  assert.equal((await storedBookmarks(panel)).length,0);
});

test('Panel link, search and bookmark-folder hints all use Skeleton tooltips', {timeout:30000},async t=>{
  const {panel}=await setup(t);
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment',title:'Tooltip note'});
  });
  const open=panel.getByRole('link',{name:'Open note on page',exact:true});
  await open.waitFor();
  assert.equal(await open.getAttribute('title'),null);
  await open.hover();
  await panel.getByRole('tooltip',{name:'Open note on page',exact:true}).waitFor();
  const search=panel.getByRole('combobox',{name:'Search notes',exact:true});
  await search.fill('Tooltip');
  const clear=panel.getByRole('button',{name:'Clear search',exact:true});
  assert.equal(await clear.getAttribute('title'),null);
  await clear.hover();
  await panel.getByRole('tooltip',{name:'Clear search',exact:true}).waitFor();
  await clear.click();
  await panel.getByRole('tooltip').waitFor({state:'hidden'});
  await panel.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  const folder=panel.locator('.folder-link');
  await folder.hover();
  assert.equal(await folder.getAttribute('title'),null);
  await panel.getByRole('tooltip',{name:'Manage bookmarks',exact:true}).waitFor();
  assert.equal(await panel.locator('[title]').count(),0);
});

test('Hashtag suggestions form removable AND filters alongside text, scopes and saved-note changes', {timeout:45000},async t=>{
  const {panel,worker,tabId}=await setup(t);
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    for(const [url,title] of [
      ['https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment','Alpha project #Work #ideas'],
      ['https://reading.example.test/other#:~:text=other','Beta project #work'],
      ['https://other.test/#:~:text=remote','Gamma project #ideas'],
      ['https://reading.example.test/comments-fixture#:~:text=Make%20space','Not metadata #work in the middle'],
    ]) await chrome.bookmarks.create({parentId,url,title});
  });
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===4);
  await panel.waitForTimeout(250);
  await worker.evaluate(()=>{
    const original=chrome.bookmarks.getSubTree.bind(chrome.bookmarks);globalThis.tagReadCount=0;
    chrome.bookmarks.getSubTree=(...args)=>{globalThis.tagReadCount++;return original(...args);};
  });
  const input=panel.getByRole('combobox',{name:'Search notes',exact:true});
  await input.fill('#');
  await panel.getByRole('listbox',{name:'Tags',exact:true}).waitFor();
  assert.equal(await panel.getByRole('option').count(),2);
  await panel.setViewportSize({width:320,height:850});
  await panel.screenshot({path:'/tmp/inscribo-hashtag-suggestions.png'});
  await panel.emulateMedia({colorScheme:'dark'});
  await panel.screenshot({path:'/tmp/inscribo-hashtag-suggestions-dark.png'});
  await panel.emulateMedia({colorScheme:'light'});
  await input.fill('#WO');
  assert.equal(await panel.getByRole('option').count(),1);
  await input.press('Enter');
  await panel.getByRole('button',{name:/^Remove tag #work$/i}).waitFor();
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='2 / 4');
  assert.equal(await input.inputValue(),'');
  await input.fill('Alpha #id');
  await panel.getByRole('option').filter({hasText:'#ideas'}).click();
  assert.equal(await input.inputValue(),'Alpha ');
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='1 / 4');
  assert.equal(await panel.locator('.tag-chip').count(),2);
  assert.equal(await worker.evaluate(()=>globalThis.tagReadCount),0);
  await input.fill('');
  await panel.setViewportSize({width:320,height:850});
  assert.equal(await panel.locator('#page-comments').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  // Skeleton can impose an intrinsic input width; it must never cover adjacent controls.
  for (const width of [280, 320, 360]) {
    await panel.setViewportSize({width, height:850});
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().right <= el.parentElement.getBoundingClientRect().right + 1), true);
    assert.equal(await panel.locator('#page-comments').evaluate(el => el.scrollWidth <= el.clientWidth), true);
  }
  await panel.setViewportSize({width:320, height:850});
  await panel.screenshot({path:'/tmp/inscribo-hashtag-search.png'});
  await panel.getByRole('button',{name:/^Remove tag #work$/i}).click();
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='2 / 4');
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.locator('#note-scope-page').click();
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='1 / 2');
  await panel.locator('.comment-row').click();
  await panel.getByLabel('Note',{exact:true}).fill('Alpha project #Work');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.getByText('No matching notes.',{exact:true}).waitFor();
  assert.equal(await panel.locator('.tag-chip').count(),1);
  await panel.getByRole('button',{name:'Clear search',exact:true}).click();
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent==='2 / 2');
  assert.equal(await panel.locator('.tag-chip').count(),0);
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
});

test('Tag suggestions support Escape, keyboard selection, IME, no matches and chip removal', {timeout:30000},async t=>{
  const {panel}=await setup(t,'ja-JP');
  await panel.evaluate(async()=>{
    const {commentBookmarkFolderId:parentId}=await chrome.storage.local.get('commentBookmarkFolderId');
    await chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment',title:'Memo #alpha #beta #仕事'});
  });
  await panel.locator('.comment-row').waitFor();
  const input=panel.getByRole('combobox',{name:'ノートを検索',exact:true});
  await input.fill('#');
  await panel.getByRole('option').filter({hasText:'#alpha'}).waitFor();
  await input.press('ArrowDown');
  // A delayed selection event from filling the input must not reset the keyboard choice.
  await input.dispatchEvent('select');
  await input.press('Enter');
  await panel.getByRole('button',{name:'タグを解除 #beta',exact:true}).waitFor();
  await input.fill('#absent');
  await panel.getByText('一致するタグがありません。',{exact:true}).waitFor();
  await input.press('Escape');await panel.getByRole('listbox').waitFor({state:'hidden'});
  assert.equal(await input.inputValue(),'#absent');
  await input.fill('#');
  await input.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    el.value='#仕事';el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  assert.equal(await panel.getByRole('listbox').count(),0);
  await input.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
  await panel.getByRole('option').filter({hasText:'#仕事'}).waitFor();
  await input.press('Enter');
  await panel.getByRole('button',{name:'タグを解除 #仕事',exact:true}).waitFor();
  await input.press('Backspace');
  await input.press('Backspace');
  await panel.getByRole('button',{name:'タグを解除 #仕事',exact:true}).waitFor({state:'detached'});
  await panel.getByRole('button',{name:'検索をクリア',exact:true}).click();
  await input.fill('ordinary, text');
  await input.press('Enter');
  assert.equal(await input.inputValue(),'ordinary, text');
  assert.equal(await panel.locator('.tag-chip').count(),0);
});

test('Toolbar icon and title follow the global visibility preference and language', {timeout:30000},async t=>{
  const {panel,worker}=await setup(t);
  await panel.waitForFunction(async()=>await chrome.action.getTitle({})==='Inscribo · Note markers visible');
  await worker.evaluate(()=>{
    const original=chrome.action.setIcon.bind(chrome.action);globalThis.iconUpdates=[];
    chrome.action.setIcon=async details=>{globalThis.iconUpdates.push(details);return original(details);};
  });
  for(const [mode,label] of [['hidden','Notes hidden'],['expanded','Note text visible'],['markers','Note markers visible']]) {
    await selectMode(panel,mode);
    await panel.waitForFunction(async title=>await chrome.action.getTitle({})===title,'Inscribo · '+label);
    const updates=await worker.evaluate(()=>globalThis.iconUpdates);
    assert.deepEqual(updates.at(-1).path,Object.fromEntries([16,32,48,128].map(size=>[size,'icons/'+mode+'-'+size+'.png'])));
  }
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'ja'}));
  await panel.waitForFunction(async()=>await chrome.action.getTitle({})==='Inscribo · ノートのマーカーを表示中');
});


test('Action-menu radio items synchronize visibility, localize, recover missing entries and reject unrelated clicks', {timeout:30000},async t=>{
  const {panel,worker}=await setup(t,'en-US',true,true);
  // Poll through the panel because Playwright workers do not expose waitForFunction.
  const menus=()=>worker.evaluate(()=>globalThis.testActionMenus);
  async function waitMenus(mode,label) {
    for(let attempt=0;attempt<100;attempt++) {
      const values=await menus();
      if(Object.keys(values).length===3 && Object.entries(values).every(([id,value])=>value.checked===(id==='inscribo-display-'+mode)) && (!label || values['inscribo-display-'+mode].title===label)) return values;
      await panel.waitForTimeout(30);
    }
    assert.fail('Action menu did not synchronize');
  }
  let values=await waitMenus('markers','Show note markers');
  for(const value of Object.values(values)) {
    assert.equal(value.type,'radio');assert.deepEqual(value.contexts,['action']);
    assert.equal(value.documentUrlPatterns,undefined);
  }
  async function assertMenuHintsMatch() {
    const values=await menus();
    for(const mode of ['hidden','markers','expanded']) {
      const label=values['inscribo-display-'+mode].title;
      assert.equal(await panel.locator('input[value='+mode+']').getAttribute('aria-label'),label);
      await panel.locator('#comment-mode-'+mode).hover();
      await panel.getByRole('tooltip',{name:label,exact:true}).waitFor();
      await panel.mouse.move(0,0);await panel.getByRole('tooltip').waitFor({state:'detached'});
    }
  }
  await assertMenuHintsMatch();
  const click=mode=>worker.evaluate(mode=>{
    for(const listener of globalThis.testMenuClicks) listener({menuItemId:'inscribo-display-'+mode,checked:true,editable:false},undefined);
  },mode);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialVisibilityChanged'))).tutorialVisibilityChanged,undefined);
  await click('markers');await waitMenus('markers');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialVisibilityChanged'))).tutorialVisibilityChanged,undefined);
  await click('expanded');
  await panel.waitForFunction(()=>document.querySelector('input[value=expanded]')?.checked);
  await waitMenus('expanded');
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialVisibilityChanged')).tutorialVisibilityChanged===true);
  await selectMode(panel,'hidden');await waitMenus('hidden');
  await click('markers');
  await panel.waitForFunction(async()=>await chrome.action.getTitle({})==='Inscribo · Note markers visible');
  await waitMenus('markers');
  const before=await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'));
  await click('invalid');
  assert.deepEqual(await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode')),before);
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'ja'}));
  await waitMenus('markers','アイコンのみ表示');
  await assertMenuHintsMatch();
  assert.equal((await worker.evaluate(()=>globalThis.testMenuCreates)).length,3);
  // A recreated worker can find existing entries through update, and absent ones are recreated.
  await worker.evaluate(()=>chrome.contextMenus.remove('inscribo-display-hidden'));
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'en'}));
  await waitMenus('markers','Show note markers');
  assert.equal((await worker.evaluate(()=>globalThis.testMenuCreates)).length,4);
  // Failed writes must restore the radio indication from the saved preference.
  await worker.evaluate(async()=>{
    await chrome.contextMenus.update('inscribo-display-hidden',{checked:true});
    globalThis.testActionMenus['inscribo-display-markers'].checked=false;
    const original=chrome.storage.local.set.bind(chrome.storage.local);
    globalThis.restoreModeStorage=original;
    chrome.storage.local.set=async values=>{
      if(Object.hasOwn(values,'commentDisplayMode')) throw new Error('Test write failure');
      return original(values);
    };
    for(const listener of globalThis.testMenuClicks) listener({menuItemId:'inscribo-display-hidden',checked:true,editable:false},undefined);
  });
  await waitMenus('markers');
  await worker.evaluate(()=>{chrome.storage.local.set=globalThis.restoreModeStorage;});
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('commentDisplayMode'))).commentDisplayMode,'markers');
});

test('Saving multiple trailing tags preserves every tag across reload and displays them as badges', {timeout:30000},async t=>{
  const {panel,capture}=await setup(t);
  await capture();
  const body="A note with #inline prose\n\n#foo #bar\n＃日本語　#😀 #がいこつ";
  await panel.getByLabel('Note',{exact:true}).fill(body);
  await panel.getByRole('button',{name:'Save note',exact:true}).click();
  await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  const row=panel.locator('.comment-row');
  await row.waitFor();
  assert.equal(await row.locator('.comment-preview').innerText(),'A note with #inline prose');
  assert.deepEqual(await row.locator('.note-tag').allTextContents(),["#foo", "#bar", "#日本語", "#😀", "#がいこつ"]);
  const bookmarksBefore=await storedBookmarks(panel);
  await panel.reload();
  // The pending selection restores the detail editor when the panel is reopened.
  await panel.getByLabel('Note',{exact:true}).waitFor();
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),body);
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await row.waitFor();
  assert.deepEqual(await row.locator('.note-tag').allTextContents(),["#foo", "#bar", "#日本語", "#😀", "#がいこつ"]);
  assert.deepEqual(await storedBookmarks(panel),bookmarksBefore);
  await panel.setViewportSize({width:320,height:850});
  assert.equal(await panel.locator('#page-comments').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await panel.screenshot({path:'/tmp/inscribo-note-tag-badges.png'});
  const input=panel.getByRole('combobox',{name:'Search notes',exact:true});
  await input.fill('#');
  assert.equal(await panel.getByRole('option').count(),5);
  await input.fill('#foo');await input.press('Enter');
  await input.fill('#bar');await input.press('Enter');
  assert.equal(await panel.locator('.tag-chip').count(),2);
  assert.equal(await panel.locator('.result-count').innerText(),'1 / 1');
  const remove=panel.getByRole('button',{name:'Remove tag #foo',exact:true});
  await remove.hover();await panel.waitForTimeout(450);
  assert.equal(await panel.getByRole('tooltip').count(),0);
  assert.equal(await remove.getAttribute('title'),null);
  await remove.click();
  assert.equal(await panel.locator('.tag-chip').count(),1);
  assert.deepEqual(await row.locator('.note-tag').allTextContents(),["#foo", "#bar", "#日本語", "#😀", "#がいこつ"]);
  await row.click();
  assert.equal(await panel.getByLabel('Note',{exact:true}).inputValue(),body);
});

test('Page badges follow bookmark edits, navigation and visibility modes independently', {timeout:40000}, async t=>{
  const {panel,worker,page,tabId}=await setup(t);
  const node=await panel.evaluate(async()=>{
    const folder=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    return chrome.bookmarks.create({parentId:folder,url:'https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment',title:'Badge note'});
  });
  const waitBadge=text=>panel.waitForFunction(async({tabId,text})=>(await chrome.action.getBadgeText({tabId}))===text,{tabId,text});
  await waitBadge('1');
  await selectMode(panel,'hidden');await waitBadge('1');
  await page.goto(fixtureUrl+'?different=1');await waitBadge('');
  await page.goto(fixtureUrl+'#:~:text=a%20thoughtful%20comment');await waitBadge('1');
  const second=await panel.evaluate(async parentId=>chrome.bookmarks.create({parentId,url:'https://reading.example.test/comments-fixture#:~:text=A%20little%20room%20for%20ideas',title:'Second note'}),node.parentId);
  await waitBadge('2');
  await panel.evaluate(id=>chrome.bookmarks.remove(id),node.id);await waitBadge('1');
  // Moving a note out of the selected folder removes it from both the index and badge.
  await panel.evaluate(id=>chrome.bookmarks.move(id,{parentId:'1'}),second.id);await waitBadge('');
  const internalId=await worker.evaluate(async()=>(await chrome.tabs.create({url:'chrome://extensions/'})).id);
  assert.equal(await worker.evaluate(id=>chrome.action.getBadgeText({tabId:id}),internalId),'');
});

test('The count ring shows filter proportions and becomes indeterminate only during reads', {timeout:30000}, async t=>{
  const {panel}=await setup(t);
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    for(const [word,title] of [['one','First'],['two','Second']]) await chrome.bookmarks.create({parentId,url:'https://reading.example.test/#:~:text='+word,title});
  });
  const ring=panel.getByRole('progressbar',{name:'Matching notes'});
  await panel.waitForFunction(()=>document.querySelector('.result-count')?.textContent.includes('2 / 2'));
  assert.equal(await ring.getAttribute('aria-valuenow'),'100');
  const size=await ring.boundingBox();assert.equal(size.width,16);assert.equal(size.height,16);
  await panel.locator('#note-search').fill('First');
  await panel.waitForFunction(()=>document.querySelector('.note-progress [role=progressbar]')?.getAttribute('aria-valuenow')==='50');
  await panel.locator('#note-search').fill('Nothing matches');
  await panel.waitForFunction(()=>document.querySelector('.note-progress [role=progressbar]')?.getAttribute('aria-valuenow')==='0');
  await panel.evaluate(()=>{
    const send=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=async message=>{if(message.operation==='list') await new Promise(resolve=>setTimeout(resolve,600));return send(message);};
    void send({type:'inscribo:comments',operation:'refresh'});
  });
  const loading=panel.getByRole('progressbar',{name:'Loading notes'});await loading.waitFor();
  assert.equal(await loading.getAttribute('aria-valuenow'),null);
  await ring.waitFor();
  await panel.locator('#note-search').fill('');
  await panel.setViewportSize({width:360,height:700});
  await panel.screenshot({path:'/tmp/inscribo-count-progress.png'});
});

test('Initialization adds one editable README example and never re-adds it after deletion', {timeout:30000}, async t=>{
  const {panel,worker}=await setup(t,'en-US',false,false,true);
  await panel.setViewportSize({width:360,height:700});
  await panel.locator('#initialize-notes').waitFor();
  assert.equal((await worker.evaluate(()=>chrome.bookmarks.search({title:'inscribo'}))).length,0);
  assert.equal(await panel.locator('.extension-footer').count(),1);
  await panel.evaluate(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
  await panel.screenshot({path:'/tmp/inscribo-initialization.png'});
  await panel.locator('#initialize-notes').click();
  await panel.locator('.comment-row').waitFor();
  const [note]=await storedBookmarks(panel);
  assert.ok(note.url.startsWith('https://github.com/example/inscribo#:~:text='));
  assert.ok(note.title.includes('Welcome to Inscribo!'));
  assert.equal(await panel.locator('#initialize-notes').count(),0);
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').fill('My own example');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'My own example');
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Delete',exact:true}).click();
  await panel.locator('.empty-notes').waitFor();
  assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'initialize-storage'}))).ok,true);
  await panel.reload();await panel.locator('.empty-notes').waitFor();assert.equal((await storedBookmarks(panel)).length,0);
});

test('The five-step tutorial records actions, survives reload, and keeps the toolbar at the bottom', {timeout:40000}, async t=>{
  const {panel,context,capture}=await setup(t,'en-US',false,false,true);
  await panel.setViewportSize({width:360,height:700});
  const step=()=>panel.locator('.tutorial-step[aria-current=step]');
  await step().getByRole('heading',{name:'Initialize Inscribo',exact:true}).waitFor();
  assert.equal(await panel.locator('#notes-heading').count(),0);
  assert.equal(await panel.locator('#note-search').count(),0);
  assert.equal(await panel.locator('header').count(),0);
  const footer=panel.locator('footer.extension-footer');
  await footer.waitFor();
  assert.ok(Math.abs((await footer.boundingBox()).y+(await footer.boundingBox()).height-700)<1);
  await panel.evaluate(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  const firstIndicator=await step().locator('[data-part=indicator]').boundingBox();
  const firstTitle=await step().getByRole('heading').boundingBox();
  assert.ok(firstTitle.x>firstIndicator.x+firstIndicator.width);assert.ok(Math.abs(firstTitle.y-firstIndicator.y)<1);
  await panel.screenshot({path:'/tmp/inscribo-tutorial-initialize.png'});
  assert.equal(await panel.getByRole('radio',{name:'Show note markers',exact:true}).isChecked(), true);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialSettingsOpened'))).tutorialSettingsOpened,undefined);
  await panel.locator('#initialize-notes').click();
  await step().getByRole('heading',{name:'Open your first note',exact:true}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title, 'Welcome to Inscribo!  This example note is saved as a bookmark. Edit or delete it to make it your own.  Have a GitHub account? A star would be appreciated.  #example');
  assert.match((await storedBookmarks(panel))[0].title, /star would be appreciated/);
  assert.ok(await panel.locator('.control-example img').evaluate(img=>img.complete && img.naturalWidth>0));
  assert.equal(await panel.locator('#notes-heading').count(),1);
  assert.equal(await panel.locator('.comment-list li:last-child').evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px');
  assert.equal(await panel.locator('.onboarding').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteCreated'))).tutorialNoteCreated,undefined);
  await panel.waitForFunction(()=>!document.querySelector('.onboarding button')?.disabled);
  await panel.mouse.move(0,0);
  await panel.screenshot({path:'/tmp/inscribo-tutorial-open.png'});
  await panel.getByRole('button',{name:'Open example note',exact:true}).click();
  await panel.getByLabel('Note',{exact:true}).waitFor();
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialNoteOpened')).tutorialNoteOpened===true);
  // Editing the sample does not turn it into a personal note.
  await panel.getByLabel('Note',{exact:true}).fill('My edited example');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await step().getByRole('heading',{name:'Create your first note',exact:true}).waitFor();
  await panel.reload();await step().getByRole('heading',{name:'Create your first note',exact:true}).waitFor();
  // A second panel also receives milestones recorded in this panel.
  const other=await context.newPage();await other.goto(panel.url());await other.locator('.onboarding').waitFor();
  await capture();await panel.getByLabel('Note',{exact:true}).fill('My first personal note');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialNoteCreated')).tutorialNoteCreated===true);
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await step().getByRole('heading',{name:'Try the display modes',exact:true}).waitFor();
  await other.getByRole('button',{name:'Back to notes',exact:true}).click();
  await other.locator('.tutorial-step[aria-current=step]').getByRole('heading',{name:'Try the display modes',exact:true}).waitFor();
  assert.ok(await panel.locator('.footer-example img').evaluate(img=>img.complete && img.naturalWidth>0));
  await panel.getByRole('img',{name:'Extension icon menu (illustration)',exact:true}).waitFor();
  await step().scrollIntoViewIfNeeded();await panel.mouse.move(0,0);
  await panel.screenshot({path:'/tmp/inscribo-tutorial-display.png'});
  await selectMode(panel,'expanded');
  await step().getByRole('heading',{name:'Make Inscribo yours',exact:true}).waitFor();
  await panel.getByRole('button',{name:'Open settings',exact:true}).click();
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialSettingsOpened')).tutorialSettingsOpened===true);
  await panel.locator('#settings-toggle').click();
  await panel.bringToFront();
  await panel.locator('.onboarding').scrollIntoViewIfNeeded();
  await panel.locator('.onboarding').waitFor({state:'detached',timeout:16000});
  await other.locator('.onboarding').waitFor({state:'detached'});
  // Removing every bookmark must not reset achieved milestones.
  await panel.evaluate(async()=>{
    const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    for(const note of await chrome.bookmarks.getChildren(id)) await chrome.bookmarks.remove(note.id);
    await chrome.storage.session.remove('commentDraft');
  });
  await panel.locator('.empty-notes').waitFor();assert.equal(await panel.locator('#note-search').count(),0);
  await panel.reload();await panel.locator('.empty-notes').waitFor();assert.equal(await panel.locator('.onboarding').count(),0);
  await panel.locator('#settings-toggle').hover();await panel.getByRole('tooltip',{name:'Inscribo settings'}).waitFor();
  const tip=await panel.getByRole('tooltip').boundingBox();assert.ok(tip.y>=0 && tip.y+tip.height<=700);
});

test('A deleted example does not block onboarding; importing a note does not complete creation', {timeout:30000}, async t=>{
  const {panel}=await setup(t,'en-US',false,false,true);
  await panel.locator('#initialize-notes').click();await panel.locator('.comment-row').waitFor();
  await panel.evaluate(async()=>{
    const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    for(const note of await chrome.bookmarks.getChildren(id)) await chrome.bookmarks.remove(note.id);
  });
  await panel.getByText('Select text on a page, add a note, then open it from the list.',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Open example note',exact:true}).count(),0);
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,title:'Imported note',url:'https://reading.example.test/#:~:text=Imported'});
  });
  await panel.getByRole('button',{name:'Open a note',exact:true}).click();await panel.locator('#comment-body').waitFor();
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.locator('.tutorial-step[aria-current=step]').getByRole('heading',{name:'Create your first note',exact:true}).waitFor();
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteCreated'))).tutorialNoteCreated,undefined);
});

test('Filtering to zero matches keeps search available, while an empty page scope hides it', {timeout:30000}, async t=>{
  const {panel,worker,tabId}=await setup(t);
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,title:'Elsewhere',url:'https://other.test/#:~:text=Hello'});
  });
  await panel.locator('#note-search').fill('Missing');
  await panel.getByText('No matching notes.',{exact:true}).waitFor();assert.ok(await panel.locator('#note-search').isVisible());
  await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),tabId);
  for(const scope of ['page']) {
    await panel.locator('#note-scope-'+scope).click();await panel.locator('#note-search').waitFor({state:'detached'});
    await panel.getByText('No notes on this page.',{exact:true}).waitFor();
  }
  await panel.locator('#note-scope-all').click();await panel.locator('#note-search').waitFor();
  assert.equal(await panel.locator('#note-search').inputValue(),'Missing');
  await panel.getByRole('button',{name:'Clear search',exact:true}).click();await panel.locator('.comment-row').waitFor();
});

test('A failed tutorial milestone never blocks note editing and can be retried', {timeout:30000}, async t=>{
  const {panel}=await setup(t,'en-US',false,false,true);
  await panel.locator('#initialize-notes').click();await panel.getByRole('button',{name:'Open example note',exact:true}).waitFor();
  await panel.evaluate(()=>{
    globalThis.restoreTutorialStorage=chrome.storage.local.set.bind(chrome.storage.local);
    chrome.storage.local.set=async values=>{
      if('tutorialNoteOpened' in values) throw Error('Storage unavailable');
      return globalThis.restoreTutorialStorage(values);
    };
  });
  await panel.getByRole('button',{name:'Open example note',exact:true}).click();
  await panel.getByText('Could not save tutorial progress. Your notes are unaffected.',{exact:true}).waitFor();
  await panel.locator('#comment-body').fill('Saved despite tutorial failure');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved',visible:true}).first().waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'Saved despite tutorial failure');
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteOpened'))).tutorialNoteOpened,undefined);
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.evaluate(()=>{chrome.storage.local.set=globalThis.restoreTutorialStorage;});
  await panel.getByRole('button',{name:'Open example note',exact:true}).click();
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialNoteOpened')).tutorialNoteOpened===true);
  await panel.getByRole('button',{name:'Back to notes',exact:true}).click();
  await panel.locator('.tutorial-step[aria-current=step]').getByRole('heading',{name:'Create your first note',exact:true}).waitFor();
});

test('Emoji markers are rasterized locally, validate one emoji, persist and leave notes and display controls intact', {timeout:30000},async t=>{
  const {panel,page,capture}=await setup(t,'en-US',true,false,true);
  await capture();await panel.locator('#comment-body').fill('My note stays unchanged');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  const original=await storedBookmarks(panel);
  await panel.locator('#settings-toggle').click();await panel.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  const issues=panel.getByRole('link',{name:'Report a bug or request a feature on GitHub',exact:true});
  assert.equal(await issues.getAttribute('href'),'https://github.com/example/inscribo/issues');
  assert.equal(await issues.getAttribute('target'),'_blank');assert.equal(await issues.locator('svg').count(),1);
  const requests=[];panel.on('request',request=>requests.push(request.url()));
  assert.equal(await panel.getByRole('button',{name:'Restore default icon',exact:true}).count(),0);
  await panel.getByRole('button',{name:'Choose emoji',exact:true}).click();
  const input=panel.locator('#marker-emoji'),apply=panel.getByRole('button',{name:'Use emoji',exact:true});
  // Wait for the dialog's own focus lifecycle before testing its Escape handler.
  await panel.waitForFunction(()=>document.activeElement===document.getElementById('marker-emoji'));
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  await panel.keyboard.press('Escape');await panel.getByRole('dialog',{name:'Choose emoji',exact:true}).waitFor({state:'detached'});
  assert.equal(await panel.locator('.marker-preview img').count(),0);
  await panel.getByRole('button',{name:'Choose emoji',exact:true}).click();
  await input.fill('👩‍💻');await apply.click();await page.locator('.marker canvas').waitFor();
  await panel.getByRole('dialog',{name:'Choose emoji',exact:true}).waitFor({state:'detached'});
  const saved=await panel.evaluate(async()=>(await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage);
  assert.match(saved,/^data:image\/png;base64,/);
  const pixels=await page.locator('.marker canvas').evaluate(canvas=>({width:canvas.width,height:canvas.height,visible:[...canvas.getContext('2d').getImageData(0,0,128,128).data].some((value,i)=>i%4===3 && value>0)}));
  assert.deepEqual(pixels,{width:128,height:128,visible:true});
  assert.equal(await panel.locator('.comment-display-control img').count(),0);
  await panel.getByRole('button',{name:'Choose emoji',exact:true}).click();
  for(const invalid of ['hello','😀😀']) {
    await input.fill(invalid);await apply.click();await panel.getByRole('alert').filter({hasText:'Enter one emoji.'}).waitFor();
    assert.equal(await panel.evaluate(async()=>(await chrome.storage.local.get('commentMarkerImage')).commentMarkerImage),saved);
  }
  assert.ok(!requests.some(url=>/^https?:/.test(url)));
  await panel.reload();await panel.locator('#settings-toggle').click();await panel.locator('.marker-preview img').waitFor();
  assert.equal(await panel.locator('.marker-preview img').getAttribute('src'),saved);
  await panel.setViewportSize({width:320,height:900});await panel.screenshot({path:'/tmp/inscribo-emoji-settings.png'});
  assert.ok(await panel.locator('#settings').evaluate(el=>el.scrollWidth<=el.clientWidth));
  const imageButton=await panel.locator('#choose-image').boundingBox(),emojiButton=await panel.getByRole('button',{name:'Choose emoji',exact:true}).boundingBox(),resetButton=await panel.locator('.icon-reset').boundingBox();
  assert.ok(Math.abs(imageButton.y-emojiButton.y)<2);assert.ok(resetButton.y>=imageButton.y+imageButton.height);
  await panel.getByRole('button',{name:'Choose emoji',exact:true}).click();
  await panel.getByRole('dialog',{name:'Choose emoji',exact:true}).screenshot({path:'/tmp/inscribo-emoji-dialog.png'});
  await panel.getByRole('button',{name:'Cancel',exact:true}).click();
  await panel.getByRole('button',{name:'Restore default icon',exact:true}).click();await page.locator('.marker svg').waitFor();
  assert.equal(await panel.locator('.icon-reset').count(),0);
  assert.deepEqual(await storedBookmarks(panel),original);
});

async function beginInline({page,worker,tabId}, selector='#quote') {
  await page.locator(selector).evaluate(element=>{
    const range=document.createRange();range.selectNodeContents(element);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await worker.evaluate(async tabId=>{
    const tab=await chrome.tabs.get(tabId);
    for(const listener of globalThis.testMenuClicks) listener({menuItemId:'inscribo-add-comment',frameId:0,editable:false},tab);
  },tabId);
  await page.locator('.bubble textarea').waitFor();
}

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


for (const reveal of ['marker','expanded','link']) test(`Viewing a saved note via ${reveal} completes opening without completing creation`, {timeout:30000},async t=>{
  const {page,panel,worker,tabId}=await setup(t);
  await worker.evaluate(()=>{
    globalThis.viewReports=0;
    chrome.runtime.onMessage.addListener(message=>{if(message?.operation==='viewed')globalThis.viewReports++;});
  });
  const url='https://reading.example.test/comments-fixture#:~:text=a%20thoughtful%20comment';
  await panel.evaluate(async url=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,url,title:'An imported note'});
  },url);
  await page.getByRole('button',{name:'Show note',exact:true}).waitFor();
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteOpened'))).tutorialNoteOpened,undefined);
  if(reveal==='marker')await page.getByRole('button',{name:'Show note',exact:true}).hover();
  if(reveal==='expanded')await selectMode(panel,'expanded');
  if(reveal==='link')await panel.getByRole('link',{name:'Open note on page',exact:true}).click();
  await panel.waitForFunction(async()=>(await chrome.storage.local.get('tutorialNoteOpened')).tutorialNoteOpened===true);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialNoteCreated'))).tutorialNoteCreated,undefined);
  await panel.locator('.tutorial-step[aria-current=step]').getByRole('heading',{name:'Create your first note',exact:true}).waitFor();
  if(reveal==='marker'){
    await page.mouse.move(0,0);await page.locator('.bubble').waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Show note',exact:true}).hover();await page.locator('.bubble').waitFor();
    await page.locator('h1').evaluate(el=>el.textContent='Page updated');
    await page.waitForTimeout(450);
    assert.equal(await worker.evaluate(()=>globalThis.viewReports),1);
  }
  // Other pages and nonexistent notes may not report a successful view.
  const [denied]=await worker.evaluate(tabId=>chrome.scripting.executeScript({target:{tabId},func:()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'viewed',url:'https://elsewhere.test/#:~:text=Hello'})}),tabId);
  assert.equal(denied.result.ok,false);
});


const celebrationIds=['initialize','openedNote','createdNote','changedVisibility','openedSettings'];
const completedTutorial={tutorialNoteOpened:true,tutorialNoteCreated:true,tutorialVisibilityChanged:true,tutorialSettingsOpened:true};
const seenKey=id=>'tutorialCelebrated:'+id;
async function waitCelebrated(panel,id){
  const key=seenKey(id),deadline=Date.now()+10000;
  while(Date.now()<deadline){
    if(await panel.evaluate(async key=>(await chrome.storage.local.get(key))[key]===true,key))return;
    await panel.waitForTimeout(50);
  }
  assert.fail('Completion was not acknowledged: '+id);
}

test('Tutorial completion glints persist across a closed panel and interrupted playback, then play once in order', {timeout:40000},async t=>{
  const {panel,worker,context}=await setup(t);
  await panel.evaluate(()=>chrome.storage.local.set({'tutorialCelebrated:initialize':true}));
  const address=panel.url();await panel.close();
  await worker.evaluate(values=>chrome.storage.local.set(values),completedTutorial);
  let reopened=await context.newPage();await reopened.goto(address);await reopened.bringToFront();
  await reopened.locator('.onboarding').scrollIntoViewIfNeeded();
  const current=reopened.locator('[data-step-id=openedNote] [data-celebrating]');await current.waitFor();
  // Freeze the real CSS animation at its highlight peak for visual review.
  await current.evaluate(el=>{for(const animation of el.getAnimations({subtree:true})){animation.pause();animation.currentTime=560;}});
  assert.equal((await reopened.evaluate(()=>chrome.storage.local.get('tutorialCelebrated:openedNote')))['tutorialCelebrated:openedNote'],undefined);
  const shot=await current.boundingBox();
  await reopened.screenshot({path:'/tmp/inscribo-step-glint.png',clip:{x:Math.max(0,shot.x-18),y:Math.max(0,shot.y-18),width:Math.min(340,reopened.viewportSize().width-Math.max(0,shot.x-18)),height:65}});
  await reopened.emulateMedia({colorScheme:'dark'});
  await reopened.screenshot({path:'/tmp/inscribo-step-glint-dark.png',clip:{x:Math.max(0,shot.x-18),y:Math.max(0,shot.y-18),width:Math.min(340,reopened.viewportSize().width-Math.max(0,shot.x-18)),height:65}});
  await reopened.close();
  reopened=await context.newPage();await reopened.goto(address);await reopened.bringToFront();await reopened.locator('.onboarding').scrollIntoViewIfNeeded();
  await reopened.locator('[data-step-id=openedNote] [data-celebrating]').waitFor();
  for(const id of celebrationIds.slice(1))await waitCelebrated(reopened,id);
  await reopened.locator('.onboarding').waitFor({state:'detached'});
  await reopened.reload();await reopened.locator('.empty-notes').waitFor();assert.equal(await reopened.locator('.onboarding').count(),0);
});

test('Hidden settings, blackout and offscreen indicators do not consume a completion effect', {timeout:30000},async t=>{
  const {panel}=await setup(t);await panel.bringToFront();
  await panel.evaluate(keys=>chrome.storage.local.set(Object.fromEntries(keys.map(key=>[key,true]))),celebrationIds.filter(id=>id!=='openedNote').map(seenKey));
  await panel.locator('#settings-toggle').click();
  await panel.evaluate(()=>chrome.storage.local.set({tutorialNoteOpened:true}));
  await panel.waitForTimeout(1500);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialCelebrated:openedNote')))['tutorialCelebrated:openedNote'],undefined);
  assert.equal(await panel.locator('[data-celebrating]').count(),0);
  await panel.locator('#settings-toggle').click();await panel.locator('[data-step-id=openedNote] [data-celebrating]').waitFor();
  await panel.locator('#privacy-toggle').click();await panel.waitForTimeout(1500);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialCelebrated:openedNote')))['tutorialCelebrated:openedNote'],undefined);
  await panel.evaluate(()=>{const spacer=document.createElement('div');spacer.style.height='1600px';spacer.id='test-spacer';document.querySelector('.onboarding').before(spacer);document.getElementById('page-comments').scrollTop=0;});
  await panel.locator('#privacy-toggle').dblclick();await panel.waitForTimeout(1500);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialCelebrated:openedNote')))['tutorialCelebrated:openedNote'],undefined);
  await panel.locator('[data-step-id=openedNote]').scrollIntoViewIfNeeded();
  await panel.locator('[data-step-id=openedNote] [data-celebrating]').waitFor();await waitCelebrated(panel,'openedNote');
  assert.equal(await panel.locator('[data-step-id=openedNote] .completion-mark.complete').count(),1);
});

test('Reduced motion still acknowledges completion without shimmer or movement', {timeout:20000},async t=>{
  const {panel}=await setup(t);await panel.bringToFront();await panel.emulateMedia({reducedMotion:'reduce'});
  await panel.evaluate(values=>chrome.storage.local.set(values),completedTutorial);
  await panel.locator('.onboarding').scrollIntoViewIfNeeded();
  for(const id of celebrationIds)await waitCelebrated(panel,id);
  await panel.locator('.onboarding').waitFor({state:'detached'});
});


test('Tutorial checks wait for predecessors, start gently and leave a gap between consecutive effects', {timeout:30000},async t=>{
  const {panel}=await setup(t);await panel.bringToFront();await panel.setViewportSize({width:360,height:1200});
  await panel.evaluate(()=>chrome.storage.local.set({'tutorialCelebrated:initialize':true,tutorialNoteCreated:true,tutorialSettingsOpened:true}));
  await panel.locator('[data-step-id=initialize] .complete').waitFor();
  await panel.waitForTimeout(2100);
  assert.equal(await panel.locator('[data-celebrating]').count(),0);
  for(const id of ['createdNote','openedSettings'])assert.equal(await panel.locator(`[data-step-id=${id}] .complete`).count(),0);
  await panel.evaluate(()=>{
    globalThis.effectEvents=[];
    new MutationObserver(records=>{
      for(const record of records){
        const element=record.target;
        if(record.attributeName==='data-celebrating' && element.hasAttribute('data-celebrating'))globalThis.effectEvents.push({kind:'start',id:element.closest('[data-step-id]').dataset.stepId,time:performance.now()});
      }
    }).observe(document.querySelector('.onboarding'),{subtree:true,attributes:true,attributeFilter:['data-celebrating']});
    document.addEventListener('animationend',event=>{
      if(event.target.matches('.completion-mark') && event.animationName.endsWith('step-complete'))globalThis.effectEvents.push({kind:'end',id:event.target.closest('[data-step-id]').dataset.stepId,time:performance.now()});
    },true);
    globalThis.completionTime=performance.now();
    return chrome.storage.local.set({tutorialNoteOpened:true});
  });
  await panel.locator('[data-step-id=openedNote] [data-waiting]').waitFor();
  await panel.waitForTimeout(500);assert.equal(await panel.locator('[data-celebrating]').count(),0);
  await waitCelebrated(panel,'createdNote');
  let events=await panel.evaluate(()=>globalThis.effectEvents);
  assert.deepEqual(events.filter(event=>event.kind==='start').map(event=>event.id),['openedNote','createdNote']);
  assert.ok(events[0].time-(await panel.evaluate(()=>globalThis.completionTime))>=800);
  assert.ok(events.find(event=>event.kind==='start'&&event.id==='createdNote').time-events.find(event=>event.kind==='end'&&event.id==='openedNote').time>=570);
  assert.equal(await panel.locator('[data-step-id=openedSettings] .complete').count(),0);
  assert.equal((await panel.evaluate(()=>chrome.storage.local.get('tutorialCelebrated:openedSettings')))['tutorialCelebrated:openedSettings'],undefined);
  await panel.evaluate(()=>chrome.storage.local.set({tutorialVisibilityChanged:true}));
  await waitCelebrated(panel,'openedSettings');await panel.locator('.onboarding').waitFor({state:'detached'});
  events=await panel.evaluate(()=>globalThis.effectEvents);
  assert.deepEqual(events.filter(event=>event.kind==='start').map(event=>event.id),['openedNote','createdNote','changedVisibility','openedSettings']);
  assert.ok(events.find(event=>event.kind==='start'&&event.id==='openedSettings').time-events.find(event=>event.kind==='end'&&event.id==='changedVisibility').time>=570);
});


test('After the final check the tutorial rests, fades and collapses before removal', {timeout:20000},async t=>{
  const {panel}=await setup(t);await panel.bringToFront();await panel.setViewportSize({width:360,height:1100});
  await panel.locator('#settings-toggle').click();
  await panel.evaluate(({completed,seen})=>chrome.storage.local.set({...completed,...seen}),{
    completed:completedTutorial,seen:Object.fromEntries(celebrationIds.filter(id=>id!=='openedSettings').map(id=>[seenKey(id),true]))
  });
  await panel.locator('#settings-toggle').click();await panel.locator('.onboarding').scrollIntoViewIfNeeded();
  await panel.locator('[data-step-id=openedSettings] [data-celebrating]').waitFor();
  await waitCelebrated(panel,'openedSettings');
  const guide=panel.locator('.onboarding');
  const measure=()=>guide.evaluate(el=>({height:el.getBoundingClientRect().height,opacity:Number(getComputedStyle(el).opacity)}));
  const full=await measure();assert.ok(full.height>100);assert.ok(full.opacity>.99);
  assert.equal(await guide.locator('.completion-mark.complete').count(),5);
  const checkedAt=await panel.evaluate(()=>performance.now());
  await panel.waitForTimeout(400);const held=await measure();assert.ok(held.opacity>.99);
  await panel.waitForFunction(()=>{const el=document.querySelector('.onboarding');return el && Number(getComputedStyle(el).opacity)<.95;});
  assert.ok(await panel.evaluate(start=>performance.now()-start>=900,checkedAt));
  const fading=await measure();assert.ok(fading.height>0&&fading.height<full.height);assert.ok(fading.opacity>0&&fading.opacity<.95);
  await guide.waitFor({state:'detached'});
  await panel.reload();await panel.locator('.empty-notes').waitFor();assert.equal(await panel.locator('.onboarding').count(),0);
});


test('Adoption toast is temporary, localized, dismissible and never restored on reload', {timeout:20000}, async t=>{
  const {panel}=await setup(t,'ja-JP',false);await panel.setViewportSize({width:360,height:800});
  await panel.evaluate(async()=>{
    const folder=await chrome.bookmarks.create({parentId:'2',title:'inscribo'});
    await chrome.bookmarks.create({parentId:folder.id,title:'Existing bookmark',url:'https://example.test/'});
  });
  await panel.locator('#initialize-notes').click();
  const toast=panel.locator('[data-scope=toast][data-part=root]');
  await toast.filter({hasText:'既存のノートフォルダを使用します。'}).waitFor();
  assert.equal(await panel.locator('.comment-storage [role=status]').count(),0);
  await panel.waitForFunction(()=>{const toast=document.querySelector('[data-scope=toast][data-part=root]'),footer=document.querySelector('footer');return toast && footer && toast.getBoundingClientRect().bottom<footer.getBoundingClientRect().top;});
  const bounds=await toast.boundingBox(),footer=await panel.locator('footer').boundingBox();
  assert.ok(bounds.x>=0 && bounds.x+bounds.width<=360 && bounds.y+bounds.height<footer.y,JSON.stringify({bounds,footer}));
  await panel.screenshot({path:'/tmp/inscribo-adoption-toast.png'});
  await panel.mouse.move(0,0);await toast.waitFor({state:'detached',timeout:6500});
  await panel.reload();await panel.locator('#notes-heading').waitFor();assert.equal(await toast.count(),0);
  await panel.locator('#settings-toggle').click();
  await panel.getByRole('button',{name:'リフレッシュ',exact:true}).click();
  await toast.waitFor();await toast.getByRole('button',{name:'閉じる',exact:true}).click();await toast.waitFor({state:'detached'});
  await panel.getByRole('button',{name:'リフレッシュ',exact:true}).click();await toast.waitFor();
  await panel.locator('#privacy-toggle').click();
  await toast.waitFor({state:'detached'});
});

test('Step descriptions remain through the check effect and fold only after it finishes', {timeout:20000},async t=>{
  const {panel}=await setup(t);await panel.bringToFront();await panel.setViewportSize({width:360,height:1100});
  await panel.evaluate(key=>chrome.storage.local.set({[key]:true}),seenKey('initialize'));
  const step=panel.locator('[data-step-id=openedNote]'),description=step.locator('.step-description');
  await description.waitFor();const originalHeight=(await description.boundingBox()).height;
  await panel.evaluate(()=>chrome.storage.local.set({tutorialNoteOpened:true}));
  await step.locator('[data-celebrating]').waitFor();
  await panel.waitForTimeout(500);
  assert.ok(Math.abs((await description.boundingBox()).height-originalHeight)<1);
  assert.equal(await step.locator('.complete').count(),0);
  await waitCelebrated(panel,'openedNote');
  assert.equal(await step.locator('.complete').count(),1);
  await panel.waitForTimeout(100);
  const folding=(await description.boundingBox()).height;assert.ok(folding>0 && folding<originalHeight);
  await description.waitFor({state:'detached'});
  await panel.locator('[data-step-id=createdNote] .step-description').waitFor();
});


async function uploadBookmarks(panel,html) {
  await panel.waitForFunction(()=>document.querySelector('#import-bookmarks')?.disabled===false);
  await panel.locator('#bookmark-import-file').setInputFiles({name:'bookmarks.html',mimeType:'text/html',buffer:Buffer.from(html)});
}
test('Bookmark HTML exports the full tree and imports without nesting its container or losing empty folders', {timeout:30000},async t=>{
  const {panel}=await setup(t);await panel.locator('#settings-toggle').click();
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    const sub=await chrome.bookmarks.create({parentId,title:'日本語 & <folder>'});
    await chrome.bookmarks.create({parentId:sub.id,title:'First  Second #😀 <script>',url:'https://example.test/?a=1&b=2#:~:text=hello'});
    await chrome.bookmarks.create({parentId:sub.id,title:'Empty'});
    await chrome.bookmarks.create({parentId,title:'Regular bookmark',url:'https://regular.test/'});
    await chrome.bookmarks.create({parentId:'2',title:'Not exported',url:'https://unrelated.test/'});
  });
  const download=panel.waitForEvent('download');await panel.getByRole('button',{name:'Export',exact:true}).click();
  const file=await download,html=readFileSync(await file.path(),'utf8');
  assert.equal(file.suggestedFilename(),'inscribo-bookmarks.html');assert.match(html,/NETSCAPE-Bookmark-file-1/);assert.match(html,/日本語 &amp; &lt;folder&gt;/);assert.doesNotMatch(html,/Not exported/);
  await panel.evaluate(async()=>{
    const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    for(const node of await chrome.bookmarks.getChildren(id)) await (node.url ? chrome.bookmarks.remove(node.id) : chrome.bookmarks.removeTree(node.id));
    await chrome.bookmarks.update(id,{title:'Renamed destination'});
  });
  await uploadBookmarks(panel,html);const preview=panel.getByRole('region',{name:'Review import'});await preview.waitFor();
  assert.match(await preview.innerText(),/New bookmarks: 2/);assert.equal((await storedBookmarks(panel)).length,0);
  await preview.getByRole('button',{name:'Import',exact:true}).click();await preview.waitFor({state:'detached'});
  const tree=await panel.evaluate(async()=>{const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;return (await chrome.bookmarks.getSubTree(id))[0];});
  assert.equal(tree.title,'Renamed destination');assert.equal(tree.children.length,2);assert.equal(tree.children[0].title,'日本語 & <folder>');
  assert.equal(tree.children[0].children[0].title,'First  Second #😀 <script>');assert.equal(tree.children[0].children[1].title,'Empty');
  const before=JSON.stringify(tree);await uploadBookmarks(panel,html);await preview.waitFor();assert.match(await preview.innerText(),/Identical bookmarks skipped: 2/);
  await preview.getByRole('button',{name:'Import',exact:true}).click();await preview.waitFor({state:'detached'});
  assert.equal(JSON.stringify(await panel.evaluate(id=>chrome.bookmarks.getSubTree(id).then(nodes=>nodes[0]),tree.id)),before);
});
test('HTML conflict review keeps by default, cancels without writes, replaces explicitly and rejects stale previews', {timeout:30000},async t=>{
  const {panel}=await setup(t);await panel.locator('#settings-toggle').click();
  const existing=await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    const folder=await chrome.bookmarks.create({parentId,title:'Existing folder'});
    return chrome.bookmarks.create({parentId:folder.id,title:'Original  text',url:'https://example.test/#:~:text=hello'});
  });
  const html='<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="https://example.test/#:~:text=hello">Imported  text</A><DT><A HREF="https://new.test/">New bookmark</A></DL><p>';
  const preview=panel.getByRole('region',{name:'Review import'});
  await uploadBookmarks(panel,html);await preview.waitFor();assert.equal(await preview.locator('select').inputValue(),'keep');
  await preview.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal((await storedBookmarks(panel)).length,1);
  await uploadBookmarks(panel,html);await preview.waitFor();await preview.getByRole('button',{name:'Import',exact:true}).click();await preview.waitFor({state:'detached'});
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'Original  text');
  await uploadBookmarks(panel,html);await preview.waitFor();await preview.locator('select').selectOption({label:'Use imported text'});
  await panel.setViewportSize({width:360,height:1000});await panel.screenshot({path:'/tmp/inscribo-html-import-review.png'});
  await preview.getByRole('button',{name:'Import',exact:true}).click();await preview.waitFor({state:'detached'});
  const changed=(await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0];assert.equal(changed.title,'Imported  text');assert.equal(changed.parentId,existing.parentId);
  await uploadBookmarks(panel,html);await preview.waitFor();await panel.evaluate(id=>chrome.bookmarks.update(id,{title:'External edit'}),existing.id);
  await preview.getByRole('button',{name:'Import',exact:true}).click();await panel.getByRole('alert').filter({hasText:'Bookmarks changed after the preview'}).waitFor();
  assert.equal((await panel.evaluate(id=>chrome.bookmarks.get(id),existing.id))[0].title,'External edit');
});
test('Bookmark HTML is parsed inertly, skips executable URLs and rejects invalid files without writes', {timeout:20000},async t=>{
  const {panel,context}=await setup(t);await panel.locator('#settings-toggle').click();
  let network=0;await context.route('https://never-load.test/**',route=>{network++;return route.abort();});
  const html='<!DOCTYPE NETSCAPE-Bookmark-file-1><img src="https://never-load.test/image"><iframe src="https://never-load.test/frame"></iframe><script>globalThis.badImport=true</script><DL><p><DT><A HREF="javascript:alert(1)">Unsafe</A><DT><A HREF="data:text/html,bad">Data</A><DT><A HREF="https://example.test/#:~:text=hi">&lt;script&gt; literal &amp; #😀</A></DL><p>';
  await uploadBookmarks(panel,html);const preview=panel.getByRole('region',{name:'Review import'});await preview.waitFor();assert.match(await preview.innerText(),/Unsupported URLs skipped: 2/);
  assert.equal(network,0);assert.equal(await panel.evaluate(()=>globalThis.badImport),undefined);
  await preview.getByRole('button',{name:'Import',exact:true}).click();await preview.waitFor({state:'detached'});
  const records=await storedBookmarks(panel);assert.equal(records.length,1);assert.equal(records[0].title,'<script> literal & #😀');
  await uploadBookmarks(panel,'[{"url":"https://example.test/","comment":"Old JSON"}]');await panel.getByRole('alert').filter({hasText:'Choose a valid bookmark HTML file.'}).waitFor();
  await uploadBookmarks(panel,'x'.repeat(5*1024*1024+1));await panel.getByRole('alert').filter({hasText:'The bookmark file is too large.'}).waitFor();
  assert.equal((await storedBookmarks(panel)).length,1);assert.equal(network,0);
});
test('Web content cannot export, preview or import bookmark trees', {timeout:20000},async t=>{
  const {worker,tabId,panel}=await setup(t);
  for(const operation of ['export-bookmarks','preview-import','import-bookmarks']) {
    const [result]=await worker.evaluate(({tabId,operation})=>chrome.scripting.executeScript({target:{tabId},func:operation=>chrome.runtime.sendMessage({type:'inscribo:comments',operation,nodes:[{title:'Injected',url:'https://injected.test/'}],revision:'x',choices:{}}),args:[operation]}),{tabId,operation});
    assert.equal(result.result.ok,false);assert.equal(result.result.error,'Comment access denied.');
  }
  assert.equal((await storedBookmarks(panel)).length,0);
});


test('Settings icon actions have tooltips, centered artwork and a compact emoji dialog', {timeout:30000}, async t=>{
  const {panel}=await setup(t);
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,title:'Button comparison',url:'https://reading.example.test/comments-fixture#:~:text=quote'});
  });
  await panel.locator('.comment-row').click();
  const surfaceOf=el=>{const s=getComputedStyle(el);return {border:s.borderTopWidth,borderColor:s.borderTopColor,background:s.backgroundColor,radius:s.borderRadius,width:s.width,height:s.height};};
  const deleteSurface=await panel.getByRole('button',{name:'Delete',exact:true}).evaluate(surfaceOf);
  await panel.locator('#settings-toggle').click();
  await panel.waitForFunction(()=>document.querySelector('#import-bookmarks')?.disabled===false);
  const actions=[['refresh-bookmarks','Refresh from bookmarks'],['import-bookmarks','Import bookmark HTML'],['export-bookmarks','Export bookmarks as HTML'],['choose-image','Choose image'],['choose-emoji','Choose emoji']];
  for(const [id,hint] of actions) {
    const button=panel.locator('#'+id);
    assert.equal((await button.innerText()).trim(),'');
    assert.equal(await button.locator('svg').count(),1);
    assert.equal(await button.getAttribute('title'),null);
    const surface=await button.evaluate(surfaceOf);
    assert.deepEqual(surface,deleteSurface,`${id}: matches the Delete button`);
    assert.equal(surface.border,'1px');assert.notEqual(surface.background,'rgba(0, 0, 0, 0)');
    await button.hover();await panel.getByRole('tooltip').filter({hasText:hint}).waitFor();
    const offset=await button.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.querySelector('svg').getBoundingClientRect();return {x:Math.abs(a.x+a.width/2-b.x-b.width/2),y:Math.abs(a.y+a.height/2-b.y-b.height/2)};});
    assert.ok(offset.x<1 && offset.y<1,`${id}: centered icon`);
    await panel.mouse.move(0,0);await panel.getByRole('tooltip').waitFor({state:'detached'});
  }
  const boxes=await panel.locator('.transfer-actions > button').evaluateAll(elements=>elements.map(el=>el.getBoundingClientRect().y));
  assert.equal(boxes.length,2);assert.ok(Math.max(...boxes)-Math.min(...boxes)<1);
  const folderBox=await panel.locator('.folder-row').boundingBox(),refreshBox=await panel.locator('#refresh-bookmarks').boundingBox();
  const textBox=await panel.locator('.folder-row p').boundingBox();
  assert.ok(Math.abs(refreshBox.x-textBox.x-textBox.width-8)<1);
  assert.ok(Math.abs(folderBox.y+folderBox.height/2-refreshBox.y-refreshBox.height/2)<1);
  const gaps=await panel.evaluate(()=>({transfer:getComputedStyle(document.querySelector('.transfer-actions')).gap,choices:getComputedStyle(document.querySelector('.icon-choices')).gap,preview:getComputedStyle(document.querySelector('.icon-actions')).gap}));
  assert.equal(gaps.transfer,gaps.choices);assert.ok(parseFloat(gaps.preview)>=24);
  const chooser=panel.waitForEvent('filechooser');await panel.locator('#choose-image').click();
  assert.equal(await (await chooser).element().getAttribute('id'),'marker-image-file');
  await panel.locator('#choose-emoji').click();
  const dialog=panel.getByRole('dialog',{name:'Choose emoji',exact:true});await dialog.waitFor();
  const input=dialog.getByRole('textbox',{name:'Emoji',exact:true}),bounds=await input.boundingBox();
  assert.ok(bounds.width<=56 && bounds.height<=38);
  assert.equal(await dialog.locator('label').count(),0);
  assert.equal(await panel.getByRole('tooltip').count(),0);
  await dialog.screenshot({path:'/tmp/inscribo-compact-emoji-dialog.png'});
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await panel.locator('.note-settings').screenshot({path:'/tmp/inscribo-compact-storage.png'});
});


test('Japanese empty states distinguish All, This page and a filtered result', {timeout:30000}, async t=>{
  const {panel}=await setup(t,'ja-JP');
  await panel.getByText('まだノートはありません。',{exact:true}).waitFor();
  await panel.locator('#note-scope-page').click();
  await panel.getByText('このページにノートはありません。',{exact:true}).waitFor();
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,title:'A test note',url:'https://reading.example.test/comments-fixture#:~:text=quote'});
  });
  await panel.locator('#note-scope-all').click();await panel.locator('.comment-row').waitFor();
  await panel.locator('#note-search').fill('not-found');
  await panel.getByText('一致するノートはありません。',{exact:true}).waitFor();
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


test('Footer wordmark advances once per hover with localized glosses, stable layout and reduced-motion support', {timeout:50000},async t=>{
  const {panel}=await setup(t);await panel.setViewportSize({width:320,height:800});
  await panel.emulateMedia({reducedMotion:'no-preference'});
  const brand=panel.getByRole('img',{name:'Inscribo',exact:true}),word=brand.locator('.word'),gloss=panel.locator('.anagram-tooltip');
  const footer=await panel.locator('.extension-footer').boundingBox(),before=await brand.boundingBox();
  await brand.hover();await panel.waitForTimeout(250);
  assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  await panel.mouse.move(0,0);await panel.waitForTimeout(900);
  assert.equal(await word.getAttribute('data-word'),'Inscribo','A passing pointer must not advance the sequence');
  const phrases=[['coIn ribs','A coin and ribs'],['Icon ribs','An icon and ribs'],['born Icis','Icis is born (an invented name)'],['Boric Sin','Sin of boric acid'],['bIn coirs','A bin and coconut fibres'],['crib ions','A crib and ions'],['corn ibis','Corn and an ibis'],['sonic rib','A rib of sound'],['bicornis','Two-horned (Latin)'],['coIn ribs','A coin and ribs']];
  for(const [index,[phrase,meaning]] of phrases.entries()) {
    await brand.hover();
    await panel.waitForFunction(phrase=>document.querySelector('.brand .word')?.getAttribute('data-word')===phrase,phrase);
    const letters=await word.locator('.letter').evaluateAll(elements=>elements.map(el=>(el.classList.contains('word-start')?' ':'')+el.textContent).join(''));
    assert.equal(letters,phrase);
    assert.equal(letters.replaceAll(' ','').toLowerCase().split('').sort().join(''),'bciinors');
    await gloss.getByText(meaning,{exact:true}).waitFor();
    assert.equal(await gloss.getAttribute('role'),'tooltip');
    assert.equal(await gloss.innerText(),meaning);
    assert.deepEqual(await gloss.evaluate(el=>{const style=getComputedStyle(el);return [style.borderLeftWidth,style.borderRightWidth];}),['1px','1px']);
    assert.equal(await brand.getAttribute('aria-describedby'),await gloss.getAttribute('id'));
    const bounds=await gloss.boundingBox();assert.ok(bounds.x>=0 && bounds.x+bounds.width<=320 && bounds.y>=0);
    assert.deepEqual(await brand.boundingBox(),before);assert.deepEqual(await panel.locator('.extension-footer').boundingBox(),footer);
    if(index===0) {
      await panel.waitForTimeout(2800);
      assert.equal(await word.getAttribute('data-word'),phrase,'Holding a hover must not advance again');
      await panel.screenshot({path:'/tmp/inscribo-anagram-gloss.png'});
      await panel.keyboard.press('Escape');await gloss.waitFor({state:'detached'});
      assert.equal(await word.getAttribute('data-word'),phrase);
    }
    await panel.mouse.move(0,0);await panel.waitForTimeout(750);
    assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  }
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'ja'}));
  await brand.hover();await gloss.getByText('アイコンと肋骨',{exact:true}).waitFor();
  await panel.screenshot({path:'/tmp/inscribo-anagram-gloss-ja.png'});
  await panel.emulateMedia({reducedMotion:'reduce'});await panel.waitForTimeout(1600);
  assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  assert.equal(await brand.evaluate(el=>el.getAnimations({subtree:true}).length),0);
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
