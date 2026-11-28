import overlayStyles from './overlay.css?raw';
import {anchorBlock, createOverlayLayout, type OverlayEntry} from './overlay-layout';
import closeIcon from '../assets/x.svg?raw';
import {markerBlob} from './marker-image';
import type { PageComment } from './anchor';
import { indexDocument, resolveAnchor } from './document';
import { i18n, type Language } from '../i18n.js';
import markerIcon from '../assets/comment-marker.svg?raw';
import type { CommentDisplayMode } from './display';
import { createCardControls, type MutateComment, type CreationControls } from './card-controls';
/** The host never changes the page's layout; comment content is always plain text. */
export function createOverlay(mutate: MutateComment, onViewed: (url: string) => void) {
  const controls = createCardControls(mutate);
  const host = document.createElement('div'); host.dataset.inscriboComments = '';
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;';
  const root = host.attachShadow({ mode: 'open' });
  // Shadow DOM retargets input events to the host. Page hotkeys may therefore
  // mistake typing in a note for page navigation. Keep native editing defaults.
  for (const type of ['keydown', 'keypress', 'keyup']) root.addEventListener(type, event => event.stopPropagation());
  const style = document.createElement('style');
  style.textContent = overlayStyles;
  root.append(style); document.documentElement.append(host);
  const highlightStyle = document.createElement('style'); highlightStyle.dataset.inscriboComments = '';
  highlightStyle.textContent = '::highlight(inscribo-comments){background-color:#edc46655;text-decoration:underline;text-decoration-color:#b2893b}';
  document.head.append(highlightStyle);
  let language: Language = 'en';
  let layout = () => {};
  let reveal = (_url: string): boolean => false;
  let renderedKey = '';
  let reindex = (): string[] | null => null;
  let focusOwner = (): string | undefined => undefined;
  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); }); };
  window.addEventListener('scroll', schedule, { capture: true, passive: true }); window.addEventListener('resize', schedule);
  const cleanups: (() => void)[] = [];
  const states = new Map<string, boolean>();
  const revisions = new Map<string, string>();
  let displayMode: CommentDisplayMode = 'hidden';
  let iconSource: string | null = null, iconBitmap: ImageBitmap | null = null, iconGeneration = 0;
  const paintMarker = (marker: HTMLElement) => {
    if (!iconBitmap) return;
    // Canvas avoids requesting a data URL under the host page's img-src policy.
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128; canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d'); if (!context) return;
    context.drawImage(iconBitmap, 0, 0); marker.replaceChildren(canvas);
  };
  function changeIcon(source: string | null) {
    if (source === iconSource) return;
    iconSource = source; const generation = ++iconGeneration;
    iconBitmap?.close(); iconBitmap = null;
    if (source) void createImageBitmap(markerBlob(source)).then(bitmap => {
      if (generation !== iconGeneration) { bitmap.close(); return; }
      iconBitmap = bitmap; root.querySelectorAll<HTMLElement>('.marker').forEach(paintMarker);
    }).catch(() => {}); // A corrupt image keeps the built-in marker.
  }
  function show(records: PageComment[], lang: Language, mode: CommentDisplayMode, customIcon: string | null = null, creation?: {record: PageComment; controls: CreationControls}) {
    records = mode === 'hidden' ? [] : records;
    if (creation) records = [...records.filter(record => record.url !== creation.record.url), creation.record];
    const nextKey = JSON.stringify([records, lang, mode, customIcon, creation?.record.url, creation?.controls.canSave]);
    if (nextKey === renderedKey) {
      const missing = reindex();
      if (missing) return missing;
    }
    const active = root.activeElement;
    const focus = active instanceof HTMLTextAreaElement ? {url: focusOwner(), start: active.selectionStart, end: active.selectionEnd, direction: active.selectionDirection, scrollTop: active.scrollTop} : null;
    renderedKey = nextKey;
    reindex = () => null; focusOwner = () => undefined;
    changeIcon(customIcon);
    if (displayMode !== mode) states.clear();
    reveal = () => false;
    displayMode = mode;
    controls.prune(new Set(records.map(record => record.url)));
    const alwaysVisible = mode === 'expanded';
    language = lang; host.lang = lang;
    for (const cleanup of cleanups.splice(0)) cleanup();
    root.querySelectorAll('.marker,.bubble').forEach(element => element.remove());
    if (!records.length) { layout = () => {}; CSS.highlights.delete('inscribo-comments'); return []; }
    const index = indexDocument(), ranges: Range[] = [], entries: OverlayEntry[] = [];
    const missing: string[] = [];
    const t = (key: string) => i18n.t(key, language);
    for (const record of records) {
      if (revisions.get(record.url) !== (record.revision ?? record.updatedAt)) states.delete(record.url);
      revisions.set(record.url, record.revision ?? record.updatedAt);
      const range = resolveAnchor(index, record.url);
      if (!range) { missing.push(record.url); continue; }
      ranges.push(range);
      const block = anchorBlock(range);
      const marker = document.createElement('button'); marker.className = 'marker'; marker.type = 'button';
      marker.setAttribute('aria-label', t('Show comment')); marker.innerHTML = markerIcon; paintMarker(marker);
      const bubble = document.createElement('section'); bubble.className = 'bubble'; bubble.setAttribute('aria-label', t('Page comment')); bubble.hidden = true; bubble.id = 'comment-' + crypto.randomUUID(); bubble.setAttribute('role', 'dialog'); marker.setAttribute('aria-controls', bubble.id); marker.setAttribute('aria-haspopup', 'dialog');
      const body = document.createElement('p'); body.className = 'body'; body.textContent = record.comment;
      const close = document.createElement('button'); close.type = 'button'; close.className = 'icon-action';
      close.innerHTML = closeIcon; close.title = t('Close'); close.setAttribute('aria-label', t('Close'));
      bubble.append(body);
      const interacting = controls.attach(bubble, record, mode, t, schedule, alwaysVisible ? undefined : close, creation?.record.url === record.url ? creation.controls : undefined);
      root.append(marker, bubble);
      let pinned = states.get(record.url) ?? false, hovered = false;
      let openTimer: ReturnType<typeof setTimeout>, closeTimer: ReturnType<typeof setTimeout>;
      const expanded = () => alwaysVisible || pinned || hovered || interacting();
      const update = () => { marker.setAttribute('aria-expanded', String(expanded())); schedule(); };
      const enter = () => { clearTimeout(closeTimer); openTimer = setTimeout(() => { hovered = true; update(); }, 150); };
      const leave = () => { clearTimeout(openTimer); closeTimer = setTimeout(() => { hovered = false; update(); }, 180); };
      marker.onmouseenter = enter; marker.onmouseleave = leave; bubble.onmouseenter = enter; bubble.onmouseleave = leave;
      marker.onclick = () => { if (alwaysVisible) return; pinned = !pinned; states.set(record.url, pinned); hovered = false; clearTimeout(openTimer); update(); };
      close.onclick = () => { pinned = false; hovered = false; states.set(record.url, false); clearTimeout(openTimer); clearTimeout(closeTimer); update(); marker.focus(); };
      bubble.onkeydown = event => { if (!alwaysVisible && event.key === 'Escape' && !interacting()) { event.stopPropagation(); close.click(); } };
      cleanups.push(() => { clearTimeout(openTimer); clearTimeout(closeTimer); });
      entries.push({ url: record.url, open: () => { pinned = true; states.set(record.url, true); update(); }, range, block, marker, bubble, expanded }); update();
    }
    CSS.highlights.set('inscribo-comments', new Highlight(...ranges));
    focusOwner = () => entries.find(entry => entry.bubble.contains(root.activeElement))?.url;
    // Page-only mutations must not replace a live textarea: doing so drops focus,
    // the caret and IME composition even when the draft text itself is preserved.
    reindex = () => {
      const index = indexDocument();
      const resolved = new Map(records.map(record => [record.url, resolveAnchor(index, record.url)]));
      const missing = records.filter(record => !resolved.get(record.url)).map(record => record.url);
      if (records.length - missing.length !== entries.length || entries.some(entry => !resolved.get(entry.url))) return null;
      for (const entry of entries) {
        entry.range = resolved.get(entry.url)!;
        entry.block = anchorBlock(entry.range);
      }
      CSS.highlights.set('inscribo-comments', new Highlight(...entries.map(entry => entry.range)));
      schedule();
      return missing;
    };
    layout = createOverlayLayout(entries, onViewed, creation?.record.url);
    reveal = url => {
      const entry = entries.find(entry => entry.url === url);
      if (!entry) return false;
      const target = entry.range.startContainer.parentElement;
      target?.scrollIntoView({block: 'center', inline: 'nearest', behavior: 'instant'});
      entry.open(); return true;
    };
    if (focus?.url) {
      layout();
      const input = entries.find(entry => entry.url === focus.url)?.bubble.querySelector('textarea');
      if (input && !input.disabled && !input.closest<HTMLElement>('.bubble')?.hidden) {
        input.focus({preventScroll: true}); input.setSelectionRange(focus.start, focus.end, focus.direction); input.scrollTop = focus.scrollTop;
      }
    }
    schedule(); return missing;
  }
  return { show, forget: (url: string) => controls.forget(url), edit: (url: string, select = false) => { reveal(url); controls.edit(url, select); }, dirty: (url: string) => controls.dirty(url), reveal: (url: string) => reveal(url), clear() { renderedKey = ''; reindex = () => null; focusOwner = () => undefined; reveal = () => false; layout = () => {}; for (const cleanup of cleanups.splice(0)) cleanup(); root.querySelectorAll('.marker,.bubble').forEach(element => element.remove()); CSS.highlights.delete('inscribo-comments'); }, destroy() {
    iconGeneration++; iconBitmap?.close(); iconBitmap = null;
    for (const cleanup of cleanups) cleanup(); cancelAnimationFrame(frame);
    window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule);
    CSS.highlights.delete('inscribo-comments'); host.remove(); highlightStyle.remove();
  } };
}
