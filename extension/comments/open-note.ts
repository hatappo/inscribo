import { browser } from 'wxt/browser';
import { pageKey, type PageComment } from './anchor';
import { COMMENT_DISPLAY_KEY, readCommentDisplayMode } from './display';
import { syncAutomatic } from './automatic';
const key = (tabId: number) => 'open-note:' + tabId;
export type OpenNote = {url: string; expiresAt: number};

/** Navigation intent is short-lived, per tab, and never embedded in the page URL. */
export async function openNote(url: unknown, records: PageComment[]) {
  if (typeof url !== 'string' || !records.some(record => record.url === url)) throw new Error('Comment access denied.');
  const saved = await browser.storage.local.get(COMMENT_DISPLAY_KEY);
  if (readCommentDisplayMode(saved[COMMENT_DISPLAY_KEY]) === 'hidden') await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: 'markers'});
  // Install the matching content script before navigation, including when initially hidden.
  await syncAutomatic(records);
  const tab = await browser.tabs.create({url: 'about:blank', active: true});
  if (tab.id === undefined) throw new Error('Could not open this note. Please try again.');
  try {
    await browser.storage.session.set({[key(tab.id)]: {url, expiresAt: Date.now() + 120_000}});
    await browser.tabs.update(tab.id, {url});
  } catch {
    await clearOpenNote(tab.id);
    await browser.tabs.remove(tab.id).catch(() => {});
    throw new Error('Could not open this note. Please try again.');
  }
}
export async function pendingOpenNote(tabId: number, page: string): Promise<OpenNote | null> {
  const raw = (await browser.storage.session.get(key(tabId)))[key(tabId)];
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<OpenNote>;
  if (typeof value.url !== 'string' || typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()) { await clearOpenNote(tabId); return null; }
  try { return pageKey(value.url) === page ? {url: value.url, expiresAt: value.expiresAt} : null; } catch { return null; }
}
export async function clearOpenNote(tabId: number) { await browser.storage.session.remove(key(tabId)); }
