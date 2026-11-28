// Run npm run build first. Capture only relevant controls, using disposable data.
// Native Chrome menus are unavailable in headless mode; the guide labels its menu diagram explicitly.
import {Resvg} from '@resvg/resvg-js';
import {chromium} from 'playwright';
import {mkdtemp, mkdir, rm, cp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const output = path.resolve('extension/.output/chrome-mv3');
const profile = await mkdtemp(path.join(tmpdir(), 'inscribo-tutorial-'));
const fixture = path.join(profile, 'extension');
const assets = path.resolve('extension/assets/tutorial');
let context;
try {
  await cp(output, fixture, {recursive:true});
  const manifestPath = path.join(fixture, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // Grant only in the isolated capture build, without native permission dialogs.
  manifest.permissions.push('bookmarks'); manifest.optional_permissions = [];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const backgroundPath = path.join(fixture, manifest.background.service_worker);
  await writeFile(backgroundPath, `globalThis.captureMenuClicks=[];const captureListener=chrome.contextMenus.onClicked.addListener.bind(chrome.contextMenus.onClicked);chrome.contextMenus.onClicked.addListener=listener=>{globalThis.captureMenuClicks.push(listener);captureListener(listener);};\n` + await readFile(backgroundPath,'utf8'));
  context = await chromium.launchPersistentContext(profile, {channel:'chromium', headless:true, locale:'en-US', colorScheme:'light', viewport:{width:320,height:900}, deviceScaleFactor:2, args:['--disable-extensions-except='+fixture, '--load-extension='+fixture]});
  await context.route(/^https?:/, route=>route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  // Supply the GitHub artwork in this isolated screenshot fixture; never visit the live site.
  const favicon = new Resvg(await readFile('extension/assets/github.svg','utf8'),{fitTo:{mode:'width',value:32}}).render().asPng();
  await context.route('https://github.com/**', route=>route.fulfill(route.request().url().endsWith('/favicon.ico') ? {contentType:'image/png',body:Buffer.from(favicon)} : {contentType:'text/html',body:'<!doctype html><html><head><title>Inscribo</title><link rel="icon" href="/favicon.ico"></head><body style="margin:80px;font:16px system-ui"><p>Private notes in the margins of the web, saved as ordinary Chrome bookmarks.</p><p id="capture-quote">An interesting idea</p></body></html>'}));
  const documentPage = await context.newPage();
  await documentPage.goto(manifest.homepage_url);
  const page = await context.newPage();
  await page.goto('chrome-extension://'+id+'/sidepanel.html');
  await page.locator('#initialize-notes').waitFor();
  await page.waitForFunction(()=>document.querySelector('input[value=markers]')?.checked && !document.querySelector('input[value=markers]')?.disabled);
  await mkdir(assets,{recursive:true});
  await page.locator('.comment-display-control').screenshot({path:path.join(assets,'footer-controls.png'),animations:'disabled'});
  await page.evaluate(()=>chrome.storage.local.set({languagePreference:'en'}));
  await page.locator('#initialize-notes').click();
  await page.locator('.comment-row').waitFor();
  // Headless Chrome does not populate its favicon cache reliably. Use the bundled
  // GitHub artwork for this fixture's favicon, keeping the production row layout.
  await page.locator('.comment-row .favicon').evaluate(async (element, source) => {const image = new Image(16,16);image.src=source;image.alt='';await image.decode();element.replaceChildren(image);}, 'data:image/png;base64,'+Buffer.from(favicon).toString('base64'));
  await page.locator('.comment-row').screenshot({path:path.join(assets,'open-note.png'),animations:'disabled'});
  await documentPage.locator('#capture-quote').evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const selected=getSelection();selected.removeAllRanges();selected.addRange(range);});
  await worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(tab=>tab.url===url);for(const listener of globalThis.captureMenuClicks)listener({menuItemId:'inscribo-add-comment',frameId:0,editable:false},tab);},manifest.homepage_url);
  await documentPage.locator('.bubble textarea').fill('An idea to revisit.\n#reading');
  await documentPage.locator('.bubble:visible').screenshot({path:path.join(assets,'write-note.png'),animations:'disabled'});
  await page.locator('#settings-toggle').click();
  await page.getByRole('button',{name:'Choose emoji',exact:true}).click();
  await page.locator('#marker-emoji').fill('🌻');
  await page.getByRole('button',{name:'Use emoji',exact:true}).click();
  await page.locator('.marker-preview img').waitFor();
  await page.getByRole('dialog',{name:'Choose emoji',exact:true}).waitFor({state:'detached'});
  await page.locator('.icon-actions').scrollIntoViewIfNeeded();
  const icons = await page.locator('.icon-actions').boundingBox();
  const emoji = await page.locator('.icon-reset').boundingBox();
  await page.mouse.move(0,0);
  await page.screenshot({path:path.join(assets,'customize-icon.png'),clip:{x:icons.x-2,y:icons.y-2,width:icons.width+4,height:emoji.y+emoji.height-icons.y+4},animations:'disabled'});
} finally { await context?.close(); await rm(profile,{recursive:true,force:true}); }
