// Real product captures in a disposable profile; never read the user's browser data.
import assert from 'node:assert/strict';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = path.join(root, 'extension/.output/chrome-mv3');
const destination = path.join(root, 'store/.output');
const profile = await mkdtemp(path.join(tmpdir(), 'inscribo-store-'));
const fixture = path.join(profile, 'extension');
const articleUrl = 'https://fieldnotes.example/reading';
const inventory = [];
let context;
// An interrupted generation must not leave a valid inventory for stale images.
await rm(path.join(destination, 'metadata.json'), {force:true});
const image = buffer => 'data:image/png;base64,' + buffer.toString('base64');
async function save(file, buffer) {
  const target = path.join(destination, file);
  await mkdir(path.dirname(target), {recursive:true});
  await writeFile(target, buffer);
  inventory.push({file, width:buffer.readUInt32BE(16), height:buffer.readUInt32BE(20), sha256:createHash('sha256').update(buffer).digest('hex')});
}
const style = `*{box-sizing:border-box}body{margin:0;background:#f5f0e5;color:#37372e;font-family:Arial,sans-serif}.heading{height:142px;padding:31px 40px 0;position:relative}.eyebrow{font-size:11px;letter-spacing:2px;color:#89713f;text-transform:uppercase;margin-bottom:13px}h1{font:36px/1.1 Georgia,serif;margin:0;letter-spacing:-1px}.brand{position:absolute;right:40px;top:51px;font:italic 30px Georgia,serif;color:#987039}.screens{display:flex;gap:24px;margin:0 40px}.capture{display:block;object-fit:cover;object-position:top;border:0;outline:1px solid #d9d1c0;border-radius:12px;box-shadow:0 7px 22px #50432910}.foot{position:absolute;bottom:16px;left:40px;color:#857b69;font-size:11px}`;
async function compose(page, file, title, eyebrow, left, right) {
  await page.setViewportSize({width:1280, height:800});
  await page.setContent(`<style>${style}</style><header class="heading"><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><span class="brand">Inscribo</span></header><main class="screens"><img class="capture" width="816" height="610" src="${image(left)}"><img class="capture" width="360" height="610" src="${image(right)}"></main><div class="foot">Actual extension and browser captures · Example notes</div>`);
  await page.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
  await save(file, await page.screenshot());
}
try {
  await cp(build, fixture, {recursive:true});
  const manifestPath = path.join(fixture, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  // Only this disposable capture copy bypasses the native permission prompt.
  manifest.permissions.push('bookmarks');
  manifest.optional_permissions = manifest.optional_permissions.filter(permission=>permission!=='bookmarks');
  await writeFile(manifestPath, JSON.stringify(manifest));
  context = await chromium.launchPersistentContext(profile, {
    channel:'chromium', headless:true, locale:'en-US', colorScheme:'light',
    viewport:{width:816, height:610}, deviceScaleFactor:1,
    args:['--disable-extensions-except='+fixture, '--load-extension='+fixture, '--lang=en-US'],
  });
  // No live websites, personal notes, or accounts are involved in asset generation.
  await context.route(/^https?:/, route=>route.abort());
  const article = await readFile(path.join(root,'store/fixtures/article.html'),'utf8');
  await context.route('https://fieldnotes.example/**', route=>route.fulfill({contentType:'text/html', body:article}));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  const panel = await context.newPage();
  await panel.setViewportSize({width:360,height:610});
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'setup-storage'}))).ok,true);
  await panel.evaluate(()=>chrome.storage.local.set({
    languagePreference:'en',commentDisplayMode:'expanded',
    tutorialNoteOpened:true,tutorialNoteCreated:true,tutorialVisibilityChanged:true,tutorialSettingsOpened:true,
    'tutorialCelebrated:initialize':true,'tutorialCelebrated:openedNote':true,
    'tutorialCelebrated:createdNote':true,'tutorialCelebrated:changedVisibility':true,'tutorialCelebrated:openedSettings':true,
  }));
  const folderId = await panel.evaluate(async()=> (await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId);
  await panel.evaluate(async({folderId,articleUrl})=>{
    const notes = [
      ['https://garden.example/slow-mornings#:~:text=Start%20small', 'Start with one small thing.  #ideas #everyday'],
      ['https://studio.example/quiet-design#:~:text=Design%20for%20attention', 'A calmer page leaves room to think.  #design #reading'],
      [articleUrl+'#:~:text=Leave%20a%20little%20room%20for%20your%20own%20thoughts.', 'A place for the thoughts between the lines.  Come back to this when starting something new.  #reading #ideas'],
    ];
    for (const [url,title] of notes) await chrome.bookmarks.create({parentId:folderId,url,title});
  },{folderId,articleUrl});
  await panel.reload();
  await panel.locator('.comment-row').first().waitFor();
  const page = await context.newPage();
  await page.goto(articleUrl);
  const tabId = await worker.evaluate(async url=>(await chrome.tabs.query({})).find(tab=>tab.url===url).id,articleUrl);
  await worker.evaluate(tabId=>chrome.scripting.executeScript({target:{tabId},files:['content-scripts/comments.js']}),tabId);
  await page.locator('.bubble').waitFor({state:'visible'});
  await panel.mouse.move(0,0);
  const articleCapture = await page.screenshot({animations:'disabled'});
  const listCapture = await panel.screenshot({animations:'disabled'});
  const canvas = await context.newPage();
  await compose(canvas,'screenshots/01-annotate.png','Keep a thought beside its source.','PERSONAL NOTES, ON THE PAGE',articleCapture,listCapture);
  await panel.locator('#note-search').fill('#read');
  const option = panel.getByRole('option').filter({hasText:'reading'}).first();
  await option.click();
  await panel.waitForFunction(()=>document.querySelectorAll('.comment-row').length===2);
  await panel.mouse.move(0,0);
  await compose(canvas,'screenshots/02-search.png','Find the thought. Keep the context.','SEARCH & HASHTAGS',articleCapture,await panel.screenshot({animations:'disabled'}));
  await panel.locator('#settings-toggle').click();
  await panel.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  const bookmarks = await context.newPage();
  await bookmarks.goto('chrome://bookmarks/?id='+folderId);
  await bookmarks.getByText('A calmer page leaves room to think.',{exact:false}).first().waitFor();
  await compose(canvas,'screenshots/03-bookmarks.png','Your notes are your bookmarks.','NO ACCOUNT. NO SEPARATE BACKEND.',await bookmarks.screenshot({animations:'disabled'}),await panel.screenshot({animations:'disabled'}));
  const shelfId = await worker.evaluate(async articleUrl => {
    const [root] = await chrome.bookmarks.getTree();
    const bar = root.children.find(node => node.folderType === 'bookmarks-bar');
    const shelf = await chrome.bookmarks.create({parentId:bar.id, title:'Reading shelf'});
    const create = (parentId, title, url) => chrome.bookmarks.create({parentId, title, url});
    await create(shelf.id, 'The art of noticing', articleUrl);
    const design = await create(shelf.id, 'Design & attention');
    await create(design.id, 'Quiet design', 'https://studio.example/quiet-design');
    await create(design.id, 'A guide to margins', 'https://studio.example/margins');
    const everyday = await create(shelf.id, 'Everyday observations');
    await create(everyday.id, 'Slow mornings', 'https://garden.example/slow-mornings');
    return shelf.id;
  }, articleUrl);
  await bookmarks.goto('chrome://bookmarks/?id='+shelfId);
  await bookmarks.getByText('The art of noticing',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Bookmarks',exact:true}).click();
  await panel.getByRole('button',{name:'Reading shelf',exact:true}).click();
  const readingLink = panel.getByRole('link',{name:'Slow mornings',exact:true});
  await readingLink.hover();
  await panel.getByRole('tooltip',{name:await readingLink.getAttribute('href'),exact:true}).waitFor();
  await compose(canvas,'screenshots/04-folders.png','Browse your bookmark folders in the side panel.','CHROME BOOKMARKS',
    await bookmarks.screenshot({animations:'disabled'}),await panel.screenshot({animations:'disabled'}));
  const icon = await readFile(path.join(build,manifest.icons['128']));
  await save('icon-128.png',icon);
  for (const [file,width,height,large] of [
    ['promotional/small-440x280.png',440,280,false],
    ['promotional/marquee-1400x560.png',1400,560,true],
  ]) {
    await canvas.setViewportSize({width,height});
    await canvas.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#f5f0e5;color:#3a3c32;font-family:Georgia,serif;overflow:hidden}.copy{position:absolute;left:${large?88:32}px;top:${large?115:30}px;z-index:1}.name{font-style:italic;font-size:${large?90:52}px;color:#987039;letter-spacing:-2px}.tagline{font-size:${large?36:23}px;line-height:1.3;margin-top:${large?25:18}px}.small{font:13px Arial,sans-serif;color:#817253;letter-spacing:.06em;margin-top:${large?30:21}px}.paper{position:absolute;right:${large?75:-45}px;top:${large?68:125}px;width:${large?410:155}px;height:460px;background:#fffdf8;transform:rotate(9deg);border:1px solid #e0d5be;border-radius:8px;padding:55px 40px;box-shadow:0 12px 40px #51401f0d}.line{height:2px;background:#e1d8c5;margin:23px 0}.line.mark{height:20px;background:#ecdcb5;border-bottom:2px solid #ba9148}.note{margin-top:24px;background:#f4e5c4;padding:22px;border-radius:10px;border:1px solid #c6a771;transform:rotate(-9deg);font-size:22px;line-height:1.4}.note img{width:36px;vertical-align:middle}</style><div class="copy"><div class="name">Inscribo</div><div class="tagline">Your thoughts.<br>In the margins.</div><div class="small">SAVED IN YOUR BOOKMARKS</div></div><div class="paper"><div class="line"></div><div class="line"></div><div class="line mark"></div><div class="line"></div>${large?`<div class="note"><img src="${image(icon)}"> A thought worth keeping.</div>`:''}</div>`);
    await canvas.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    await save(file,await canvas.screenshot());
  }
  const version = JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version;
  await writeFile(path.join(destination,'metadata.json'),JSON.stringify({version,revision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),dirty:!!execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim(),generatedAt:new Date().toISOString(),images:inventory},null,2)+'\n');
  console.log(`Generated ${inventory.length} store images in store/.output/ (synthetic data only).`);
} finally {
  await context?.close();
  await rm(profile,{recursive:true,force:true});
}
