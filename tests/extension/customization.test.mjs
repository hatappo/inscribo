import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup, storedBookmarks, selectMode, fixtureUrl} from './fixtures.mjs';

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
