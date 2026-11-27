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
  const manifest=JSON.parse(readFileSync(path.join(output,'manifest.json'),'utf8'));
  assert.equal(manifest.name,'Inscribo');assert.equal(manifest.version,JSON.parse(readFileSync('package.json','utf8')).version);
  assert.deepEqual(manifest.permissions.toSorted(),['activeTab','contextMenus','scripting','sidePanel','storage']);
  assert.deepEqual(manifest.optional_permissions,['bookmarks']);assert.deepEqual(manifest.host_permissions,['http://*/*','https://*/*']);
  assert.equal(manifest.content_scripts,undefined);assert.match(manifest.content_security_policy.extension_pages,/frame-src 'none'/);
  assert.equal(manifest.externally_connectable,undefined);
  for(const [size,file] of Object.entries(manifest.icons)) {const data=readFileSync(path.join(output,file));assert.equal(data.readUInt32BE(16),Number(size));assert.equal(data.readUInt32BE(20),Number(size));}
});
test('The standalone panel opens directly to notes without any connection setup or network request', {timeout:30000},async t=>{
  const {page,requests}=await openPanel(t,'ja-JP');
  await page.getByRole('heading',{name:'ページコメント',exact:true}).waitFor();
  assert.equal(await page.title(),'Inscribo');assert.equal(await page.locator('iframe').count(),0);
  assert.equal(await page.getByRole('radio').count(),3);
  await page.getByRole('button',{name:'Inscribo の設定',exact:true}).click();
  await page.getByLabel('表示言語',{exact:true}).waitFor();
  assert.equal(await page.locator('#settings input,#settings textarea').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(requests,[]);
  await page.screenshot({path:'/tmp/inscribo-settings.png'});
});
test('Language settings persist, synchronize panels and keep the editor draft intact', {timeout:30000},async t=>{
  const {page,context}=await openPanel(t);
  await page.evaluate(()=>chrome.storage.session.set({commentDraft:{url:'https://example.test/#:~:text=quote',title:'Page title',requestId:crypto.randomUUID()}}));
  await page.getByLabel('Comment',{exact:true}).fill('Keep my draft');
  await page.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await page.getByLabel('Language',{exact:true}).selectOption('ja');
  await page.getByRole('heading',{name:'Inscribo の設定',exact:true}).waitFor();
  await page.getByRole('button',{name:'設定を閉じる',exact:true}).click();assert.equal(await page.getByLabel('コメント',{exact:true}).inputValue(),'Keep my draft');
  const other=await context.newPage();await other.goto(page.url());await other.getByRole('heading',{name:'ページコメント',exact:true}).waitFor();
  await other.getByRole('button',{name:'Inscribo の設定',exact:true}).click();await other.getByLabel('表示言語',{exact:true}).selectOption('en');
  await page.getByLabel('Comment',{exact:true}).waitFor();assert.equal(await page.getByLabel('Comment',{exact:true}).inputValue(),'Keep my draft');
});
test('Blackout persists and synchronizes; one click hides and two restore without losing the draft', {timeout:30000},async t=>{
  const {page,context}=await openPanel(t);
  await page.evaluate(()=>chrome.storage.session.set({commentDraft:{url:'https://example.test/#:~:text=quote',title:'Title',requestId:crypto.randomUUID()}}));
  await page.getByLabel('Comment',{exact:true}).fill('Sensitive draft');
  await page.locator('#privacy-toggle').click();assert.equal(await page.locator('.panel-body').isVisible(),false);
  const other=await context.newPage();await other.goto(page.url());await other.waitForFunction(()=>!document.querySelector('#privacy-toggle')?.disabled);
  assert.equal(await other.locator('.panel-body').isVisible(),false);
  await other.locator('#privacy-toggle').click();assert.equal(await other.locator('.panel-body').isVisible(),false);
  await other.locator('#privacy-toggle').dblclick();await other.locator('.panel-body').waitFor();await page.locator('.panel-body').waitFor();
  assert.equal(await page.getByLabel('Comment',{exact:true}).inputValue(),'Sensitive draft');
});
test('Failed privacy writes keep notes hidden and a failed language write keeps the selected language', {timeout:30000},async t=>{
  const {page}=await openPanel(t);
  await page.getByRole('button',{name:'Inscribo settings',exact:true}).click();
  await page.evaluate(()=>{chrome.storage.local.set=async()=>{throw Error('Storage unavailable');};});
  await page.getByLabel('Language',{exact:true}).selectOption('ja');await page.getByRole('alert').filter({hasText:'Could not save the language'}).waitFor();
  assert.equal(await page.getByLabel('Language',{exact:true}).inputValue(),'auto');
  await page.evaluate(()=>{chrome.storage.session.set=async()=>{throw Error('Storage unavailable');};});
  await page.locator('#privacy-toggle').click();await page.getByRole('alert').filter({hasText:'Could not save visibility'}).waitFor();
  assert.equal(await page.locator('.panel-body').isVisible(),false);
  await page.locator('#privacy-toggle').dblclick();assert.equal(await page.locator('.panel-body').isVisible(),false);
});
