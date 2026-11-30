import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup, storedBookmarks, selectMode} from './fixtures.mjs';

test('Initialization adds one editable README example and never re-adds it after deletion', {timeout:30000}, async t=>{
  const {panel,worker}=await setup(t,'en-US',false,false,true,{tutorialCelebrated:true});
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
  await panel.locator('#initialize-notes').waitFor({state:'detached'});
  await panel.locator('.comment-row').click();await panel.locator('#comment-body').fill('My own example');
  await panel.getByRole('button',{name:'Save note',exact:true}).click();await panel.getByRole('status').filter({hasText:'Saved'}).waitFor();
  assert.equal((await storedBookmarks(panel))[0].title,'My own example');
  panel.once('dialog',dialog=>dialog.accept());await panel.getByRole('button',{name:'Delete',exact:true}).click();
  await panel.locator('.empty-notes').waitFor();
  assert.equal((await panel.evaluate(()=>chrome.runtime.sendMessage({type:'inscribo:comments',operation:'initialize-storage'}))).ok,true);
  await panel.reload();await panel.locator('.empty-notes').waitFor();assert.equal((await storedBookmarks(panel)).length,0);
});

test('The five-step tutorial records actions, survives reload, and keeps the toolbar at the bottom', {timeout:40000}, async t=>{
  const {panel,context,capture}=await setup(t,'en-US',false,false,true,{tutorialCelebrated:true});
  await panel.setViewportSize({width:360,height:700});
  const step=()=>panel.locator('.tutorial-step[aria-current=step]');
  await step().getByRole('heading',{name:'Initialize Inscribo',exact:true}).waitFor();
  assert.equal(await panel.locator('#notes-heading').count(),0);
  assert.equal(await panel.locator('#note-search').count(),0);
  const header = panel.getByRole('banner');
  assert.equal((await header.boundingBox()).y,0);
  for (const id of ['refresh-bookmarks','privacy-toggle','settings-toggle']) {
    assert.equal(await header.locator('#'+id).isVisible(),true);
  }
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
  const {panel}=await setup(t,'en-US',false,false,true,{tutorialCelebrated:true});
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

test('A failed tutorial milestone never blocks note editing and can be retried', {timeout:30000}, async t=>{
  const {panel}=await setup(t,'en-US',false,false,true,{tutorialCelebrated:true});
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

for (const reveal of ['marker','expanded','link']) test(`Viewing a saved note via ${reveal} completes opening without completing creation`, {timeout:30000},async t=>{
  const {page,panel,worker,tabId}=await setup(t,'en-US',true,false,false,{tutorialCelebrated:true});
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
