import { readComment, parseAnchor, directiveUrl, pageKey, type PageComment } from './anchor.ts';

export const COMMENT_FOLDER_KEY = 'commentBookmarkFolderId';
export const LEGACY_COMMENT_PREFIX = 'page-comment:';
export const COMMENT_FOLDER_NAME = 'inscribo';
const errors = {
  setup: 'Set up bookmark storage before saving comments.',
  permission: 'Bookmark access was not granted.',
  missing: 'The comment folder is missing. Choose a folder again.',
  folderChoice: 'Choose an inscribo folder or create a new one.',
  conflict: 'This comment changed in another window. Reopen it before saving.',
  duplicate: 'Multiple bookmarks use this comment URL. Remove the duplicates in Chrome first.',
  migrationConflict: 'An existing bookmark conflicts with a previous comment. Your previous comments have been kept.',
  migrationVerification: 'Migration could not be verified. Your previous comments have been kept.',
} as const;
export const STORE_ERRORS = Object.values(errors);

export interface CommentBookmark {
  id: string; title: string; url?: string; parentId?: string; dateAdded?: number;
  children?: CommentBookmark[]; unmodifiable?: string; folderType?: string;
}
export interface BookmarkStoreApi {
  bookmarks: {
    getTree(): Promise<CommentBookmark[]>;
    getSubTree(id: string): Promise<CommentBookmark[]>;
    create(node: {parentId: string; title: string; url?: string}): Promise<CommentBookmark>;
    update(id: string, node: {title: string}): Promise<CommentBookmark>;
    remove(id: string): Promise<void>;
  };
  storage: {
    get(keys: null): Promise<Record<string, unknown>>;
    set(values: Record<string, unknown>): Promise<void>;
    remove(keys: string[]): Promise<void>;
  };
  hasPermission(): Promise<boolean>;
}
export interface CommentStorageState {
  state: 'ready' | 'setup' | 'permission' | 'missing';
  folder?: {id: string; title: string};
  legacyCount: number;
  duplicateCount: number;
}
export type FolderChoice = {id: string; label: string};

/** Two spaces are the intentional, human-readable newline convention. */
export function commentTitle(text: string): string {
  return text.replace(/\r\n|[\r\n\u2028\u2029]/g, '\n').replace(/\t/g, ' ').replace(/\n/g, '  ');
}
export function commentBody(title: string): string { return title.replace(/ {2}/g, '\n'); }
function flatten(nodes: CommentBookmark[]): CommentBookmark[] {
  return nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
}
function anchorUrl(node: CommentBookmark): string | undefined {
  try { return node.url ? directiveUrl(pageKey(node.url), parseAnchor(node.url)) : undefined; }
  catch { return undefined; }
}
function bookmarkComment(node: CommentBookmark): PageComment | null {
  try {
    // Chrome exposes creation time, not title-edit time. Revisions compare the actual bookmark contents.
    const record = readComment({url: node.url, comment: commentBody(node.title), updatedAt: new Date(node.dateAdded ?? 0).toISOString()});
    return {...record, revision: JSON.stringify([node.id, node.url, node.title])};
  } catch { return null; }
}
function legacyEntries(saved: Record<string, unknown>): [string, PageComment][] {
  return Object.entries(saved).flatMap(([key, value]) => {
    if (!key.startsWith(LEGACY_COMMENT_PREFIX)) return [];
    try { return [[key, readComment(value)] as [string, PageComment]]; } catch { return []; }
  });
}
function candidates(nodes: CommentBookmark[], parents: string[] = []): FolderChoice[] {
  return nodes.flatMap(node => {
    if (node.url || node.unmodifiable) return [];
    const path = node.title ? [...parents, node.title] : parents;
    return [...(node.title === COMMENT_FOLDER_NAME && node.parentId && !node.folderType ? [{id: node.id, label: path.join(' / ')}] : []), ...candidates(node.children ?? [], path)];
  });
}

