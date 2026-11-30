<script lang="ts">
  import {tick} from 'svelte';
  import {browser} from 'wxt/browser';
  import {createBookmarkLibrary, descendants, folderTrail, linkKind, type BookmarkNode} from './bookmark-library';
  import {searchTerms} from './comments/search';
  import Favicon from './Favicon.svelte';
  import IconAction from './IconAction.svelte';
  import refreshIcon from './assets/refresh-cw.svg?raw';
  import externalIcon from './assets/external-link.svg?raw';
  import searchIcon from './assets/search.svg?raw';

  let {t, notify, folderId = $bindable(''), query = $bindable('')}: {
    t: (key: string) => string; notify: (message: string) => void; folderId: string; query: string;
  } = $props();
  const library = createBookmarkLibrary();
  const root = $derived($library.state === 'ready' ? $library.root : undefined);
  const folders = $derived.by(() => {
    const index = new Map<string, BookmarkNode>();
    if (root) {
      index.set(root.id, root);
      for (const node of descendants(root)) if (node.url === undefined) index.set(node.id, node);
    }
    return index;
  });
  const current = $derived(folderId ? folders.get(folderId) ?? root :
    root?.children?.find(node => node.folderType === 'bookmarks-bar') ?? root);
  const children = $derived(current?.children ?? []);
  const trail = $derived(current ? folderTrail(current, folders) : []);
  const terms = $derived(searchTerms(query));
  const searching = $derived(terms.length > 0);
  const searchIndex = $derived.by(() => {
    if (!searching || !current) return [];
    return Array.from(descendants(current)).filter(node => node.url !== undefined).map(node => ({
      node, text: (node.title + '\n' + node.url).normalize('NFKC').toLowerCase()
    }));
  });
  const results = $derived(searchIndex.filter(entry => terms.every(term => entry.text.includes(term))));
  let limit = $state(50), requesting = $state(false), error = $state('');
  let main: HTMLElement;
  let heading = $state<HTMLHeadingElement>();
  function name(node: BookmarkNode) {
    if (node.id === root?.id) return t('All bookmarks');
    return node.title || node.url || t('Untitled folder');
  }
  function location(node: BookmarkNode) {
    const parent = folders.get(node.parentId ?? '');
    return parent ? folderTrail(parent, folders).map(name).join(' › ') : '';
  }
  async function navigate(folder: BookmarkNode) {
    folderId = folder.id; query = ''; limit = 50; error = '';
    await tick();
    main.scrollTop = 0;
    heading?.focus({preventScroll: true});
  }
  let refreshing = $state(false);
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    error = '';
    try {
      if (await library.refresh()) notify('Bookmarks refreshed.');
    } finally { refreshing = false; }
  }
  async function grant() {
    requesting = true; error = '';
    try {
      if (await browser.permissions.request({permissions: ['bookmarks']})) await library.refresh();
      else error = 'Bookmark access was not granted.';
    } catch { error = 'Bookmark access was not granted.'; }
    finally { requesting = false; }
  }
  async function openTab(url: string) {
    try { await browser.tabs.create({url}); error = ''; }
    catch { error = 'Could not open the bookmark. Please try again.'; }
  }
</script>

