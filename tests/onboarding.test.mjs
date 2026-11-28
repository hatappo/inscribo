import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TUTORIAL_EVENTS, TUTORIAL_KEYS, TUTORIAL_STATE_KEYS, TUTORIAL_CELEBRATION_KEYS, TUTORIAL_STEPS, tutorialCompletion, tutorialSequence, readTutorialCelebrations, readTutorialProgress, recordTutorialEvent, tutorialStep} from '../extension/comments/onboarding.ts';

test('Five tutorial steps follow readiness and successful actions in order', () => {
  assert.deepEqual(TUTORIAL_STEPS.map(step=>step.id), ['initialize',...Object.keys(TUTORIAL_EVENTS)]);
  const progress = readTutorialProgress({});
  assert.equal(tutorialStep(false, progress), 'initialize');
  for (const event of Object.keys(TUTORIAL_EVENTS)) {
    assert.equal(tutorialStep(true, progress), event);
    progress[event] = true;
  }
  assert.equal(tutorialStep(true, progress), null);
  assert.equal(tutorialStep(false, progress), 'initialize');
  assert.equal(readTutorialProgress({tutorialNoteCreated: 'true'}).createdNote, false);
  assert.equal(readTutorialProgress({tutorialNoteCreated: true}).createdNote, true);
  assert.equal(tutorialStep(true, {...progress, openedNote: false}), 'openedNote');
});

test('Tutorial events are idempotent and independent concurrent writes cannot erase progress', async () => {
  const saved = {}, writes = [];
  const storage = {
    async get(key) { return {[key]: saved[key]}; },
    async set(values) { writes.push(values); Object.assign(saved, values); },
  };
  assert.ok((await Promise.all(Object.keys(TUTORIAL_EVENTS).map(event => recordTutorialEvent(storage, event)))).every(Boolean));
  assert.deepEqual(Object.keys(saved).sort(), [...TUTORIAL_KEYS].sort());
  assert.equal(tutorialStep(true, readTutorialProgress(saved)), null);
  await recordTutorialEvent(storage, 'createdNote');
  assert.equal(writes.length, 4);
  assert.ok(writes.every(values => Object.keys(values).length === 1));
});

test('Tutorial storage failures are reported without throwing or resetting other events', async () => {
  for (const stage of ['get', 'set']) {
    const saved = {tutorialNoteOpened: true};
    const storage = {
      async get(key) { if (stage === 'get') throw Error('Offline'); return {[key]: saved[key]}; },
      async set() { throw Error('Offline'); },
    };
    assert.equal(await recordTutorialEvent(storage, 'createdNote'), false);
    assert.deepEqual(saved, {tutorialNoteOpened: true});
  }
});


