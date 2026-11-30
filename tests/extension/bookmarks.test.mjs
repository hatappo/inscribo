import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup, storedBookmarks, selectMode} from './fixtures.mjs';
import {readFileSync} from 'node:fs';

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
  await panel.evaluate(() => {
    const read = chrome.bookmarks.getTree.bind(chrome.bookmarks);
    globalThis.panelTreeReads = 0;
    chrome.bookmarks.getTree = () => { globalThis.panelTreeReads++; return read(); };
  });
  await panel.getByRole('button',{name:'Refresh',exact:true}).click();
  await panel.locator('[data-scope=toast][data-part=root]').filter({hasText:'Notes and bookmarks refreshed.'}).waitFor();
  assert.ok(await worker.evaluate(()=>globalThis.testReadCount)>before);
  assert.ok(await panel.evaluate(()=>globalThis.panelTreeReads)>0);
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