/** Bookmarks are the source of truth. Local storage retains only the folder ID and pre-migration data. */
export function createBookmarkCommentStore(api: BookmarkStoreApi) {
  async function context() {
    const saved = await api.storage.get(null);
    const legacy = legacyEntries(saved);
    const id = typeof saved[COMMENT_FOLDER_KEY] === 'string' ? saved[COMMENT_FOLDER_KEY] : undefined;
    let state: CommentStorageState['state'] = 'setup';
    let folder: CommentBookmark | undefined;
    if (!await api.hasPermission()) state = 'permission';
    else if (id) {
      try { folder = (await api.bookmarks.getSubTree(id))[0]; } catch { /* Deleted folder or permission revoked while reading. */ }
      state = folder && !folder.url && !folder.unmodifiable && folder.parentId && !folder.folderType ? 'ready' : 'missing';
    }
    return {saved, legacy, id, folder, state, nodes: state === 'ready' ? flatten(folder?.children ?? []) : []};
  }
  async function read() {
    const ctx = await context();
    const unique = new Map<string, PageComment>();
    const counts = new Map<string, number>();
    for (const node of ctx.nodes) {
      const url = anchorUrl(node);
      if (url) counts.set(url, (counts.get(url) ?? 0) + 1);
      const record = bookmarkComment(node);
      if (record && !unique.has(record.url)) unique.set(record.url, record);
    }
    const storage: CommentStorageState = {
      state: ctx.state, legacyCount: ctx.legacy.length,
      duplicateCount: [...counts.values()].filter(count => count > 1).length,
      ...(ctx.state === 'ready' ? {folder: {id: ctx.folder!.id, title: ctx.folder!.title}} : {}),
    };
    // Keep old notes viewable until the user explicitly connects bookmark storage.
    return {records: ctx.id ? [...unique.values()] : ctx.legacy.map(([, record]) => record), storage, legacyRecords: ctx.legacy.map(([, record]) => record)};
  }
  async function requireFolder() {
    const ctx = await context();
    if (ctx.state !== 'ready') throw new Error(ctx.state === 'permission' ? errors.permission : ctx.state === 'missing' ? errors.missing : errors.setup);
    return ctx;
  }
  async function setup(choice?: string, example?: PageComment) {
    const ctx = await context();
    if (ctx.state === 'permission') throw new Error(errors.permission);
    if (ctx.state === 'ready') return {choices: [] as FolderChoice[], existingCount: 0};
    const tree = await api.bookmarks.getTree();
    const choices = candidates(tree);
    if (choice === undefined && choices.length > 1) return {choices, existingCount: 0};
    if (choice === undefined && choices.length === 1) choice = choices[0]!.id;
    let id: string, existingCount = 0;
    if (choice && choice !== 'new') {
      if (!choices.some(folder => folder.id === choice)) throw new Error(errors.folderChoice);
      id = choice;
      existingCount = flatten((await api.bookmarks.getSubTree(id))[0]?.children ?? []).filter(node => node.url).length;
    } else {
      // Chrome 134+ identifies permanent folders explicitly. Older Chrome uses ID 2 for Other Bookmarks.
      const parent = flatten(tree).find(node => !node.unmodifiable && node.folderType === 'other') ?? tree[0]?.children?.find(node => node.id === '2');
      if (!parent) throw new Error(errors.setup);
      id = (await api.bookmarks.create({parentId: parent.id, title: COMMENT_FOLDER_NAME})).id;
    }
    // Seed only an empty folder, before marking initialization complete. Retrying
    // after a partial failure adopts the existing bookmark instead of duplicating it.
    if (example && !existingCount && !ctx.legacy.length) {
      const record = readComment(example);
      await api.bookmarks.create({parentId: id, url: record.url, title: commentTitle(record.comment)});
    }
    await api.storage.set({[COMMENT_FOLDER_KEY]: id});
    return {choices: [] as FolderChoice[], existingCount};
  }
  async function write(operation: 'save' | 'delete', value: unknown, expectedRevision: unknown) {
    const record = readComment(value);
    const ctx = await requireFolder();
    const matches = ctx.nodes.filter(node => anchorUrl(node) === record.url);
    if (matches.length > 1) throw new Error(errors.duplicate);
    const current = matches[0];
    const revision = current ? JSON.stringify([current.id, current.url, current.title]) : null;
    if (revision !== expectedRevision) throw new Error(errors.conflict);
    if (operation === 'delete') { if (current) await api.bookmarks.remove(current.id); return; }
    const title = commentTitle(record.comment);
    if (current) await api.bookmarks.update(current.id, {title});
    else await api.bookmarks.create({parentId: ctx.folder!.id, url: record.url, title});
  }
  async function migrate() {
    const ctx = await requireFolder();
    if (!ctx.legacy.length) return;
    // Preflight all conflicts before writing anything. A partial failure can be retried without duplicates.
    for (const [, record] of ctx.legacy) {
      const matches = ctx.nodes.filter(node => anchorUrl(node) === record.url);
      if (matches.length > 1 || matches.some(node => node.title !== commentTitle(record.comment))) throw new Error(errors.migrationConflict);
    }
    const known = new Set(ctx.nodes.map(anchorUrl));
    for (const [, record] of ctx.legacy) {
      if (known.has(record.url)) continue;
      await api.bookmarks.create({parentId: ctx.folder!.id, url: record.url, title: commentTitle(record.comment)});
      known.add(record.url);
    }
    const verified = await requireFolder();
    if (verified.id !== ctx.id || ctx.legacy.some(([key, record]) => {
      const matches = verified.nodes.filter(node => anchorUrl(node) === record.url);
      return matches.length !== 1 || matches[0]!.title !== commentTitle(record.comment) || JSON.stringify(ctx.saved[key]) !== JSON.stringify(verified.saved[key]);
    })) throw new Error(errors.migrationVerification);
    await api.storage.remove(ctx.legacy.map(([key]) => key));
  }
  async function folderTree() { return (await requireFolder()).folder!; }
  return {read, setup, write, migrate, folderTree};
}