import {createTutorialState} from '../extension/comments/onboarding-state.ts';
function fixture() {
  const saved={},listeners=new Set(),reads=[],writes=[];
  const changes={addListener:listener=>listeners.add(listener),removeListener:listener=>listeners.delete(listener)};
  const emit=(values,area='local')=>{for(const listener of listeners)listener(values,area);};
  const storage={
    async get(keys){reads.push(keys);return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key,saved[key]]));},
    async set(values){writes.push(values);Object.assign(saved,values);emit(Object.fromEntries(Object.entries(values).map(([key,newValue])=>[key,{newValue}])));},
  };
  const tutorial=createTutorialState(storage,changes);let snapshot;
  tutorial.subscribe(value=>snapshot=value);
  return {tutorial,storage,saved,listeners,emit,reads,writes,get snapshot(){return snapshot;}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('Panel tutorial state coalesces duplicate events and avoids reads after completion',async()=>{
  const f=fixture(),stop=f.tutorial.start();await settle();
  assert.equal(f.snapshot.loaded,true);assert.deepEqual(f.reads,[TUTORIAL_STATE_KEYS]);
  await Promise.all([f.tutorial.record('openedNote'),f.tutorial.record('openedNote')]);
  assert.equal(f.writes.length,1);assert.equal(f.reads.length,2);
  await f.tutorial.record('openedNote');assert.equal(f.reads.length,2);
  f.emit({tutorialSettingsOpened:{newValue:true}});assert.equal(f.snapshot.progress.openedSettings,true);
  const before=f.snapshot;
  f.emit({languagePreference:{newValue:'ja'}});assert.equal(f.snapshot,before);
  f.emit({tutorialNoteCreated:{newValue:true}},'session');assert.equal(f.snapshot.progress.createdNote,false);
  stop();assert.equal(f.listeners.size,0);
});

test('Initial tutorial reads cannot erase newer events and disposed reads cannot update a panel',async()=>{
  const f=fixture();let resolve;
  f.storage.get=()=>new Promise(done=>resolve=done);
  const stop=f.tutorial.start();
  f.emit({tutorialNoteCreated:{newValue:true}});
  resolve({tutorialNoteCreated:false});await settle();assert.equal(f.snapshot.progress.createdNote,true);
  stop();
  const stopAgain=f.tutorial.start();stopAgain();const before=f.snapshot;
  resolve({tutorialSettingsOpened:true});await settle();assert.equal(f.snapshot,before);
});

test('Panel tutorial state reports failures without completing the event and retries cleanly',async()=>{
  const f=fixture(),stop=f.tutorial.start();await settle();
  const set=f.storage.set;f.storage.set=async()=>{throw Error('Unavailable');};
  assert.equal(await f.tutorial.record('openedNote'),false);assert.equal(f.snapshot.progress.openedNote,false);assert.ok(f.snapshot.error);
  f.storage.set=set;assert.equal(await f.tutorial.record('openedNote'),true);assert.equal(f.snapshot.progress.openedNote,true);assert.equal(f.snapshot.error,'');
  stop();
});


test('Completion and celebration acknowledgements are separate and survive new panel state',async()=>{
  const f=fixture(),stop=f.tutorial.start();await settle();
  await f.tutorial.record('openedNote');
  assert.equal(tutorialCompletion(true,f.snapshot.progress).openedNote,true);
  assert.equal(f.snapshot.celebrated.openedNote,false);
  await Promise.all([f.tutorial.celebrate('openedNote'),f.tutorial.celebrate('openedNote')]);
  assert.equal(f.snapshot.celebrated.openedNote,true);
  assert.equal(f.writes.filter(values=>TUTORIAL_CELEBRATION_KEYS.openedNote in values).length,1);
  const reads=f.reads.length;await f.tutorial.celebrate('openedNote');assert.equal(f.reads.length,reads);
  stop();
  const next=createTutorialState(f.storage,{addListener:()=>{},removeListener:()=>{}});let snapshot;next.subscribe(value=>snapshot=value);const close=next.start();await settle();
  assert.equal(snapshot.progress.openedNote,true);assert.equal(snapshot.celebrated.openedNote,true);assert.equal(snapshot.celebrated.createdNote,false);close();
});

test('A failed celebration acknowledgement leaves completion intact and can be retried',async()=>{
  const f=fixture(),stop=f.tutorial.start();await settle();await f.tutorial.record('createdNote');
  const set=f.storage.set;f.storage.set=async()=>{throw Error('Unavailable');};
  assert.equal(await f.tutorial.celebrate('createdNote'),false);assert.equal(f.snapshot.progress.createdNote,true);assert.equal(f.snapshot.celebrated.createdNote,false);
  f.storage.set=set;assert.equal(await f.tutorial.celebrate('createdNote'),true);
  assert.equal(f.snapshot.celebrated.createdNote,true);stop();
});


test('Checks wait for every preceding completion and presentation without losing later achievements',()=>{
  const completed=tutorialCompletion(true,readTutorialProgress({tutorialNoteCreated:true,tutorialSettingsOpened:true}));
  const celebrated=readTutorialCelebrations({'tutorialCelebrated:initialize':true});
  let sequence=tutorialSequence(completed,celebrated);
  assert.equal(sequence.next,null);assert.deepEqual(Object.entries(sequence.checked).filter(([,done])=>done).map(([id])=>id),['initialize']);
  assert.equal(completed.createdNote,true);assert.equal(completed.openedSettings,true);
  completed.openedNote=true;
  assert.equal(tutorialSequence(completed,celebrated).next,'openedNote');
  sequence=tutorialSequence(completed,celebrated,['openedNote']);assert.equal(sequence.next,'createdNote');assert.equal(sequence.checked.createdNote,false);
  sequence=tutorialSequence(completed,celebrated,['openedNote','createdNote']);assert.equal(sequence.next,null);assert.equal(sequence.checked.createdNote,true);assert.equal(sequence.checked.openedSettings,false);
  completed.changedVisibility=true;assert.equal(tutorialSequence(completed,celebrated,['openedNote','createdNote']).next,'changedVisibility');
  sequence=tutorialSequence(completed,celebrated,['openedNote','createdNote','changedVisibility']);assert.equal(sequence.next,'openedSettings');
});

test('A previously acknowledged later step cannot show a check across an incomplete predecessor',()=>{
  const completed=tutorialCompletion(true,readTutorialProgress({tutorialSettingsOpened:true}));
  const celebrated=readTutorialCelebrations({'tutorialCelebrated:initialize':true,'tutorialCelebrated:openedSettings':true});
  const sequence=tutorialSequence(completed,celebrated);assert.equal(sequence.checked.openedSettings,false);assert.equal(sequence.next,null);
});
