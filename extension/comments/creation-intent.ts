import {pageKey, parseAnchor} from './anchor.ts';
export const CREATION_EXPIRED = 'This note draft expired. Select the text again to start a new note.';
type Intent = {url: string; documentId: string; token: string; expiresAt: number};
interface Storage {
  get(key: string): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}
/** Only the native context-menu handler issues intents. Tokens never enter the DOM. */
export function createIntentStore(storage: Storage, now = () => Date.now()) {
  const key = (tabId: number) => 'note-creation:' + tabId;
  async function issue(tabId: number, documentId: string, url: string): Promise<Intent> {
    parseAnchor(url);
    const intent = {url, documentId, token: crypto.randomUUID(), expiresAt: now() + 30 * 60_000};
    await storage.set({[key(tabId)]: intent}); return intent;
  }
  async function requireIntent(tabId: number, documentId: string | undefined, page: string, url: unknown, token: unknown): Promise<Intent> {
    const raw = (await storage.get(key(tabId)))[key(tabId)] as Intent | undefined;
    if (!raw || typeof raw.expiresAt !== 'number' || raw.expiresAt <= now()) throw new Error(CREATION_EXPIRED);
    if (!documentId || raw.documentId !== documentId || typeof token !== 'string' || raw.token !== token || raw.url !== url || pageKey(raw.url) !== page) throw new Error('Comment access denied.');
    return raw;
  }
  async function clear(tabId: number) { await storage.remove(key(tabId)); }
  return {issue, requireIntent, clear};
}
