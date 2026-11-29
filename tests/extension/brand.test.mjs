import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup} from './fixtures.mjs';

test('Footer wordmark advances once per hover with localized glosses, stable layout and reduced-motion support', {timeout:50000},async t=>{
  const {panel}=await setup(t,'en-US',true,false,false,{clock:true});
  await panel.clock.pauseAt(await panel.evaluate(()=>Date.now()+100));
  await panel.setViewportSize({width:320,height:800});
  await panel.emulateMedia({reducedMotion:'no-preference'});
  const brand=panel.getByRole('img',{name:'Inscribo',exact:true}),word=brand.locator('.word'),gloss=panel.locator('.anagram-tooltip');
  const footer=await panel.locator('.extension-footer').boundingBox(),before=await brand.boundingBox();
  await brand.hover();await panel.clock.runFor(250);
  assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  await panel.mouse.move(0,0);await panel.clock.runFor(900);
  assert.equal(await word.getAttribute('data-word'),'Inscribo','A passing pointer must not advance the sequence');
  const phrases=[['coIn ribs','A coin and ribs'],['Icon ribs','An icon and ribs'],['born Icis','Icis is born (an invented name)'],['Boric Sin','Sin of boric acid'],['bIn coirs','A bin and coconut fibres'],['crib ions','A crib and ions'],['corn ibis','Corn and an ibis'],['sonic rib','A rib of sound'],['bicornis','Two-horned (Latin)'],['coIn ribs','A coin and ribs']];
  for(const [index,[phrase,meaning]] of phrases.entries()) {
    await brand.hover();
    await panel.clock.runFor(800);
    await panel.waitForFunction(phrase=>document.querySelector('.brand .word')?.getAttribute('data-word')===phrase,phrase);
    const letters=await word.locator('.letter').evaluateAll(elements=>elements.map(el=>(el.classList.contains('word-start')?' ':'')+el.textContent).join(''));
    assert.equal(letters,phrase);
    assert.equal(letters.replaceAll(' ','').toLowerCase().split('').sort().join(''),'bciinors');
    await panel.clock.runFor(700);
    await gloss.getByText(meaning,{exact:true}).waitFor();
    assert.equal(await gloss.getAttribute('role'),'tooltip');
    assert.equal(await gloss.innerText(),meaning);
    assert.deepEqual(await gloss.evaluate(el=>{const style=getComputedStyle(el);return [style.borderLeftWidth,style.borderRightWidth];}),['1px','1px']);
    assert.equal(await brand.getAttribute('aria-describedby'),await gloss.getAttribute('id'));
    const bounds=await gloss.boundingBox();assert.ok(bounds.x>=0 && bounds.x+bounds.width<=320 && bounds.y>=0);
    assert.deepEqual(await brand.boundingBox(),before);assert.deepEqual(await panel.locator('.extension-footer').boundingBox(),footer);
    if(index===0) {
      await panel.clock.runFor(2800);
      assert.equal(await word.getAttribute('data-word'),phrase,'Holding a hover must not advance again');
      await panel.screenshot({path:'/tmp/inscribo-anagram-gloss.png'});
      await panel.keyboard.press('Escape');await gloss.waitFor({state:'detached'});
      assert.equal(await word.getAttribute('data-word'),phrase);
    }
    await panel.mouse.move(0,0);await panel.clock.runFor(750);
    assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  }
  await panel.evaluate(()=>chrome.storage.local.set({languagePreference:'ja'}));
  await brand.hover();await panel.clock.runFor(1500);await gloss.getByText('アイコンと肋骨',{exact:true}).waitFor();
  await panel.screenshot({path:'/tmp/inscribo-anagram-gloss-ja.png'});
  await panel.emulateMedia({reducedMotion:'reduce'});
  // Media-query changes are browser events, not events driven by the virtual clock.
  await panel.waitForFunction(()=>document.querySelector('.brand .word')?.getAttribute('data-word')==='Inscribo');
  await panel.clock.runFor(1600);
  assert.equal(await word.getAttribute('data-word'),'Inscribo');assert.equal(await gloss.count(),0);
  assert.equal(await brand.evaluate(el=>el.getAnimations({subtree:true}).length),0);
});
