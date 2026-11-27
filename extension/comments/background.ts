import { browser } from 'wxt/browser';
import { syncAutomatic } from './automatic';
import { COMMENT_DISPLAY_KEY, isCommentDisplayMode, readCommentDisplayMode } from './display';
import { i18n } from '../i18n.js';
import { pageKey, type PageComment } from './anchor';
import { createBookmarkCommentStore, COMMENT_FOLDER_KEY, LEGACY_COMMENT_PREFIX, STORE_ERRORS } from './bookmark-store';
const store = createBookmarkCommentStore({
  bookmarks: {
    getTree: () => browser.bookmarks.getTree(),
    getSubTree: id => browser.bookmarks.getSubTree(id),
    create: node => browser.bookmarks.create(node),
    update: (id, node) => browser.bookmarks.update(id, node),
    remove: id => browser.bookmarks.remove(id),
  },
  storage: browser.storage.local,
  hasPermission: () => browser.permissions.contains({permissions: ['bookmarks']}),
});
export type CommentDraft = { url?: string; title?: string; tabId?: number; requestId: string; error?: string };
const ADD = 'my-portal-add-comment', SHOW = 'my-portal-show-comments';
let writeQueue = Promise.resolve();
async function records(page?: string): Promise<PageComment[]> {
  return (await store.read()).records.filter(record => !page || pageKey(record.url) === page);
}
async function language() {
  const saved = await browser.storage.local.get('languagePreference');
  return i18n.resolve(saved.languagePreference, await browser.i18n.getAcceptLanguages());
}
async function draft(value: Omit<CommentDraft, 'requestId'>) {
  await browser.storage.session.set({ commentDraft: { ...value, requestId: crypto.randomUUID() } });
}
async function notifyTabs(items: PageComment[]) {
  const mode = readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]);
  const pages = new Set(items.map(record => pageKey(record.url)));
  await Promise.all((await browser.tabs.query({})).map(async tab => {
    if (tab.id === undefined) return;
    let savedPage = false;
    try { savedPage = !!tab.url && pages.has(pageKey(tab.url)); } catch { /* Browser-internal pages are unsupported. */ }
    // Enabling comments also works on pages that were already open while hidden.
    try { await browser.tabs.sendMessage(tab.id, {type: 'my-portal:comments-refresh'}, {frameId: 0}); }
    catch {
      if (mode !== 'hidden' && savedPage) await browser.scripting.executeScript({ target: {tabId: tab.id}, files: ['content-scripts/comments.js'] }).catch(() => {});
    }
  }));
}
async function updateMenu() {
  const lang = await language();
  for (const id of [ADD, SHOW]) await browser.contextMenus.remove(id).catch(() => {});
  browser.contextMenus.create({ id: ADD, title: i18n.t('Add page comment', lang), contexts: ['selection'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
  browser.contextMenus.create({ id: SHOW, title: i18n.t('Show page comments', lang), contexts: ['page'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
}
export function setupCommentBackground() {
  // Scripts request only their current page; they cannot read extension settings directly.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reconcile = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void records().then(async items => {
        await syncAutomatic(items);
        await notifyTabs(items);
        await browser.runtime.sendMessage({type: 'my-portal:comments-changed'}).catch(() => {});
      }).catch(() => {});
    }, 100);
  };
  let watchingBookmarks = false;
  const watchBookmarks = () => {
    if (watchingBookmarks || !browser.bookmarks?.onChanged) return;
    watchingBookmarks = true;
    for (const event of [browser.bookmarks.onCreated, browser.bookmarks.onChanged, browser.bookmarks.onMoved, browser.bookmarks.onRemoved, browser.bookmarks.onImportEnded]) event.addListener(reconcile);
  };
  watchBookmarks();
  browser.runtime.onInstalled.addListener(() => { void updateMenu(); reconcile(); });
  browser.runtime.onStartup.addListener(() => { void updateMenu(); reconcile(); });
  browser.permissions.onRemoved.addListener(reconcile);
  browser.permissions.onAdded.addListener(() => { watchBookmarks(); reconcile(); });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (![ADD, SHOW].includes(String(info.menuItemId)) || tab?.id === undefined) return;
    const tabId = tab.id;
    if (info.menuItemId === ADD) void browser.sidePanel.open({ tabId }).catch(() => {});
    void (async () => {
      if (info.frameId && info.frameId !== 0) throw new Error('Comments currently support top-level HTML pages only.');
      if (info.menuItemId === SHOW && readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]) === 'hidden') await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: 'markers'});
      await browser.scripting.executeScript({ target: { tabId }, files: ['content-scripts/comments.js'] });
      if (info.menuItemId === SHOW) return;
      const result = await browser.tabs.sendMessage(tabId, { type: 'my-portal:comments-capture' }, { frameId: 0 });
      if (!result?.url) throw new Error(result?.error || 'Select some page text first.');
      await draft({ url: result.url, title: typeof result.title === 'string' ? result.title.slice(0, 2000) : '', tabId });
    })().catch(error => draft({ tabId, error: error instanceof Error && ['Select some page text first.', 'The selected text cannot be linked reliably.', 'This page is too large to annotate.', 'Comments currently support top-level HTML pages only.'].includes(error.message) ? error.message : 'Could not access this page. Try a regular HTML page.' }));
  });
  browser.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'my-portal:comments') return;
    const panel = sender.id === browser.runtime.id && sender.url?.split(/[?#]/)[0] === `chrome-extension://${browser.runtime.id}/sidepanel.html`;
    let page: string | undefined;
    if (!panel && sender.id === browser.runtime.id && sender.tab?.id !== undefined && sender.frameId === 0 && sender.url) {
      try { page = pageKey(sender.url); } catch { /* Unsupported sender. */ }
    }
    if (!panel && !page) { reply({ ok: false, error: 'Comment access denied.' }); return; }
    if (page && message.operation === 'edit' && sender.tab?.id !== undefined) void browser.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
    const run = async () => {
      if (message.operation === 'report' && page && Array.isArray(message.missing) && message.missing.length <= 1000 && message.missing.every((url: unknown) => typeof url === 'string' && url.length <= 24000 && pageKey(url) === page)) {
        await browser.storage.session.set({ commentPageStatus: { page, missing: message.missing, error: message.error === 'Could not display comments on this page.' ? message.error : '' } }); return {};
      }
      if (message.operation === 'list') {
        const data = await store.read();
        return {...(panel ? data : {records: data.records.filter(record => pageKey(record.url) === page)}), displayMode: readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]), language: await language()};
      }
      if (message.operation === 'edit' && page && typeof message.url === 'string' && pageKey(message.url) === page) {
        if (!(await records(page)).some(record => record.url === message.url)) throw new Error('Comment access denied.');
        await draft({ url: message.url, tabId: sender.tab!.id }); return {};
      }
      if (!panel) throw new Error('Comment access denied.');
      if (message.operation === 'display-mode') {
        if (!isCommentDisplayMode(message.mode)) throw new Error('Invalid comment.');
        await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: message.mode});
        return {};
      }
      if (['save', 'delete', 'setup-storage', 'migrate'].includes(message.operation)) {
        const action = async () => {
          if (message.operation === 'setup-storage') {
            if (message.choice !== undefined && typeof message.choice !== 'string') throw new Error('Invalid comment.');
            const result = await store.setup(message.choice);
            if (!result.choices.length) await store.migrate();
            return result;
          }
          if (message.operation === 'migrate') await store.migrate();
          else await store.write(message.operation, message.record, message.expectedRevision);
          return {};
        };
        const write = writeQueue.then(action); writeQueue = write.then(() => {}, () => {});
        try { return await write; } finally { reconcile(); }
      }
      throw new Error('Comment access denied.');
    };
    void run().then(result => reply({ ok: true, ...result })).catch(error => reply({ ok: false, error: error instanceof Error && ['Comment access denied.', 'Invalid comment.', 'Invalid comment URL.', ...STORE_ERRORS].includes(error.message) ? error.message : 'Could not save or load comments. Please try again.' }));
    return true;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.languagePreference) void updateMenu();
    if (changes.languagePreference || changes[COMMENT_DISPLAY_KEY] || changes[COMMENT_FOLDER_KEY] || Object.keys(changes).some(key => key.startsWith(LEGACY_COMMENT_PREFIX))) reconcile();
  });
}
