import {directiveUrl, pageKey, parseAnchor} from './anchor.ts';
import type {CommentBookmark, BookmarkStoreApi} from './bookmark-store.ts';
import {validateTree, importableUrl, TRANSFER_ERRORS, type TransferNode} from './bookmark-html.ts';

type Entry = {id: string; node: TransferNode; path: string[]; key: string};
export type ImportConflict = {key: string; url: string; current: string[]; incoming: {id: string; title: string; path: string[]}[]; blocked: boolean};
export type ImportPreview = {revision: string; additions: number; folders: number; identical: number; unsupported: number; conflicts: ImportConflict[]};
function urlKey(url: string): string {
  try { return directiveUrl(pageKey(url), parseAnchor(url)); } catch { return new URL(url).href; }
}
function flatten(nodes: CommentBookmark[]): CommentBookmark[] { return nodes.flatMap(node => [node, ...flatten(node.children ?? [])]); }
function entries(nodes: TransferNode[], path: string[] = [], prefix = ''): Entry[] {
  return nodes.flatMap((node, index) => {
    const id = prefix + index;
    return node.url !== undefined ? [{id, node, path, key: importableUrl(node.url) ? urlKey(node.url) : ''}] : entries(node.children ?? [], [...path, node.title], id + '/');
  });
}
function folderAdditions(folder: CommentBookmark, nodes: TransferNode[]): number {
  const known = new Set<string>();
  function collect(items: TransferNode[], path: string[], countNew: boolean): number {
    let count = 0;
    for (const item of items) if (item.url === undefined) {
      const next = [...path, item.title], key = JSON.stringify(next);
      if (countNew && !known.has(key)) count++;
      known.add(key); count += collect(item.children ?? [], next, countNew);
    }
    return count;
  }
  collect(folder.children ?? [], [], false);
  return collect(nodes, [], true);
}
async function revision(folder: CommentBookmark): Promise<string> {
  const values = flatten([folder]).map(node => [node.id, node.parentId, node.title, node.url]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
function plan(folder: CommentBookmark, nodes: TransferNode[]) {
  const current = new Map<string, CommentBookmark[]>(), groups = new Map<string, Entry[]>();
  for (const node of flatten(folder.children ?? [])) {
    if (node.url && importableUrl(node.url)) { const key = urlKey(node.url); current.set(key, [...current.get(key) ?? [], node]); }
  }
  let identical = 0, unsupported = 0;
  for (const entry of entries(nodes)) {
    if (!entry.key) { unsupported++; continue; }
    const group = groups.get(entry.key) ?? [];
    if (group.some(other => other.node.title === entry.node.title)) identical++;
    else { group.push(entry); groups.set(entry.key, group); }
  }
  const additions: Entry[] = [], conflicts: ImportConflict[] = [];
  for (const [key, group] of groups) {
    const matches = current.get(key) ?? [];
    if (group.length === 1 && matches.some(node => node.title === group[0]!.node.title)) { identical++; continue; }
    if (group.length === 1 && !matches.length) { additions.push(group[0]!); continue; }
    conflicts.push({key, url: group[0]!.node.url!, current: matches.map(node => node.title), incoming: group.map(entry => ({id: entry.id, title: entry.node.title!, path: entry.path})), blocked: matches.length > 1});
  }
  return {current, groups, additions, conflicts, identical, unsupported};
}
/** Called only by the trusted panel. Writes share the normal note-write queue. */
export function createBookmarkTransfer(bookmarks: BookmarkStoreApi['bookmarks'], getFolder: () => Promise<CommentBookmark>) {
  async function preview(value: unknown): Promise<ImportPreview> {
    const nodes = validateTree(value), folder = await getFolder(), result = plan(folder, nodes);
    return {revision: await revision(folder), additions: result.additions.length, folders: folderAdditions(folder, nodes), identical: result.identical, unsupported: result.unsupported, conflicts: result.conflicts};
  }
  async function apply(value: unknown, expected: unknown, choices: unknown) {
    const nodes = validateTree(value), folder = await getFolder();
    if (typeof expected !== 'string' || await revision(folder) !== expected) throw new Error(TRANSFER_ERRORS.stale);
    if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw new Error(TRANSFER_ERRORS.invalid);
    const result = plan(folder, nodes), selected = new Map(result.additions.map(entry => [entry.id, entry]));
    const selections = choices as Record<string, unknown>;
    if (Object.keys(selections).some(key => !result.conflicts.some(conflict => conflict.key === key))) throw new Error(TRANSFER_ERRORS.invalid);
    for (const conflict of result.conflicts) {
      const choice = selections[conflict.key];
      if (choice === undefined || choice === 'keep') continue;
      const entry = result.groups.get(conflict.key)!.find(item => item.id === choice);
      if (conflict.blocked || !entry) throw new Error(TRANSFER_ERRORS.invalid);
      selected.set(entry.id, entry);
    }
    // Detect ambiguous destination paths before any write, including empty folders.
    function preflight(incoming: TransferNode[], destination?: CommentBookmark) {
      for (const node of incoming) if (node.url === undefined) {
        const matches = destination?.children?.filter(child => !child.url && child.title === node.title) ?? [];
        if (matches.length > 1 || matches[0]?.unmodifiable) throw new Error(TRANSFER_ERRORS.folders);
        preflight(node.children ?? [], matches[0]);
      }
    }
    preflight(nodes, folder);
    let added = 0, updated = 0;
    async function write(incoming: TransferNode[], parent: CommentBookmark, prefix = '') {
      for (const [index, node] of incoming.entries()) {
        const id = prefix + index;
        if (node.url === undefined) {
          let child = parent.children?.find(item => !item.url && item.title === node.title);
          if (!child) { child = {...await bookmarks.create({parentId: parent.id, title: node.title}), children: []}; (parent.children ??= []).push(child); }
          await write(node.children ?? [], child, id + '/');
        } else {
          const entry = selected.get(id); if (!entry) continue;
          const existing = result.current.get(entry.key)?.[0];
          if (existing) { if (existing.title !== node.title) { await bookmarks.update(existing.id, {title: node.title}); updated++; } }
          else { await bookmarks.create({parentId: parent.id, title: node.title, url: node.url}); added++; }
        }
      }
    }
    try { await write(nodes, folder); } catch { throw new Error(TRANSFER_ERRORS.partial); }
    return {added, updated, skipped: entries(nodes).length - added - updated};
  }
  return {preview, apply};
}
