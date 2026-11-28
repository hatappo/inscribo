/** Geometry and visibility only; note persistence and editing stay in the overlay controller. */
export type OverlayEntry = {
  url: string;
  open: () => void;
  range: Range;
  block: Element;
  marker: HTMLButtonElement;
  bubble: HTMLElement;
  expanded: () => boolean;
};

export function createOverlayLayout(entries: OverlayEntry[], onViewed: (url: string) => void, draftUrl?: string): () => void {
  const notified = new Set<string>();
  return () => {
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
      const showingNote = !bubble.hidden && !bubble.querySelector<HTMLElement>('.body')!.hidden && draftUrl !== url;
      if (!showingNote) notified.delete(url);
      else if (!notified.has(url)) { notified.add(url); onViewed(url); }
    }
  };
}

export function anchorBlock(range: Range): Element {
  let block = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement!;
  while (block.parentElement && ['inline', 'contents'].includes(getComputedStyle(block).display)) block = block.parentElement;
  return block;
}
