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
  style.textContent = `
    :host{color-scheme:light;--comment-text:#1f2937;--card:#fff;--border:#dce1e5;--muted:#63717f;--hover:#f1f4f6}
    *{box-sizing:border-box}button{font:inherit;cursor:pointer;color:inherit}
    .marker{position:fixed;width:30px;height:30px;border:0;background:transparent;pointer-events:auto;display:grid;place-items:center;padding:0;filter:drop-shadow(0 2px 3px #22222218);border-radius:6px;transition:transform .16s ease,filter .16s ease}
    .marker svg,.marker canvas{width:100%;height:100%}.marker:hover{transform:translateY(-1px);filter:drop-shadow(0 3px 5px #22222230)}
    .marker:focus-visible{outline:2px solid #9e773e;outline-offset:3px}
    .marker[aria-expanded=true]{filter:drop-shadow(0 2px 5px #98703940)}
    .bubble{font:400 15px/1.75 system-ui,"Hiragino Kaku Gothic ProN","Yu Gothic",Meiryo,sans-serif;color:var(--comment-text);position:fixed;width:min(320px,calc(100vw - 24px));max-height:min(380px,calc(100vh - 24px));overflow:auto;padding:16px;background:var(--card);border:1px solid var(--border);border-radius:12px;box-shadow:0 18px 48px -12px #18232f38,0 3px 12px #18232f14;pointer-events:auto;transform-origin:var(--origin-x,16px) var(--origin-y,0px);animation:arrive .2s cubic-bezier(.16,1,.3,1)}
    .bubble[hidden],.marker[hidden]{display:none}.body{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;line-height:1.75}
    .card-controls{border-top:1px solid var(--border);margin-top:12px;padding-top:10px;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
    .body[hidden]+.card-controls{border-top:0;margin-top:0;padding-top:0}
    .card-actions{display:flex;align-items:center;gap:4px;flex:1}.card-controls button{font:500 12px/1.4 system-ui;border:0;border-radius:6px;background:transparent;padding:6px 8px;color:var(--muted)}
    .card-controls button:hover{background:var(--hover);color:var(--comment-text)}.card-controls button:focus-visible{outline:2px solid #9e773e;outline-offset:2px}.card-controls button:disabled{opacity:.5;cursor:default}
    .card-controls .icon-action{display:grid;place-items:center;flex:none;width:30px;height:30px;padding:6px}.icon-action svg{width:18px;height:18px}
    .display-modes{display:flex;gap:2px;border-radius:8px;background:var(--hover);padding:2px}.display-modes button{padding:5px;display:grid;place-items:center}.display-modes svg{width:19px;height:19px}.display-modes [aria-pressed=true]{background:var(--card);color:var(--comment-text);box-shadow:0 1px 3px #0002}
    .comment-input{font:inherit;line-height:1.6;width:100%;resize:vertical;min-height:100px;max-height:220px;color:var(--comment-text);background:var(--card);border:1px solid var(--border);border-radius:6px;padding:8px}.card-controls p{width:100%;margin:0;font-size:13px}.card-controls .error{color:light-dark(#a12727,#ffb4ab)}
    @keyframes arrive{from{opacity:0;transform:scale(.76)}to{opacity:1;transform:scale(1)}}
    @media(prefers-color-scheme:dark){:host{color-scheme:dark;--comment-text:#f1f5f9;--card:#222830;--border:#404851;--muted:#aab5c0;--hover:#323b45}}
    @media(prefers-reduced-motion:reduce){.bubble{animation:none}.marker{transition:none}}
  `;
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
    const index = indexDocument(), ranges: Range[] = [], entries: { url: string; open: () => void; range: Range; block: Element; marker: HTMLButtonElement; bubble: HTMLElement; expanded: () => boolean }[] = [];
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
    const notified = new Set<string>();
    layout = () => {
      for (const { url, range, block, marker, bubble, expanded } of entries) {
        const rect = Array.from(range.getClientRects()).find(rect => rect.width > 0 && rect.height > 0);
        const visible = rect && rect.bottom >= 0 && rect.top < innerHeight && rect.right >= 0 && rect.left < innerWidth;
        marker.hidden = !visible; bubble.hidden = !visible || !expanded();
        if (!rect || !visible) continue;
        // Avoid covering text immediately before a selection that begins mid-line.
        const above = rect.left < 38 || rect.left - block.getBoundingClientRect().left > 30;
        const x = Math.max(4, Math.min(innerWidth - 34, above ? rect.left : rect.left - 34));
        const y = Math.max(4, Math.min(innerHeight - 34, above ? rect.top - 32 : rect.top - 3));
        marker.style.left = x + 'px'; marker.style.top = y + 'px';
        const left = Math.max(12, Math.min(innerWidth - bubble.offsetWidth - 12, x));
        const top = Math.max(12, Math.min(innerHeight - bubble.offsetHeight - 12, Math.max(y + 36, rect.bottom + 6)));
        bubble.style.left = left + 'px'; bubble.style.top = top + 'px';
        bubble.style.setProperty('--origin-x', (x + 15 - left) + 'px');
        bubble.style.setProperty('--origin-y', (y + 15 - top) + 'px');
        const showingNote = !bubble.hidden && !bubble.querySelector<HTMLElement>('.body')!.hidden && creation?.record.url !== url;
        if (!showingNote) notified.delete(url);
        else if (!notified.has(url)) { notified.add(url); onViewed(url); }
      }
    };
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

function anchorBlock(range: Range): Element {
  let block = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement!;
  while (block.parentElement && ['inline', 'contents'].includes(getComputedStyle(block).display)) block = block.parentElement;
  return block;
}
