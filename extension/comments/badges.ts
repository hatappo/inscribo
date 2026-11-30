import {browser} from 'wxt/browser';
import {noteListPageKey, type PageComment} from './anchor';

/** Keep only derived counts in memory; bookmarks remain the source of truth. */
export function createNoteBadges() {
  let counts = new Map<string, number>();
  const pending = new Map<number, Promise<void>>();
  function updateTab(tabId: number) {
    const task = (pending.get(tabId) ?? Promise.resolve()).then(async () => {
      // Read the current URL inside the queue, including after rapid navigation.
      const tab = await browser.tabs.get(tabId);
      let count = 0;
      try { count = tab.url ? counts.get(noteListPageKey(tab.url)) ?? 0 : 0; } catch { /* Internal pages have no notes. */ }
      await browser.action.setBadgeText({tabId, text: count ? count > 99 ? '99+' : String(count) : ''});
    }).catch(() => { /* Tabs can close while their badge is being updated. */ });
    pending.set(tabId, task);
    void task.finally(() => { if (pending.get(tabId) === task) pending.delete(tabId); });
    return task;
  }
  browser.tabs.onUpdated.addListener((id, change) => {
    if (change.url || change.status === 'complete') void updateTab(id);
  });
  browser.tabs.onActivated.addListener(({tabId}) => { void updateTab(tabId); });
  return async (records: PageComment[]) => {
    counts = new Map();
    for (const record of records) {
      const key = noteListPageKey(record.url);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    await browser.action.setBadgeBackgroundColor({color: '#866a3d'});
    await browser.action.setBadgeTextColor({color: '#ffffff'});
    await Promise.all((await browser.tabs.query({})).flatMap(tab => tab.id === undefined ? [] : [updateTab(tab.id)]));
  };
}