{#snippet folderIcon()}
  <svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 7V5.5C3 4.7 3.7 4 4.5 4H10l2.2 3H20c.8 0 1.5.7 1.5 1.5v10c0 .8-.7 1.5-1.5 1.5H4.5c-.8 0-1.5-.7-1.5-1.5V7Z"/></svg>
{/snippet}
{#snippet bookmark(node: BookmarkNode, path = '')}
  {@const kind = linkKind(node.url ?? '')}
  {#snippet label()}
    {#if kind === 'web'}<Favicon pageUrl={node.url!} />{/if}
    <span class="bookmark-text"><span>{name(node)}</span>{#if path}<small>{path}</small>{/if}</span>
  {/snippet}
  {#if kind === 'web'}
    <a class="entry" href={node.url} target="_blank" rel="noopener noreferrer">{@render label()}</a>
  {:else if kind === 'browser'}
    <button class="entry" onclick={() => openTab(node.url!)}>{@render label()}</button>
  {:else}
    <span class="entry unavailable" title={t('Open this item in Chrome’s bookmark manager.')}>{@render label()}</span>
  {/if}
{/snippet}

<main class="library" bind:this={main}>
  {#if $library.state === 'permission'}
    <h1>{t('Bookmarks')}</h1><p>{t('Allow access to browse your Chrome bookmarks.')}</p>
    <button class="btn" disabled={requesting} onclick={grant}>{t('Allow bookmark access')}</button>
  {:else if $library.state === 'error'}
    <p role="alert">{t('Could not load bookmarks.')}</p>
    <button class="btn" disabled={refreshing} onclick={refresh}>{t('Refresh')}</button>
  {:else if current}
    <div class="library-heading">
      <nav aria-label={t('Folder path')}>
        {#if trail.length > 1}
          <div class="crumbs">
            {#each trail.slice(0, -1) as folder (folder.id)}
              <button onclick={() => navigate(folder)}>{name(folder)}</button><span aria-hidden="true">›</span>
            {/each}
          </div>
        {/if}
        <h1 bind:this={heading} tabindex="-1" aria-current="location">{name(current)}</h1>
      </nav>
      <div class="library-actions">
        <IconAction label={t('Refresh')} hint={t('Refresh from bookmarks')} icon={refreshIcon} busy={refreshing} onclick={refresh} />
        <IconAction label={t('Manage bookmarks')} icon={externalIcon} onclick={() => openTab('chrome://bookmarks/?id=' + encodeURIComponent(current!.id))} />
      </div>
    </div>
    <div class="search">
      <span aria-hidden="true">{@html searchIcon}</span>
      <input type="search" aria-label={t('Search bookmarks in this folder')} placeholder={t('Search bookmarks in this folder')}
        value={query} oninput={event => { query = event.currentTarget.value; limit = 50; }} />
    </div>
    {#if searching}
      {#each results.slice(0, limit) as {node} (node.id)}
        {@render bookmark(node, location(node))}
      {:else}<p class="help" role="status">{t('No matching bookmarks.')}</p>{/each}
      {#if results.length > limit}<button class="btn" onclick={() => limit += 50}>{t('Show more results')}</button>{/if}
    {:else}
      {#each children.filter(node => node.url !== undefined) as node (node.id)}{@render bookmark(node)}{/each}
      {#each children.filter(node => node.url === undefined) as folder (folder.id)}
        {@const items = folder.children ?? []}
        <section class="folder-card">
          <h2><button class="card-heading" onclick={() => navigate(folder)}>
            {@render folderIcon()}<span>{name(folder)}</span><span class="chevron" aria-hidden="true">›</span>
          </button></h2>
          {#each items.slice(0, 4) as item (item.id)}
            {#if item.url !== undefined}{@render bookmark(item)}
            {:else}<button class="entry" onclick={() => navigate(item)}>{@render folderIcon()}{name(item)}<span class="chevron" aria-hidden="true">›</span></button>{/if}
          {/each}
          {#if items.length > 4}
            <button class="more" onclick={() => navigate(folder)}>{t('View folder')} <span aria-hidden="true">(+{items.length - 4})</span></button>
          {/if}
        </section>
      {/each}
      {#if !children.length}<p class="help">{t('This folder is empty.')}</p>{/if}
    {/if}
  {:else}
    <p class="help" role="status">{t('Loading bookmarks…')}</p>
  {/if}
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
</main>

<style>
  .library{flex:1;min-width:0}
  .crumbs{display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 6px;font-size:11px;color:var(--color-surface-600-400);overflow-wrap:anywhere}
  .crumbs button{cursor:pointer;text-align:start}.crumbs button:hover,.more:hover{text-decoration:underline}
  .library-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:3px 0 12px}
  .library-actions{display:flex;flex:none;gap:4px}
  .library-heading h1{font-size:21px;font-weight:650;letter-spacing:-.025em;overflow-wrap:anywhere;margin:0}
  .library-heading h1:focus{outline:0}
  .search{position:relative;margin-bottom:14px}.search span{position:absolute;inset:0 auto 0 10px;display:grid;align-items:center;color:var(--inscribo-ink);pointer-events:none}
  .search :global(svg),.folder-icon{width:16px;height:16px;flex:none}
  .search input{width:100%;padding:8px 8px 8px 34px;border:1px solid var(--color-surface-300-700);border-radius:6px;font-size:13px}
  .folder-card{margin:10px 0;padding:4px 6px 6px;background:var(--color-surface-100-900);border:1px solid var(--color-surface-200-800);border-radius:9px}
  .folder-card h2{margin:0;font-weight:650}
  .card-heading,.entry{display:flex;align-items:center;gap:9px;width:100%;padding:7px 8px;border-radius:5px;text-align:start;overflow-wrap:anywhere}
  .card-heading .folder-icon{color:var(--inscribo-ink);width:19px;height:19px}
  .entry{font-size:13px;line-height:1.45}.entry .folder-icon,.chevron,small,.unavailable{color:var(--color-surface-600-400)}
  .chevron{margin-inline-start:auto;padding-inline-start:4px}
  button,.entry[href]{cursor:pointer}.card-heading:hover,.entry:is(a,button):hover{background:var(--color-surface-200-800)}
  .bookmark-text{min-width:0}.bookmark-text span,small{display:block}small{margin-top:2px;font-size:11px}
  .more{padding:5px 8px;font-size:12px;color:var(--inscribo-ink)}
</style>
