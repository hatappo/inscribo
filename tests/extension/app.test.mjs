import {chooseLanguage, openLanguageMenu} from './language-picker.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
const output=path.resolve('extension/.output/chrome-mv3');
async function openPanel(t,locale='en-US') {
  const profile=mkdtempSync(path.join(tmpdir(),'inscribo-app-'));
  const context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,locale,viewport:{width:320,height:820},args:['--disable-extensions-except='+output,'--load-extension='+output]});
  t.after(async()=>{await context.close();rmSync(profile,{recursive:true,force:true});});
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const id=new URL(worker.url()).host;
  const page=await context.newPage();page.setDefaultTimeout(7000);
  const requests=[];context.on('request',request=>{if(/^https?:/.test(request.url()))requests.push(request.url());});
  await page.goto('chrome-extension://'+id+'/sidepanel.html');
  await page.waitForFunction(()=>document.querySelector('.panel-content')&&!document.querySelector('.panel-content').classList.contains('concealed'));
  return {page,context,requests,worker};
}
test('The packaged extension is standalone, with optional bookmark permission and no frames',()=>{
  assert.equal(readFileSync(path.join(output,'LICENSE'),'utf8'),readFileSync('LICENSE','utf8'));
  const manifest=JSON.parse(readFileSync(path.join(output,'manifest.json'),'utf8'));
  assert.equal(manifest.name,'Inscribo');assert.equal(manifest.version,JSON.parse(readFileSync('package.json','utf8')).version);
  assert.deepEqual(manifest.permissions.toSorted(),['activeTab','contextMenus','favicon','scripting','sidePanel','storage']);
  assert.deepEqual(manifest.optional_permissions,['bookmarks']);assert.deepEqual(manifest.host_permissions,['http://*/*','https://*/*']);
  assert.equal(manifest.content_scripts,undefined);assert.match(manifest.content_security_policy.extension_pages,/frame-src 'none'/);
  assert.equal(manifest.externally_connectable,undefined);
  for(const [size,file] of Object.entries(manifest.icons)) {const data=readFileSync(path.join(output,file));assert.equal(data.readUInt32BE(16),Number(size));assert.equal(data.readUInt32BE(20),Number(size));}
});
test('The standalone panel starts with initialization and no saved-notes UI or network request', {timeout:30000},async t=>{
  const {page,requests}=await openPanel(t,'ja-JP');
  await page.locator('#initialize-notes').waitFor();
  assert.equal(await page.title(),'Inscribo');assert.equal(await page.locator('iframe').count(),0);
  await page.locator('.comment-display-control').getByRole('radio').first().waitFor();
  assert.equal(await page.locator('.comment-display-control').getByRole('radio').count(),3);
  assert.equal(await page.locator('.scope-control').count(),0);
  assert.equal(await page.locator('#note-search').count(),0);
  assert.equal(await page.locator('#notes-heading').count(),0);
  await page.getByRole('button',{name:'Inscribo の設定',exact:true}).click();
  await page.getByLabel('表示言語',{exact:true}).waitFor();
  assert.equal(await page.locator('#settings input:not([type=file]),#settings textarea').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(requests,[]);
  await page.screenshot({path:'/tmp/inscribo-settings.png'});
});
test('Language settings persist, synchronize panels and keep the editor draft intact', {timeout:30000},async t=>{
  const {page,context}=await openPanel(t);
  await page.evaluate(()=>chrome.storage.session.set({commentDraft:{url:'https://example.test/#:~:text=quote',title:'Page title',requestId:crypto.randomUUID()}}));
  await page.getByLabel('Note',{exact:true}).fill('Keep my draft');
  await page.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await chooseLanguage(page,'ja');
  await page.getByRole('heading',{name:'設定',exact:true}).waitFor();
  await page.getByRole('button',{name:'設定を閉じる',exact:true}).click();assert.equal(await page.getByLabel('ノート',{exact:true}).inputValue(),'Keep my draft');
  const other=await context.newPage();await other.goto(page.url());await other.getByLabel('ノート',{exact:true}).waitFor();
  await other.getByRole('button',{name:'Inscribo の設定',exact:true}).click();await chooseLanguage(other,'en');
  await page.getByLabel('Note',{exact:true}).waitFor();assert.equal(await page.getByLabel('Note',{exact:true}).inputValue(),'Keep my draft');
});
test('Blackout persists and synchronizes; one click hides and two restore without losing the draft', {timeout:30000},async t=>{
  const {page,context}=await openPanel(t);
  await page.evaluate(()=>chrome.storage.session.set({commentDraft:{url:'https://example.test/#:~:text=quote',title:'Title',requestId:crypto.randomUUID()}}));
  await page.getByLabel('Note',{exact:true}).fill('Sensitive draft');
  await page.locator('#privacy-toggle').click();assert.equal(await page.locator('.panel-body').isVisible(),false);
  const other=await context.newPage();await other.goto(page.url());await other.waitForFunction(()=>!document.querySelector('#privacy-toggle')?.disabled);
  assert.equal(await other.locator('.panel-body').isVisible(),false);
  await other.locator('#privacy-toggle').click();assert.equal(await other.locator('.panel-body').isVisible(),false);
  await other.locator('#privacy-toggle').dblclick();await other.locator('.panel-body').waitFor();await page.locator('.panel-body').waitFor();
  assert.equal(await page.getByLabel('Note',{exact:true}).inputValue(),'Sensitive draft');
});
test('Failed privacy writes keep notes hidden and a failed language write keeps the selected language', {timeout:30000},async t=>{
  const {page}=await openPanel(t);
  await page.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await page.evaluate(()=>{chrome.storage.local.set=async()=>{throw Error('Storage unavailable');};});
  await chooseLanguage(page,'ja');await page.getByRole('alert').filter({hasText:'Could not save the language'}).waitFor();
  assert.equal(await page.locator('#extension-language').getAttribute('data-value'),'auto');
  await page.evaluate(()=>{chrome.storage.session.set=async()=>{throw Error('Storage unavailable');};});
  await page.locator('#privacy-toggle').click();await page.getByRole('alert').filter({hasText:'Could not save visibility'}).waitFor();
  assert.equal(await page.locator('.panel-body').isVisible(),false);
  await page.locator('#privacy-toggle').dblclick();assert.equal(await page.locator('.panel-body').isVisible(),false);
});


for (const locale of ['en-US','ja-JP']) test(`Initialization explains the one-time permission and preserves a draft on denial (${locale})`, {timeout:30000}, async t=>{
  const {page}=await openPanel(t,locale);
  await page.evaluate(()=>chrome.storage.session.set({commentDraft:{url:'https://example.test/#:~:text=quote',title:'Page title',requestId:crypto.randomUUID()}}));
  const help=page.locator('.permission-help');await help.waitFor();
  assert.match(await help.innerText(),locale.startsWith('ja')?/一度だけ/:/only needed once/);
  // Preserve the denial path without invoking a native Chrome permission dialog in CI.
  await page.evaluate(()=>{chrome.permissions.request=async()=>false;});
  await page.locator('#comment-body').fill('Keep this draft');
  assert.equal(await page.locator('form button[type=submit]').isDisabled(),true);
  await page.locator('#initialize-notes').click();
  await page.getByRole('alert').waitFor();
  assert.ok(await help.isVisible());assert.equal(await page.locator('#comment-body').inputValue(),'Keep this draft');
});

for(const [locale,language,title] of [
  ['es-MX','es','Configuración','Notas de todas las páginas'],
  ['zh-CN','zh','设置','所有页面的笔记'],
  ['la','la','Optiones','Notae ex omnibus paginis'],
]) test(`Automatic and explicit ${language} settings persist and fit a narrow panel`,{timeout:30000},async t=>{
  const {page}=await openPanel(t,locale);
  await page.locator('#initialize-notes').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),language);
  assert.equal(await page.locator('#page-comments').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.locator('#settings-toggle').click();await page.getByRole('heading',{name:title,exact:true}).waitFor();
  const select=page.locator('#extension-language');assert.equal(await select.getAttribute('data-value'),'auto');
  await openLanguageMenu(page);
  for(const label of ['English','日本語','Español','简体中文','Latina']) assert.equal(await page.getByRole('menuitemradio',{name:label,exact:true}).count(),1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement===document.getElementById('extension-language') && document.getElementById('extension-language').getAttribute('aria-expanded')==='false');
  assert.equal(await page.locator('#settings').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await page.screenshot({path:`/tmp/inscribo-settings-${language}.png`});
  await chooseLanguage(page,'en');await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  await chooseLanguage(page,language);await page.getByRole('heading',{name:title,exact:true}).waitFor();
  await page.reload();await page.locator('#initialize-notes').waitFor();
  await page.locator('#settings-toggle').click();assert.equal(await select.getAttribute('data-value'),language);
});


test('Language menu supports keyboard selection, Escape and blackout without leaking its popup', {timeout:30000},async t=>{
  const {page}=await openPanel(t);await page.locator('#settings-toggle').click();
  const trigger=page.locator('#extension-language');
  await trigger.focus();await page.keyboard.press('ArrowDown');
  const menu=page.getByRole('menu');await menu.waitFor();
  await page.waitForFunction(()=>document.activeElement===document.querySelector('.language-menu'));
  await menu.evaluate(async()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.keyboard.press('End');await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.documentElement.lang==='zh');
  assert.equal(await trigger.getAttribute('data-value'),'zh');
  await menu.waitFor({state:'hidden'});
  await openLanguageMenu(page);await page.getByRole('menuitemradio',{name:'简体中文',exact:true}).waitFor();
  assert.equal(await page.getByRole('menuitemradio',{name:'简体中文',exact:true}).getAttribute('aria-checked'),'true');
  await menu.screenshot({path:'/tmp/inscribo-language-menu.png'});
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement===document.getElementById('extension-language') && document.getElementById('extension-language').getAttribute('aria-expanded')==='false');
  assert.equal(await trigger.getAttribute('data-value'),'zh');
  await menu.waitFor({state:'hidden'});
  await openLanguageMenu(page);await menu.waitFor();
  await page.evaluate(()=>chrome.storage.session.set({privacyMode:true}));
  await page.locator('.panel-body').waitFor({state:'hidden'});assert.equal(await menu.isVisible(),false);
});
