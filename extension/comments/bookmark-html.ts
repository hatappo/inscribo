/** Netscape bookmark HTML, also used by Chrome's native import/export. */
export type TransferNode = {title: string; url?: string; children?: TransferNode[]; dateAdded?: number};
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const TRANSFER_ERRORS = {
  invalid: 'Choose a valid bookmark HTML file.',
  size: 'The bookmark file is too large. Use a file up to 5 MB with at most 5,000 entries and 32 folder levels.',
  stale: 'Bookmarks changed after the preview. Choose the file again to review the latest changes.',
  folders: 'Several destination folders have the same name. Rename them in Chrome before importing.',
  partial: 'Import stopped. Some changes may have been saved. Choose the file again to review and retry.',
} as const;
export function validateTree(value: unknown): TransferNode[] {
  let count = 0, size = 0;
  function read(nodes: unknown, depth: number): TransferNode[] {
    if (!Array.isArray(nodes)) throw new Error(TRANSFER_ERRORS.invalid);
    if (depth > 32) throw new Error(TRANSFER_ERRORS.size);
    return nodes.map(item => {
      if (++count > 5000) throw new Error(TRANSFER_ERRORS.size);
      if (!item || typeof item !== 'object' || typeof item.title !== 'string' || item.title.length > 10000) throw new Error(TRANSFER_ERRORS.invalid);
      size += item.title.length;
      const title = item.title.replace(/[\r\n\t\u2028\u2029]/g, ' ');
      if (item.url !== undefined && (typeof item.url !== 'string' || item.url.length > 24000 || item.children !== undefined)) throw new Error(TRANSFER_ERRORS.invalid);
      size += item.url?.length ?? 0;
      if (size > MAX_IMPORT_BYTES) throw new Error(TRANSFER_ERRORS.size);
      const dateAdded = Number.isFinite(item.dateAdded) && item.dateAdded >= 0 ? item.dateAdded : undefined;
      return item.url !== undefined ? {title, url: item.url, dateAdded} : {title, children: read(item.children ?? [], depth + 1), dateAdded};
    });
  }
  return read(value, 0);
}
export function importableUrl(value: string): boolean {
  try { return !Array.from(value).some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127) && ['http:', 'https:', 'ftp:', 'file:', 'chrome:', 'edge:', 'about:', 'mailto:', 'tel:'].includes(new URL(value).protocol); }
  catch { return false; }
}
const escape = (text: string) => text.replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]!));
export function bookmarkHtml(folder: TransferNode): string {
  function render(node: TransferNode, depth: number, root = false): string {
    const indent = '    '.repeat(depth), date = node.dateAdded === undefined ? '' : ` ADD_DATE="${Math.floor(node.dateAdded / 1000)}"`;
    if (node.url !== undefined) return `${indent}<DT><A HREF="${escape(node.url)}"${date}>${escape(node.title)}</A>\n`;
    return `${indent}<DT><H3${date}${root ? ' DATA-INSCRIBO-ROOT="true"' : ''}>${escape(node.title)}</H3>\n${indent}<DL><p>\n${(node.children ?? []).map(child => render(child, depth + 1)).join('')}${indent}</DL><p>\n`;
  }
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n' + render(folder, 1, true) + '</DL><p>\n';
}
/** Template contents stay inert: imported markup is never mounted or executed. */
export function parseBookmarkHtml(html: string, document: Document): TransferNode[] {
  if (new TextEncoder().encode(html).length > MAX_IMPORT_BYTES) throw new Error(TRANSFER_ERRORS.size);
  const template = document.createElement('template'); template.innerHTML = html;
  const list = template.content.querySelector('dl');
  if (!list) throw new Error(TRANSFER_ERRORS.invalid);
  let count = 0;
  function readList(dl: Element, depth: number): TransferNode[] {
    if (depth > 32) throw new Error(TRANSFER_ERRORS.size);
    const nodes: TransferNode[] = [];
    // Netscape files omit </DT>. Folder lists may be within a DT or its following sibling.
    for (const element of dl.querySelectorAll('h3, a')) {
      if (element.closest('dl') !== dl) continue;
      if (++count > 5000) throw new Error(TRANSFER_ERRORS.size);
      const title = element.textContent ?? '', seconds = Number(element.getAttribute('add_date'));
      const dateAdded = element.hasAttribute('add_date') && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
      if (element.tagName === 'A') {
        const url = element.getAttribute('href'); if (url === null) throw new Error(TRANSFER_ERRORS.invalid);
        nodes.push({title, url, dateAdded});
      } else {
        let following: Element | null = element.nextElementSibling;
        if (!following && element.parentElement?.tagName === 'DT') following = element.parentElement.nextElementSibling;
        while (following?.tagName === 'P') following = following.nextElementSibling;
        if (!following || following.tagName !== 'DL') throw new Error(TRANSFER_ERRORS.invalid);
        nodes.push({title, children: readList(following, depth + 1), dateAdded});
      }
    }
    return nodes;
  }
  const nodes = readList(list, 0);
  // Our export names the container for native Chrome import, but restores its contents here.
  const firstHeading = list.querySelector('h3');
  const contents = nodes.length === 1 && !nodes[0]!.url && firstHeading?.closest('dl') === list && firstHeading.getAttribute('data-inscribo-root') === 'true' ? nodes[0]!.children! : nodes;
  return validateTree(contents);
}
