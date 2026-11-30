import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup, storedBookmarks, selectMode, fixtureUrl} from './fixtures.mjs';
import {chooseLanguage} from './language-picker.mjs';
import {readFileSync} from 'node:fs';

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

test('This page and its badge group hash routes while opening notes at the saved route', {timeout:40000}, async t => {
  const {panel, worker, page, tabId, context} = await setup(t);
  const base = fixtureUrl + '?document=1';
  const quote = ':~:text=a%20thoughtful%20comment';
  const inboxNote = base + '#/inbox' + quote;
  const sentNote = base + '#/sent' + quote;
  await page.goto(base + '#/inbox');
  await panel.evaluate(async entries => {
    const {commentBookmarkFolderId:parentId} = await chrome.storage.local.get('commentBookmarkFolderId');
    for (const [url, title] of entries) await chrome.bookmarks.create({parentId, url, title});
  }, [[inboxNote, 'Inbox note'], [sentNote, 'Sent note'], [fixtureUrl + '?document=2#/inbox' + quote, 'Other document']]);
  await worker.evaluate(tabId => chrome.tabs.update(tabId, {active:true}), tabId);
  await panel.locator('#note-scope-page').click();
  await panel.getByText(base, {exact:true}).waitFor();
  await panel.waitForFunction(() => document.querySelectorAll('.comment-row').length === 2);
  assert.deepEqual((await panel.locator('.comment-preview').allTextContents()).sort(), ['Inbox note','Sent note']);
  await panel.waitForFunction(async id => (await chrome.action.getBadgeText({tabId:id})) === '2', tabId);

  // The same quote occurs in both routes. Only the note for this route is rendered.
  await selectMode(panel,'expanded');
  await page.locator('.bubble:visible').filter({hasText:'Inbox note'}).waitFor();
  assert.equal(await page.locator('.bubble:visible').count(),1);
  const opened = context.waitForEvent('page');
  await panel.locator('.comment-list li').filter({hasText:'Sent note'}).getByRole('link',{name:'Open note on page'}).click();
  const target = await opened;
  await target.waitForURL(sentNote);
  await target.locator('.bubble:visible').filter({hasText:'Sent note'}).waitFor();
  assert.equal(await target.locator('.bubble:visible').count(),1);
  await target.getByRole('button',{name:'Edit',exact:true}).click();
  await target.locator('.bubble textarea').fill('Edited sent note');
  await target.getByRole('button',{name:'Save note',exact:true}).click();
  await target.locator('.bubble .body').filter({hasText:'Edited sent note'}).waitFor();
  const saved = await storedBookmarks(panel);
  assert.equal(saved.find(node => node.url === sentNote)?.title,'Edited sent note');
  assert.equal(saved.find(node => node.url === inboxNote)?.title,'Inbox note');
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
  const activeScope = panel.getByRole('radio',{name:'This page',exact:true});
  assert.equal(await activeScope.isChecked(),true);
  assert.equal(await activeScope.evaluate(el=>el===document.activeElement),true);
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
  assert.equal(await panel.getByRole('heading',{name:'Saved notes',exact:true}).count(),0);
  await worker.evaluate(tabId=>chrome.tabs.update(tabId,{active:true}),tabId);
  await panel.waitForFunction(()=>document.querySelector('.scope-context')?.textContent.includes('reading.example.test'));
  await panel.setViewportSize({width:320,height:850});
  for (const scope of ['page','all']) {
    await panel.locator('#note-scope-'+scope).click();
    const layout = await panel.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const row = box('.scope-summary'), control = box('.scope-control'), count = box('.count-summary');
      const label = document.querySelector('.scope-context'), context = label.getBoundingClientRect();
      const center = rect => rect.top + rect.height / 2;
      return {
        inline: control.right <= context.left && context.right <= count.left,
        aligned: Math.abs(center(control)-center(count)) < 1 && Math.abs(center(context)-center(count)) < 1,
        edges: Math.abs(row.left-control.left) < 1 && Math.abs(row.right-count.right) < 1,
        truncated: label.scrollWidth > label.clientWidth,
        overflow: document.querySelector('#page-comments').scrollWidth > document.querySelector('#page-comments').clientWidth
      };
    });
    assert.ok(layout.inline && layout.aligned && layout.edges && !layout.overflow, JSON.stringify(layout));
    if (scope === 'page') {
      assert.ok(layout.truncated);
      await panel.locator('.scope-context').hover();
      await panel.getByRole('tooltip',{name:fixtureUrl,exact:true}).waitFor();
    }
  }
  assert.equal(await panel.locator('#note-search').count(),0);
  await panel.locator('.scope-control').evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(animation=>animation.finished.catch(()=>{})));});
  await panel.screenshot({path:'/tmp/inscribo-search-count-position.png'});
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

test('Japanese empty states distinguish All, This page and a filtered result', {timeout:30000}, async t=>{
  const {panel}=await setup(t,'ja-JP');
  await panel.setViewportSize({width:320,height:700});
  await panel.getByText('まだノートはありません。',{exact:true}).waitFor();
  assert.ok(await panel.locator('.scope-context').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.equal(await panel.locator('#note-search').count(),0);
  assert.equal(await panel.locator('#note-scope-page').innerText(),'ページ内');
  await panel.locator('#note-scope-page').click();
  assert.ok(await panel.getByRole('radio',{name:'ページ内',exact:true}).isChecked());
  await panel.getByText('このページにノートはありません。',{exact:true}).waitFor();
  assert.equal(await panel.locator('#note-search').count(),0);
  await panel.evaluate(async()=>{
    const parentId=(await chrome.storage.local.get('commentBookmarkFolderId')).commentBookmarkFolderId;
    await chrome.bookmarks.create({parentId,title:'A test note',url:'https://reading.example.test/comments-fixture#:~:text=quote'});
  });
  await panel.locator('#note-scope-all').click();await panel.locator('.comment-row').waitFor();
  await panel.locator('#note-search').fill('not-found');
  await panel.getByText('一致するノートはありません。',{exact:true}).waitFor();
});
