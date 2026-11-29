import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup} from './fixtures.mjs';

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
