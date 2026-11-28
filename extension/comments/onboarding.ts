/** Stable per-event keys keep independent, monotonic writes safe across panels. */
export const TUTORIAL_EVENTS = {
  openedNote: {key: 'tutorialNoteOpened', title: 'Open your first note'},
  createdNote: {key: 'tutorialNoteCreated', title: 'Create your first note'},
  changedVisibility: {key: 'tutorialVisibilityChanged', title: 'Try the display modes'},
  openedSettings: {key: 'tutorialSettingsOpened', title: 'Make Inscribo yours'},
} as const;
export type TutorialEvent = keyof typeof TUTORIAL_EVENTS;
export type TutorialProgress = Record<TutorialEvent, boolean>;
export const TUTORIAL_KEYS = Object.values(TUTORIAL_EVENTS).map(event => event.key);
export type TutorialStepId = 'initialize' | TutorialEvent;
export const TUTORIAL_STEPS: readonly {id: TutorialStepId; title: string}[] = [
  {id: 'initialize', title: 'Initialize Inscribo'},
  ...Object.entries(TUTORIAL_EVENTS).map(([id, {title}]) => ({id: id as TutorialEvent, title})),
];
export type TutorialCompletion = Record<TutorialStepId, boolean>;
export const TUTORIAL_CELEBRATION_KEYS = Object.fromEntries(TUTORIAL_STEPS.map(({id}) => [id, 'tutorialCelebrated:' + id])) as Record<TutorialStepId, string>;
export const TUTORIAL_STATE_KEYS = [...TUTORIAL_KEYS, ...Object.values(TUTORIAL_CELEBRATION_KEYS)];
export function readTutorialCelebrations(saved: Record<string, unknown>): TutorialCompletion {
  return Object.fromEntries(TUTORIAL_STEPS.map(({id}) => [id, saved[TUTORIAL_CELEBRATION_KEYS[id]] === true])) as TutorialCompletion;
}
export function tutorialCompletion(ready: boolean, progress: TutorialProgress): TutorialCompletion {
  return {initialize: ready, ...progress};
}
export const TUTORIAL_START_DELAY_MS = 900;
export const TUTORIAL_CHAIN_DELAY_MS = 650;
export const TUTORIAL_DISMISS_HOLD_MS = 1000;
export const TUTORIAL_DISMISS_DURATION_MS = 500;
/** Checks form a contiguous prefix; later achievements stay recorded but wait their turn. */
export function tutorialSequence(completed: TutorialCompletion, celebrated: TutorialCompletion, finished: readonly TutorialStepId[] = []): {checked: TutorialCompletion; next: TutorialStepId | null} {
  const checked = Object.fromEntries(TUTORIAL_STEPS.map(({id}) => [id, false])) as TutorialCompletion;
  for (const {id} of TUTORIAL_STEPS) {
    if (!completed[id]) return {checked, next: null};
    if (!celebrated[id] && !finished.includes(id)) return {checked, next: id};
    checked[id] = true;
  }
  return {checked, next: null};
}
export const TUTORIAL_WARNING = 'Could not save tutorial progress. Your notes are unaffected.';
export function readTutorialProgress(saved: Record<string, unknown>): TutorialProgress {
  return Object.fromEntries(Object.entries(TUTORIAL_EVENTS).map(([event, {key}]) => [event, saved[key] === true])) as TutorialProgress;
}
export function tutorialStep(ready: boolean, progress: TutorialProgress): TutorialStepId | null {
  if (!ready) return 'initialize';
  return (Object.keys(TUTORIAL_EVENTS) as TutorialEvent[]).find(event => !progress[event]) ?? null;
}
interface ProgressStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}
/** Record successful user actions only; failure must never undo the user's work. */
export async function recordTutorialEvent(storage: ProgressStorage, event: TutorialEvent): Promise<boolean> {
  return recordFlag(storage, TUTORIAL_EVENTS[event].key);
}
export async function recordTutorialCelebration(storage: ProgressStorage, id: TutorialStepId): Promise<boolean> {
  return recordFlag(storage, TUTORIAL_CELEBRATION_KEYS[id]);
}
async function recordFlag(storage: ProgressStorage, key: string): Promise<boolean> {
  try {
    if ((await storage.get(key))[key] !== true) await storage.set({[key]: true});
    return true;
  } catch { return false; }
}
