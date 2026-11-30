import {browser, type Browser} from 'wxt/browser';
import {writable} from 'svelte/store';

export type BookmarkNode = Browser.bookmarks.BookmarkTreeNode;

export function* descendants(folder: BookmarkNode): Generator<BookmarkNode> {
  const stack = [...(folder.children ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    yield node;
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
}

type Library = {state: 'loading' | 'permission' | 'error'} | {state: 'ready'; root: BookmarkNode};

export function createBookmarkLibrary() {
  const store = writable<Library>({state: 'loading'});
  let watchingPermissions = false;
  let version = 0;
  let timer: ReturnType<typeof setTimeout>;
  let stopWatching: (() => void) | undefined;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { void load(); }, 80);
  }
  async function load() {
    if (!watchingPermissions) {
      browser.permissions.onAdded.addListener(added);
      browser.permissions.onRemoved.addListener(removed);
      watchingPermissions = true;
    }
    const request = ++version;
    try {
      const allowed = await browser.permissions.contains({permissions: ['bookmarks']});
      if (version !== request) return;
      if (!allowed) { store.set({state: 'permission'}); return false; }
      if (!stopWatching) {
        const bookmarks = browser.bookmarks;
        const events = [bookmarks.onCreated, bookmarks.onChanged, bookmarks.onMoved,
          bookmarks.onRemoved, bookmarks.onChildrenReordered, bookmarks.onImportEnded];
        for (const event of events) event.addListener(schedule);
        stopWatching = () => { for (const event of events) event.removeListener(schedule); };
      }
      const [root] = await browser.bookmarks.getTree();
      if (request !== version) return;
      store.set(root ? {state: 'ready', root} : {state: 'error'});
      return !!root;
    } catch {
      if (request === version) store.set({state: 'error'});
      return false;
    }
  }
  function removed(change: {permissions?: string[]}) {
    if (!change.permissions?.includes('bookmarks')) return;
    version++;
    clearTimeout(timer);
    store.set({state: 'permission'});
    stopWatching?.();
    stopWatching = undefined;
  }
  function added(change: {permissions?: string[]}) {
    if (change.permissions?.includes('bookmarks')) void load();
  }
  function reset() {
    version++;
    clearTimeout(timer);
    stopWatching?.();
    stopWatching = undefined;
    if (watchingPermissions) {
      browser.permissions.onAdded.removeListener(added);
      browser.permissions.onRemoved.removeListener(removed);
      watchingPermissions = false;
    }
    store.set({state: 'loading'});
  }
  return {subscribe: store.subscribe, refresh: load, reset};
}

export function folderTrail(folder: BookmarkNode, folders: Map<string, BookmarkNode>) {
  const trail = [];
  let node: BookmarkNode | undefined = folder;
  while (node) {
    trail.push(node);
    node = node.parentId ? folders.get(node.parentId) : undefined;
  }
  return trail.reverse();
}

export function linkKind(url: string) {
  try {
    const scheme = new URL(url).protocol;
    if (scheme === 'https:' || scheme === 'http:') return 'web';
    if (scheme === 'chrome:' || scheme === 'file:') return 'browser';
  } catch { /* Keep malformed bookmarks visible as plain text. */ }
  return 'unsupported';
}
