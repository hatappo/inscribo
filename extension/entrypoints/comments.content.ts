import { browser } from 'wxt/browser';
import {i18n, type Language} from '../i18n.js';
import {readMarkerImage} from '../comments/marker-image';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { pageKey, type PageComment } from '../comments/anchor';
import { selectionAnchor } from '../comments/document';
import { createOverlay } from '../comments/overlay';
import { readCommentDisplayMode, type CommentDisplayMode } from '../comments/display';
export default defineContentScript({
  // An empty match list prevents WXT from adding persistent host permissions.
  matches: [], registration: 'runtime',
  main(ctx) {
    if (window.top !== window || document.contentType !== 'text/html') return;
    const globals = globalThis as typeof globalThis & { inscriboCommentsActive?: boolean };
    if (globals.inscriboCommentsActive) return;
    globals.inscriboCommentsActive = true;
    let currentPage = pageKey(location.href), disposed = false, timer: ReturnType<typeof setTimeout>, generation = 0;
    let missing: string[] = [], renderError = '', lastReport = '';
    function report() {
      const value = JSON.stringify({ page: pageKey(location.href), missing, error: renderError });
      if (value === lastReport) return;
      lastReport = value;
      void browser.runtime.sendMessage({ type: 'inscribo:comments', operation: 'report', missing, error: renderError }).catch(() => {});
    }
    let renderedData = '';
    let markerImage: string | null = null;
    let justSaved: string | null = null;
    let requestedOpen: {url: string; expiresAt: number} | null = null;
    let creation: {record: PageComment; token: string} | null = null, canCreate = false;
    let records: PageComment[] = [], language: Language = 'en', displayMode: CommentDisplayMode = 'hidden';
    let viewReported = false, viewPending = false;
    function reportViewed(url: string) {
      if (disposed || viewReported || viewPending) return;
      viewPending = true;
      void browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'viewed', url})
        .then(result => { viewReported = result?.ok === true && !result.tutorialWarning; })
        .catch(() => {}).finally(() => { viewPending = false; });
    }
    const overlay = createOverlay(async (operation, record, mode) => {
      const result = await browser.runtime.sendMessage({type: 'inscribo:comments', operation, record, expectedRevision: record.revision ?? null, mode, ...(operation === 'page-create' ? {token: creation?.token} : {})});
      if (!result?.ok) throw new Error(result?.error || 'Could not save or load comments. Please try again.');
      if (operation === 'page-create') creation = null;
      if (operation === 'page-create' || operation === 'page-save') { renderedData = ''; justSaved = record.url; }
      // Storage reconciliation also updates other open tabs and the side panel.
      setTimeout(() => { if (!disposed) void load(); }, 0);
    }, reportViewed);
    function revealRequested() {
      if (justSaved && overlay.reveal(justSaved)) justSaved = null;
      if (!requestedOpen) return;
      if (requestedOpen.expiresAt <= Date.now()) { requestedOpen = null; return; }
      if (overlay.reveal(requestedOpen.url)) {
        const url = requestedOpen.url; requestedOpen = null;
        void browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'opened', url}).catch(() => {});
      }
    }
    function cancelCreation() {
      const previous = creation; creation = null;
      if (previous) {
        overlay.forget(previous.record.url);
        void browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'page-cancel-create', record: {url: previous.record.url}, token: previous.token}).catch(() => {});
      }
      render();
    }
    const render = () => {
      try {
        missing = overlay.show(records, language, displayMode, markerImage, creation ? {record: creation.record, controls: {canSave: canCreate, cancel: cancelCreation, setup: () => {
          void browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'open-setup'}).catch(() => {});
        }}} : undefined);
        renderError = ''; revealRequested();
      } catch { renderError = 'Could not display comments on this page.'; overlay.clear(); }
      report();
    };
    async function load() {
      const request = ++generation;
      try {
        const result = await browser.runtime.sendMessage({ type: 'inscribo:comments', operation: 'list' });
        if (disposed || request !== generation) return;
        records = result?.ok ? result.records.filter((item: PageComment) => pageKey(item.url) === pageKey(location.href)) : [];
        language = i18n.normalize(result?.language); displayMode = result?.ok ? readCommentDisplayMode(result.displayMode) : 'hidden';
        requestedOpen = result?.ok ? result.openNote ?? null : null;
        canCreate = result?.ok && result.canCreate === true;
        markerImage = readMarkerImage(result?.markerImage);
        const next = JSON.stringify([records, language, displayMode, markerImage, canCreate]);
        // Reconciliation often sends the same data twice. Keep hover/focus and drafts intact.
        if (next !== renderedData) { renderedData = next; render(); } else revealRequested();
      } catch { if (!disposed && request === generation) { records = []; renderedData = ''; overlay.clear(); } }
    }
    const receive = (message: {type?: string; forCreation?: boolean; url?: string; title?: string; token?: string; message?: string; language?: string}, sender: {id?: string}, reply: (result: unknown) => void) => {
      if (sender.id !== browser.runtime.id) return;
      if (message.type === 'inscribo:comments-capture') {
        if (message.forCreation && creation && overlay.dirty(creation.record.url) && !confirm(i18n.t('Discard unsaved changes?', language))) { reply({cancelled: true}); return; }
        try { reply({ url: selectionAnchor(), title: document.title.slice(0, 2000) }); } catch (error) { reply({ error: error instanceof Error ? error.message : 'Select some page text first.' }); }
      } else if (message.type === 'inscribo:comments-compose') {
        void (async () => {
          await load();
          if (!message.url || pageKey(message.url) !== pageKey(location.href)) throw new Error('Comment access denied.');
          if (creation) overlay.forget(creation.record.url);
          creation = null;
          if (!records.some(record => record.url === message.url)) {
            if (!message.token) throw new Error('Comment access denied.');
            const title = Array.from((message.title ?? '').replace(/\s+/g, ' ').trim()).slice(0, 500).join('');
            creation = {token: message.token, record: {url: message.url, comment: title ? title + '\n' : '', updatedAt: new Date().toISOString()}};
          }
          render();
          if (renderError || missing.includes(message.url)) throw new Error('Could not display comments on this page.');
          overlay.edit(message.url, !!creation); reply({ok: true});
        })().catch(() => reply({ok: false}));
        return true;
      } else if (message.type === 'inscribo:comments-notice') {
        alert(i18n.t(message.message ?? 'Could not access this page. Try a regular HTML page.', i18n.normalize(message.language))); reply({ok: true});
      } else if (message.type === 'inscribo:comments-status') { reply({ missing, error: renderError, count: records.length });
      } else if (message.type === 'inscribo:comments-refresh') { void load(); reply({ ok: true }); }
    };
    browser.runtime.onMessage.addListener(receive);
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = pageKey(location.href);
        if (next !== currentPage) { currentPage = next; requestedOpen = null; justSaved = null; creation = null; records = []; renderedData = ''; overlay.clear(); void load(); }
        else if (records.length || creation) render();
      }, 400);
    };
    const observer = new MutationObserver(changes => {
      if (changes.some(change => change.type === 'characterData' || change.removedNodes.length || Array.from(change.addedNodes).some(node => !(node instanceof Element && node.hasAttribute('data-inscribo-comments'))))) changed();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    ctx.addEventListener(window, 'popstate', changed); ctx.addEventListener(window, 'hashchange', changed);
    ctx.addEventListener(window, 'wxt:locationchange', changed);
    void load();
    ctx.onInvalidated(() => { disposed = true; clearTimeout(timer); observer.disconnect(); browser.runtime.onMessage.removeListener(receive); overlay.destroy(); delete globals.inscriboCommentsActive; });
  },
});
