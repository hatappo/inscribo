import {TUTORIAL_EVENTS, TUTORIAL_STATE_KEYS, TUTORIAL_CELEBRATION_KEYS, TUTORIAL_WARNING, readTutorialProgress, readTutorialCelebrations, recordTutorialEvent, recordTutorialCelebration, type TutorialEvent, type TutorialProgress, type TutorialCompletion, type TutorialStepId} from './onboarding.ts';

type Snapshot = {loaded: boolean; progress: TutorialProgress; celebrated: TutorialCompletion; error: string};
type ChangeListener = (changes: Record<string, {newValue?: unknown}>, area: string) => void;
interface Storage {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}
interface Changes {
  addListener(listener: ChangeListener): void;
  removeListener(listener: ChangeListener): void;
}
/** One subscribable state per panel; action sites only report successful events. */
export function createTutorialState(storage: Storage, changes: Changes) {
  let state: Snapshot = {loaded: false, progress: readTutorialProgress({}), celebrated: readTutorialCelebrations({}), error: ''};
  let active = false, generation = 0;
  const subscribers = new Set<(value: Snapshot) => void>();
  const pending = new Map<string, Promise<boolean>>();
  function update(patch: Partial<Snapshot>) {
    state = {...state, ...patch};
    for (const subscriber of subscribers) subscriber(state);
  }
  function merge(saved: Record<string, unknown>) {
    const incoming = readTutorialProgress(saved), progress = {...state.progress};
    let changed = false;
    for (const event of Object.keys(TUTORIAL_EVENTS) as TutorialEvent[]) {
      if (incoming[event] && !progress[event]) { progress[event] = true; changed = true; }
    }
    const incomingCelebrations = readTutorialCelebrations(saved), celebrated = {...state.celebrated};
    for (const id of Object.keys(TUTORIAL_CELEBRATION_KEYS) as TutorialStepId[]) {
      if (incomingCelebrations[id] && !celebrated[id]) { celebrated[id] = true; changed = true; }
    }
    if (changed) update({progress, celebrated});
  }
  const listener: ChangeListener = (values, area) => {
    if (!active || area !== 'local' || !TUTORIAL_STATE_KEYS.some(key => key in values)) return;
    merge(Object.fromEntries(TUTORIAL_STATE_KEYS.map(key => [key, values[key]?.newValue])));
  };
  function start() {
    if (active) throw new Error('Tutorial state is already started.');
    active = true; const current = ++generation;
    // Listen before reading, then merge monotonically so a stale read cannot erase an event.
    changes.addListener(listener);
    void storage.get(TUTORIAL_STATE_KEYS).then(saved => {
      if (active && generation === current) merge(saved);
    }).catch(() => {
      if (active && generation === current) update({error: TUTORIAL_WARNING});
    }).finally(() => {
      if (active && generation === current) update({loaded: true});
    });
    return () => { active = false; generation++; changes.removeListener(listener); };
  }
  function persist(key: string, done: boolean, save: () => Promise<boolean>): Promise<boolean> {
    if (done) return Promise.resolve(true);
    const existing = pending.get(key); if (existing) return existing;
    const current = generation;
    const operation = save().then(saved => {
      if (active && generation === current) {
        if (saved) { merge({[key]: true}); update({error: ''}); }
        else update({error: TUTORIAL_WARNING});
      }
      return saved;
    }).finally(() => { if (pending.get(key) === operation) pending.delete(key); });
    pending.set(key, operation); return operation;
  }
  function record(event: TutorialEvent) {
    return persist(TUTORIAL_EVENTS[event].key, state.progress[event], () => recordTutorialEvent(storage, event));
  }
  function celebrate(id: TutorialStepId) {
    return persist(TUTORIAL_CELEBRATION_KEYS[id], state.celebrated[id], () => recordTutorialCelebration(storage, id));
  }
  return {
    subscribe(subscriber: (value: Snapshot) => void) { subscribers.add(subscriber); subscriber(state); return () => { subscribers.delete(subscriber); }; },
    start, record, celebrate,
    warn() { update({error: TUTORIAL_WARNING}); },
  };
}
export type TutorialState = ReturnType<typeof createTutorialState>;
