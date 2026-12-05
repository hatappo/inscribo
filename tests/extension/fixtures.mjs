import {TUTORIAL_CELEBRATION_KEYS} from '../../extension/comments/onboarding.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const output = path.resolve('extension/.output/chrome-mv3');
export const fixtureUrl = 'https://reading.example.test/comments-fixture';
export async function setup(t, locale = 'en-US', configured = true, traceActionMenu = false, sampleRepository = false, {clock = false, tutorialCelebrated = false} = {}) {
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
  // Functional tutorial tests exercise milestones without replaying presentation.
  // Actual completion flags remain unset; animation coverage uses the default fixture.
  if (tutorialCelebrated) await worker.evaluate(keys => chrome.storage.local.set(
    Object.fromEntries(keys.map(key => [key, true]))
  ), Object.values(TUTORIAL_CELEBRATION_KEYS));
  await context.route('https://reading.example.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><title>Comment fixture</title><style>body{font:18px/1.8 Georgia,serif;margin:80px;max-width:600px}p{margin:32px 0} .hide{display:none}</style></head><body><h1>A little room for ideas</h1><p>Make space for <strong id="quote">a thoughtful comment</strong> alongside your reading.</p><p id="multiline">A short <em>quotation</em><br>across lines.</p><p id="second">日本語の文章にもノートを残せます。</p><p class="hide">Hidden text should not be included.</p><textarea>Private editing text</textarea><div style="height:1000px"></div></body></html>` }));
  const page = await context.newPage(); await page.goto(fixtureUrl);
  const panel = await context.newPage();
  // Install before the application schedules timers; only timing-focused tests opt in.
  if (clock) await panel.clock.install();
  await panel.goto('chrome-extension://' + id + '/sidepanel.html');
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

export async function storedBookmarks(panel) {
  return panel.evaluate(async()=>{
    const id=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    const flatten=node=>[node,...(node.children??[]).flatMap(flatten)];
    return flatten((await chrome.bookmarks.getSubTree(id))[0]).filter(node=>node.url);
  });
}
export async function selectMode(panel, mode) {
  await panel.locator('#comment-mode-' + mode).click();
  await panel.waitForFunction(mode => {
    const input = document.querySelector('.comment-display-control input[value="' + mode + '"]');
    return input?.checked && !input.disabled;
  }, mode);
}

export async function beginInline({page,worker,tabId}, selector='#quote') {
  const editable = await page.locator(selector).evaluate(element=>{
    const range=document.createRange();range.selectNodeContents(element);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    return element.isContentEditable;
  });
  await worker.evaluate(async ({tabId,editable})=>{
    const tab=await chrome.tabs.get(tabId);
    for(const listener of globalThis.testMenuClicks) listener({menuItemId:'inscribo-add-comment',frameId:0,editable},tab);
  },{tabId,editable});
  await page.locator('.bubble textarea').waitFor();
}

