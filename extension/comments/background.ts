import { browser } from 'wxt/browser';
import {bookmarkHtml, TRANSFER_ERRORS} from './bookmark-html';
import {createBookmarkTransfer} from './bookmark-transfer';
import {createNoteBadges} from './badges';
import {createIntentStore, CREATION_EXPIRED} from './creation-intent';
import {exampleNote} from './example';
import {recordTutorialEvent} from './onboarding';
import {changeDisplayMode} from './display-setting';
import {MARKER_IMAGE_KEY, readMarkerImage} from './marker-image';
import { openNote, pendingOpenNote, clearOpenNote } from './open-note';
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
const transfer = createBookmarkTransfer(browser.bookmarks, store.folderTree);
export type CommentDraft = { url?: string; title?: string; tabId?: number; requestId: string; error?: string };
const creationIntents = createIntentStore(browser.storage.session);
const ADD = 'inscribo-add-comment', SHOW = 'inscribo-show-comments';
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
    try { await browser.tabs.sendMessage(tab.id, {type: 'inscribo:comments-refresh'}, {frameId: 0}); }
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
  const updateBadges = createNoteBadges();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let importing = false;
  const reconcile = () => {
    clearTimeout(timer);
    if (importing) return;
    timer = setTimeout(() => {
      void records().then(async items => {
        void updateBadges(items).catch(() => { console.warn('NOTE_BADGE_UPDATE_FAILED'); });
        await syncAutomatic(items);
        await notifyTabs(items);
        await browser.runtime.sendMessage({type: 'inscribo:comments-changed'}).catch(() => {});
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
  reconcile(); // Restore per-tab badges when the service worker starts.
  browser.runtime.onInstalled.addListener(() => { void updateMenu(); reconcile(); });
  browser.tabs.onRemoved.addListener(tabId => { void clearOpenNote(tabId).catch(() => {}); void creationIntents.clear(tabId).catch(() => {}); });
  browser.runtime.onStartup.addListener(() => { void updateMenu(); reconcile(); });
  browser.permissions.onRemoved.addListener(reconcile);
  browser.permissions.onAdded.addListener(() => { watchBookmarks(); reconcile(); });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (![ADD, SHOW].includes(String(info.menuItemId)) || tab?.id === undefined) return;
    const tabId = tab.id;
    void (async () => {
      if (info.frameId && info.frameId !== 0) throw new Error('Comments currently support top-level HTML pages only.');
      if (info.menuItemId === SHOW && readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]) === 'hidden') await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: 'markers'});
      const [injection] = await browser.scripting.executeScript({ target: { tabId }, files: ['content-scripts/comments.js'] });
      if (info.menuItemId === SHOW) return;
      const documentId = injection?.documentId;
      if (!documentId) throw new Error('Could not access this page. Try a regular HTML page.');
      const target = {documentId};
      const result = await browser.tabs.sendMessage(tabId, { type: 'inscribo:comments-capture', forCreation: true }, target);
      if (result?.cancelled) return;
      if (!result?.url) throw new Error(result?.error || 'Select some page text first.');
      const current = await browser.tabs.get(tabId);
      if (!current.url || pageKey(result.url) !== pageKey(current.url)) throw new Error('Comment access denied.');
      const existing = (await records(pageKey(current.url))).find(record => record.url === result.url);
      if (existing && readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]) === 'hidden') await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: 'markers'});
      const intent = existing ? null : await creationIntents.issue(tabId, documentId, result.url);
      const composed = await browser.tabs.sendMessage(tabId, {type: 'inscribo:comments-compose', url: result.url, title: typeof result.title === 'string' ? result.title.slice(0, 2000) : '', token: intent?.token}, target);
      if (!composed?.ok) throw new Error('Could not access this page. Try a regular HTML page.');
    })().catch(async error => {
      const message = error instanceof Error && ['Select some page text first.', 'The selected text cannot be linked reliably.', 'This page is too large to annotate.', 'Comments currently support top-level HTML pages only.'].includes(error.message) ? error.message : 'Could not access this page. Try a regular HTML page.';
      await browser.tabs.sendMessage(tabId, {type: 'inscribo:comments-notice', message, language: await language()}, {frameId: 0}).catch(() => {});
    });
  });
  browser.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'inscribo:comments') return;
    const panel = sender.id === browser.runtime.id && sender.url?.split(/[?#]/)[0] === `chrome-extension://${browser.runtime.id}/sidepanel.html`;
    let page: string | undefined;
    if (!panel && sender.id === browser.runtime.id && sender.tab?.id !== undefined && sender.frameId === 0 && sender.url) {
      try { page = pageKey(sender.url); } catch { /* Unsupported sender. */ }
    }
    if (!panel && !page) { reply({ ok: false, error: 'Comment access denied.' }); return; }
    if (page && ['edit', 'open-setup'].includes(message.operation) && sender.tab?.id !== undefined) void browser.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
    const run = async () => {
      if (message.operation === 'report' && page && Array.isArray(message.missing) && message.missing.length <= 1000 && message.missing.every((url: unknown) => typeof url === 'string' && url.length <= 24000 && pageKey(url) === page)) {
        await browser.storage.session.set({ commentPageStatus: { page, missing: message.missing, error: message.error === 'Could not display comments on this page.' ? message.error : '' } }); return {};
      }
      if (message.operation === 'list') {
        const data = await store.read();
        return {...(panel ? data : {records: data.records.filter(record => pageKey(record.url) === page), openNote: await pendingOpenNote(sender.tab!.id!, page!), canCreate: data.storage.state === 'ready' && !data.storage.legacyCount}), markerImage: readMarkerImage((await browser.storage.local.get(MARKER_IMAGE_KEY))[MARKER_IMAGE_KEY]), displayMode: readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]), language: await language()};
      }
      if (message.operation === 'viewed' && page) {
        if (typeof message.url !== 'string' || pageKey(message.url) !== page || !(await records(page)).some(record => record.url === message.url)) throw new Error('Comment access denied.');
        return {tutorialWarning: !await recordTutorialEvent(browser.storage.local, 'openedNote')};
      }
      if (message.operation === 'opened' && page) {
        const pending = await pendingOpenNote(sender.tab!.id!, page);
        if (pending?.url === message.url) await clearOpenNote(sender.tab!.id!);
        return {};
      }
      if (message.operation === 'edit' && page && typeof message.url === 'string' && pageKey(message.url) === page) {
        if (!(await records(page)).some(record => record.url === message.url)) throw new Error('Comment access denied.');
        await draft({ url: message.url, tabId: sender.tab!.id }); return {};
      }
      if (page && message.operation === 'open-setup') return {};
      // New records require a single, document-bound intent issued by a native menu click.
      if (page && ['page-create', 'page-cancel-create'].includes(message.operation)) {
        const action = async () => {
          await creationIntents.requireIntent(sender.tab!.id!, sender.documentId, page, message.record?.url, message.token);
          if (message.operation === 'page-cancel-create') { await creationIntents.clear(sender.tab!.id!); return {}; }
          await store.write('save', message.record, null);
          await creationIntents.clear(sender.tab!.id!);
          if (readCommentDisplayMode((await browser.storage.local.get(COMMENT_DISPLAY_KEY))[COMMENT_DISPLAY_KEY]) === 'hidden') await browser.storage.local.set({[COMMENT_DISPLAY_KEY]: 'markers'});
          return {tutorialWarning: !await recordTutorialEvent(browser.storage.local, 'createdNote')};
        };
        const write = writeQueue.then(action); writeQueue = write.then(() => {}, () => {});
        try { return await write; } finally { reconcile(); }
      }
      // Page controls may only update an existing annotation on their own top-level page.
      // Check inside the same queue as panel writes to avoid delete/recreate races.
      if (page && ['page-save', 'page-delete', 'page-display-mode'].includes(message.operation)) {
        const action = async () => {
          const url = message.record?.url;
          if (typeof url !== 'string' || url.length > 24000 || pageKey(url) !== page || !(await records(page)).some(record => record.url === url)) throw new Error('Comment access denied.');
          if (message.operation === 'page-display-mode') {
            if (!isCommentDisplayMode(message.mode)) throw new Error('Invalid comment.');
            return await changeDisplayMode(message.mode);
          } else await store.write(message.operation === 'page-save' ? 'save' : 'delete', message.record, message.expectedRevision);
          return {};
        };
        const write = writeQueue.then(action); writeQueue = write.then(() => {}, () => {});
        try { return await write; } finally { reconcile(); }
      }
      if (!panel) throw new Error('Comment access denied.');
      if (message.operation === 'export-bookmarks') return {html: bookmarkHtml(await store.folderTree())};
      if (message.operation === 'preview-import') return {preview: await transfer.preview(message.nodes)};
      if (message.operation === 'import-bookmarks') {
        const action = async () => {
          importing = true; clearTimeout(timer);
          try { return await transfer.apply(message.nodes, message.revision, message.choices); }
          finally { importing = false; reconcile(); }
        };
        const write = writeQueue.then(action); writeQueue = write.then(() => {}, () => {});
        return await write;
      }
      if (message.operation === 'refresh') {
        const items = await records();
        void updateBadges(items).catch(() => { console.warn('NOTE_BADGE_UPDATE_FAILED'); });
        await syncAutomatic(items);
        await notifyTabs(items);
        await browser.runtime.sendMessage({type: 'inscribo:comments-changed'}).catch(() => {});
        return {};
      }
      if (message.operation === 'open') { await openNote(message.url, await records()); return {}; }
      if (message.operation === 'display-mode') {
        if (!isCommentDisplayMode(message.mode)) throw new Error('Invalid comment.');
        return await changeDisplayMode(message.mode);
      }
      if (['save', 'delete', 'setup-storage', 'initialize-storage', 'migrate'].includes(message.operation)) {
        const action = async () => {
          if (message.operation === 'setup-storage' || message.operation === 'initialize-storage') {
            if (message.choice !== undefined && typeof message.choice !== 'string') throw new Error('Invalid comment.');
            const example = message.operation === 'initialize-storage' ? exampleNote(browser.runtime.getManifest().homepage_url, i18n.t("Welcome to Inscribo!\nIn icons-only mode, click a note icon on the web page to show or hide that note's text.\nThis example note is saved as a bookmark. Edit or delete it to make it your own.\nHave a GitHub account? A star would be appreciated.\n#example", await language())) : undefined;
            const result = await store.setup(message.choice, example);
            if (!result.choices.length) await store.migrate();
            return result;
          }
          if (message.operation === 'migrate') await store.migrate();
          else {
            await store.write(message.operation, message.record, message.expectedRevision);
            if (message.operation === 'save' && message.expectedRevision === null) return {tutorialWarning: !await recordTutorialEvent(browser.storage.local, 'createdNote')};
          }
          return {};
        };
        const write = writeQueue.then(action); writeQueue = write.then(() => {}, () => {});
        try { return await write; } finally { reconcile(); }
      }
      throw new Error('Comment access denied.');
    };
    void run().then(result => reply({ ok: true, ...result })).catch(error => reply({ ok: false, error: error instanceof Error && [CREATION_EXPIRED, 'Could not open this note. Please try again.', 'Comment access denied.', 'Invalid comment.', 'Invalid comment URL.', ...STORE_ERRORS, ...Object.values(TRANSFER_ERRORS)].includes(error.message) ? error.message : 'Could not save or load comments. Please try again.' }));
    return true;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.languagePreference) void updateMenu();
    if (changes[MARKER_IMAGE_KEY] || changes.languagePreference || changes[COMMENT_DISPLAY_KEY] || changes[COMMENT_FOLDER_KEY] || Object.keys(changes).some(key => key.startsWith(LEGACY_COMMENT_PREFIX))) reconcile();
  });
}
