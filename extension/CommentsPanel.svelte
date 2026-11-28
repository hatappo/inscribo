<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SegmentedControl, Progress } from '@skeletonlabs/skeleton-svelte';
  import { filterNotes, type NoteScope, type NoteData } from './comments/list';
  import Favicon from './Favicon.svelte';
  import Onboarding from './Onboarding.svelte';
  import {tutorialStep, tutorialCompletion} from './comments/onboarding';
  import type {TutorialState} from './comments/onboarding-state';
  import {exampleNote} from './comments/example';
  import {indexNotes, searchNotes, searchTerms} from './comments/search';
  import openIcon from './assets/external-link.svg?raw';
  import Hint from './Hint.svelte';
  import IconAction from './IconAction.svelte';
  import { tooltipAttributes } from './tooltip-attributes';
  import NoteSearch from './NoteSearch.svelte';
  import {splitNoteTags, filterTags, tagSuggestions} from './comments/tags';
  import trashIcon from './assets/trash.svg?raw';
  import { browser } from 'wxt/browser';
  import { pageKey, quoteLabel, type PageComment } from './comments/anchor';
  import type { CommentStorageState, FolderChoice } from './comments/bookmark-store';
  import type { CommentDraft } from './comments/background';
  let { t, notify, draft, ondata, onsettings, tutorial, visible }: { t: (key: string) => string; notify: (message: string) => void; draft: CommentDraft | null; tutorial: TutorialState; visible: boolean; ondata: (data: NoteData) => void; onsettings: () => void } = $props();
  let storage = $state<CommentStorageState>({state: 'setup', legacyCount: 0, duplicateCount: 0});
  let choices = $state<FolderChoice[]>([]), folderChoice = $state('');
  let refreshVersion = 0, listScrollTop = 0;
  let initialText = $state(''), loading = $state(true);
  let records = $state<PageComment[]>([]), selected = $state(''), comment = $state('');
  let original = $state<PageComment | null>(null), busy = $state(true), error = $state(''), status = $state('');
  let pageStatus = $state<{page: string; missing: string[]; error: string} | null>(null);
  let handled = '', initialized = $state(false), pending = $state<CommentDraft | null>(null);
  let scope = $state<NoteScope>('all'), currentUrl = $state(''), currentTabId: number | undefined;
  let tabVersion = 0;
  let query = $state(''), appliedQuery = $state(''), selectedTags = $state<string[]>([]);
  const noteContents = $derived(new Map(records.map(record => [record.url, splitNoteTags(record.comment)])));
  const tagIndex = $derived(new Map(Array.from(noteContents, ([url, note]) => [url, note.tags])));
  const searchIndex = $derived(indexNotes(records));
  const orderedRecords = $derived(records.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  const scopedRecords = $derived(filterNotes(orderedRecords, scope, currentUrl));
  const terms = $derived(searchTerms(appliedQuery));
  const availableTags = $derived(tagSuggestions(scopedRecords, tagIndex));
  const visibleRecords = $derived(searchNotes(filterTags(scopedRecords, tagIndex, selectedTags), searchIndex, terms));
  const sampleUrl = exampleNote(browser.runtime.getManifest().homepage_url, 'Example')?.url;
  const step = $derived(tutorialStep(storage.state === 'ready', $tutorial.progress));
  const completedSteps = $derived(tutorialCompletion(storage.state === 'ready', $tutorial.progress));
  const firstNote = $derived(records.find(record => record.url === sampleUrl) ?? records[0]);
  const dirty = $derived(Boolean(selected) && comment !== (original?.comment ?? initialText));
  async function request(operation: string, extra: Record<string, unknown> = {}) {
    const result = await browser.runtime.sendMessage({ type: 'inscribo:comments', operation, ...extra });
    if (!result?.ok) throw new Error(result?.error || 'Could not save or load comments. Please try again.');
    if (result.tutorialWarning) tutorial.warn();
    return result;
  }
  async function refresh() {
    const version = ++refreshVersion;
    loading = true;
    try {
      const result = await request('list');
      if (version === refreshVersion) { records = result.records; storage = result.storage; ondata({records: result.records, storage: result.storage, legacyRecords: result.legacyRecords}); }
      return result;
    } finally { if (version === refreshVersion) loading = false; }
  }
  async function prepareStorage(choice?: string) {
    // Request directly from initialization / folder selection while the user gesture is active.
    if (!await browser.permissions.request({permissions: ['bookmarks']})) throw new Error('Bookmark access was not granted.');
    const result = await request('initialize-storage', {choice});
    choices = result.choices; folderChoice = choices[0]?.id ?? '';
    const current = await refresh();
    if (!choices.length) {
      adoptMigratedOriginal(current.records);
      if (result.existingCount > 0) notify('Using the existing note folder.');
    }
    return !choices.length;
  }
  async function connect(choice?: string) {
    busy = true; error = '';
    try { await prepareStorage(choice); }
    catch (failure) { error = failure instanceof Error ? failure.message : 'Could not save or load comments. Please try again.'; await refresh().catch(() => {}); }
    finally { busy = false; }
  }
  function adoptMigratedOriginal(items: PageComment[]) {
    if (!selected || !original || original.revision) return;
    const keepDraft = dirty;
    original = items.find(record => record.url === selected) ?? null;
    if (!keepDraft) comment = original?.comment ?? initialText;
  }
  async function select(url: string, title = '') {
    if (!selected) listScrollTop = document.getElementById('page-comments')?.scrollTop ?? 0;
    busy = true;
    try {
      const result = await refresh();
      original = result.records.find((record: PageComment) => record.url === url) ?? null;
      const pageTitle = Array.from(title.replace(/\s+/g, ' ').trim()).slice(0, 500).join('');
      initialText = pageTitle ? pageTitle + '\n' : '';
      selected = url; comment = original?.comment ?? initialText; status = ''; error = '';
    } catch { error = 'Could not save or load comments. Please try again.'; }
    finally { busy = false; }
    await tick();
    const input = document.getElementById('comment-body') as HTMLTextAreaElement | null;
    input?.focus();
    if (!original) input?.select();
    else void tutorial.record('openedNote');
  }
  async function applyDraft(value: CommentDraft) {
    pending = null;
    if (value.error) { error = value.error; return; }
    busy = true;
    try { if (value.url) await select(value.url, typeof value.title === 'string' ? value.title : ''); else await refresh(); }
    catch { error = 'Could not save or load comments. Please try again.'; }
    finally { busy = false; }
  }
  $effect(() => {
    if (!initialized || !draft || draft.requestId === handled) return;
    handled = draft.requestId;
    if (dirty) pending = draft; else void applyDraft(draft);
  });
  async function refreshCurrentPage() {
    const version = ++tabVersion;
    try {
      const [tab] = await browser.tabs.query({active: true, currentWindow: true});
      if (version !== tabVersion) return;
      currentTabId = tab?.id;
      try { currentUrl = tab?.url ? pageKey(tab.url) : ''; } catch { currentUrl = ''; }
    } catch { if (version === tabVersion) { currentUrl = ''; currentTabId = undefined; } }
  }
  async function openNote(event: MouseEvent, url: string) {
    event.preventDefault(); error = '';
    try { await request('open', {url}); }
    catch (failure) { error = failure instanceof Error ? failure.message : 'Could not open this note. Please try again.'; }
  }
  onMount(() => {
    void refreshCurrentPage();
    const activated = () => { void refreshCurrentPage(); };
    const updated = (id: number, change: {url?: string; status?: string}) => { if (id === currentTabId && (change.url || change.status === 'complete')) void refreshCurrentPage(); };
    browser.tabs.onActivated.addListener(activated); browser.tabs.onUpdated.addListener(updated);
    browser.windows.onFocusChanged.addListener(activated);
    void refresh().catch(() => { error = 'Could not save or load comments. Please try again.'; }).finally(() => { busy = false; initialized = true; });
    void browser.storage.session.get('commentPageStatus').then(saved => { pageStatus = saved.commentPageStatus as typeof pageStatus ?? null; }).catch(() => {});
    const statusChanged = (changes: Record<string, {newValue?: unknown}>, area: string) => {
      if (area === 'session' && changes.commentPageStatus) pageStatus = changes.commentPageStatus.newValue as typeof pageStatus ?? null;
    };
    browser.storage.onChanged.addListener(statusChanged);
    const changed = (message: {type?: string}) => {
      if (message.type === 'inscribo:comments-changed') void refresh().catch(() => { error = 'Could not save or load comments. Please try again.'; });
    };
    browser.runtime.onMessage.addListener(changed);
    return () => { ++refreshVersion; ++tabVersion; browser.tabs.onActivated.removeListener(activated); browser.tabs.onUpdated.removeListener(updated); browser.windows.onFocusChanged.removeListener(activated); browser.storage.onChanged.removeListener(statusChanged); browser.runtime.onMessage.removeListener(changed); };
  });
  async function save() {
    if (busy || storage.state !== 'ready' || storage.legacyCount || !selected || !comment.trim()) return;
    busy = true; error = ''; status = '';
    try {
      await request('save', { record: { url: selected, comment, updatedAt: new Date().toISOString() }, expectedRevision: original?.revision ?? original?.updatedAt ?? null });
      const result = await refresh(); original = result.records.find((record: PageComment) => record.url === selected) ?? null; comment = original?.comment ?? comment; status = 'Saved';
      void tutorial.record('openedNote');
    } catch (failure) { error = failure instanceof Error ? failure.message : 'Could not save or load comments. Please try again.'; await refresh().catch(() => {}); }
    finally { busy = false; }
  }
  async function remove() {
    if (!original || busy || !confirm(t('Delete this comment?'))) return;
    busy = true; error = '';
    try { await request('delete', { record: $state.snapshot(original), expectedRevision: original.revision ?? original.updatedAt }); await refresh(); selected = ''; original = null; comment = ''; }
    catch (failure) { error = failure instanceof Error ? failure.message : 'Could not save or load comments. Please try again.'; }
    finally { busy = false; }
  }
  function mayLeave() { return !dirty || confirm(t('Discard unsaved changes?')); }
  async function backToNotes() {
    if (busy || !mayLeave()) return;
    const previous = selected;
    selected = ''; original = null; comment = ''; initialText = ''; pending = null; error = ''; status = '';
    await tick();
    const row = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-note-url]')).find(element => element.dataset.noteUrl === previous);
    (row ?? document.getElementById('notes-heading'))?.focus({preventScroll: true});
    const main = document.getElementById('page-comments'); if (main) main.scrollTop = listScrollTop;
  }
</script>
{#snippet storageSetup()}
  {#if initialized && (storage.state !== 'ready' || storage.legacyCount || storage.duplicateCount)}
  <section class="comment-storage" aria-label={t('Comment storage')}>
    {#if storage.state !== 'ready'}
      <p class="help permission-help">{t(storage.state === 'missing' ? 'The comment folder is missing. Choose a folder again.' : 'Initialize Inscribo to allow bookmark access and prepare your note folder. This is only needed once.')}</p>
      {#if choices.length}
        <p class="help">{t('Several inscribo folders were found. Choose one to continue.')}</p>
        <label for="comment-folder">{t('Choose an existing inscribo folder')}</label>
        <select id="comment-folder" class="select" bind:value={folderChoice} disabled={busy}>{#each choices as choice}<option value={choice.id}>{choice.label}</option>{/each}</select>
        <div class="actions"><button class="btn btn-sm preset-filled-primary-500" disabled={busy || !folderChoice} onclick={() => connect(folderChoice)}>{t('Use this folder')}</button><button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => connect('new')}>{t('Create a new folder')}</button></div>
      {:else}
        <button id="initialize-notes" class="btn preset-filled-primary-500" disabled={busy} onclick={() => connect()}>{t(storage.state === 'missing' ? 'Choose a folder again' : 'Initialize Inscribo')}</button>
      {/if}
    {/if}
    {#if storage.legacyCount}
      <p class="help">{t('Previous local comments are kept until migration is verified.')} ({storage.legacyCount})</p>
      <div class="actions"><button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => connect()}>{t(storage.state === 'ready' ? 'Retry migration' : 'Migrate previous comments')}</button></div>
    {/if}
    {#if storage.duplicateCount}<p class="error">{t('Multiple bookmarks use this comment URL. Remove the duplicates in Chrome first.')}</p>{/if}
  </section>
  {/if}
{/snippet}
<main id="page-comments">
  {#if selected}<button class="back-link" disabled={busy} onclick={backToNotes}><span aria-hidden="true">←</span> {t('Back to notes')}</button>{/if}
  {#if selected || storage.state === 'ready'}{@render storageSetup()}{/if}
  {#if pending}<div class="comment-pending"><p>{t('A new selection is waiting. Save your current comment or discard its changes.')}</p><button class="btn preset-tonal" disabled={busy} onclick={() => { if (mayLeave() && pending) void applyDraft(pending); }}>{t('Open new selection')}</button></div>{/if}
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
  {#if selected}
    {#if pageStatus?.page === pageKey(selected) && (pageStatus.error || pageStatus.missing.includes(selected))}<p class="error" role="status">{t(pageStatus.error || 'The text could not be located. The comment is still saved.')}</p>{/if}
    <form onsubmit={event => { event.preventDefault(); void save(); }}>
      <a class="comment-page" href={selected} target="_blank" rel="noreferrer" onclick={event => { if (original) void openNote(event, selected); }}><Favicon pageUrl={selected} />{new URL(selected).hostname} ↗</a>
      <blockquote class="comment-quote">{quoteLabel(selected)}</blockquote>
      <label for="comment-body">{t('Comment')}</label>
      <textarea id="comment-body" class="textarea" rows="6" maxlength="10000" bind:value={comment} disabled={busy}></textarea>
      <p class="help">{t('Add tags at the end: #work #ideas.')}</p>
      <div class="actions editor-actions">
        <button type="submit" class="btn preset-filled-primary-500" disabled={busy || storage.state !== 'ready' || storage.legacyCount > 0 || choices.length > 0 || !comment.trim()}>{t('Save comment')}</button>
        <button type="button" class="btn preset-tonal" disabled={busy} onclick={backToNotes}>{t('Cancel')}</button>
        {#if original}
          <IconAction label={t('Delete')} icon={trashIcon} class="delete-note" danger disabled={busy || storage.state !== 'ready'} onclick={remove} />
        {/if}
      </div>
      <p role="status" class="help">{t(status)}</p>
    </form>
  {/if}
  {#if !selected && storage.state === 'ready'}
  <div class="section-heading">
    <h2 id="notes-heading" tabindex="-1">{t('Saved comments')}</h2>
    <SegmentedControl class="segmented-control scope-control" name="note-scope" value={scope} aria-label={t('Note list scope')}
      ids={{item: value => 'note-scope-' + value}} onValueChange={({value}) => { if (value === 'all' || value === 'page') scope = value; }}>
      <SegmentedControl.Control><SegmentedControl.Indicator />
        {#each ['all', 'page'] as value}
          <SegmentedControl.Item {value}><SegmentedControl.ItemHiddenInput aria-label={t(value === 'all' ? 'All' : 'Page')} /><SegmentedControl.ItemText>{t(value === 'all' ? 'All' : 'Page')}</SegmentedControl.ItemText></SegmentedControl.Item>
        {/each}
      </SegmentedControl.Control>
    </SegmentedControl>
  </div>
  <div class="scope-summary">
    <p class="help scope-context">{scope === 'all' ? t('Notes from all pages') : currentUrl || t('Open a web page.')}</p>
    <div class="count-summary">
      <span class="help result-count" role="status" aria-live="polite" aria-atomic="true">{visibleRecords.length} / {scopedRecords.length}</span>
      <Progress class="note-progress" value={loading ? null : scopedRecords.length ? visibleRecords.length / scopedRecords.length * 100 : 0}>
        <Progress.Circle style="--size:16px;--thickness:2px" aria-label={t(loading ? 'Loading notes' : 'Matching notes')}><Progress.CircleTrack /><Progress.CircleRange /></Progress.Circle>
      </Progress>
    </div>
  </div>
  {#if scopedRecords.length}
  <NoteSearch bind:query bind:selected={selectedTags} tags={availableTags} {t} onquery={value => appliedQuery = value} />
  {/if}
  {#if initialized && !busy && !visibleRecords.length}
    <div class="empty-notes">
      {#if scopedRecords.length && (terms.length || selectedTags.length)}
        <p class="help">{t('No matching notes.')}</p>
      {:else}
        <p class="help">{t(scope === 'page' ? 'No notes on this page.' : 'No notes yet.')}</p>
      {/if}
    </div>
  {/if}
  <ul class="comment-list">
    {#each visibleRecords as record (record.url)}
      <li><button class="comment-row" data-note-url={record.url} disabled={busy} onclick={() => { if (mayLeave()) void select(record.url); }}><span class="comment-origin"><Favicon pageUrl={record.url} />{new URL(pageKey(record.url)).hostname}</span><span class="comment-excerpt">{quoteLabel(record.url)}</span>{#if noteContents.get(record.url)?.body}<span class="comment-preview">{noteContents.get(record.url)?.body}</span>{/if}
        {#if tagIndex.get(record.url)?.length}
          <span class="note-tags">{#each tagIndex.get(record.url) ?? [] as tag (tag.key)}<span class="badge preset-tonal-primary note-tag">#{tag.label}</span>{/each}</span>
        {/if}
      </button><Hint text={t('Open note on page')}>
        {#snippet children(attributes)}
          <a {...tooltipAttributes(attributes)} class="note-open btn icon-button" href={record.url} target="_blank" rel="noreferrer" aria-label={t('Open note on page')} onclick={event => { void openNote(event, record.url); }}>{@html openIcon}</a>
        {/snippet}
      </Hint></li>
    {/each}
  </ul>
  {/if}
  {#if !selected && initialized && $tutorial.loaded}
    <Onboarding {step} completed={completedSteps} {tutorial} active={visible} {t} {onsettings} setup={storageSetup} example={firstNote?.url === sampleUrl} noteUrl={firstNote?.url} {busy} onopen={url => { void select(url); }} />
  {/if}
</main>
<style>
  .editor-actions{align-items:center}:global(.editor-actions .delete-note){margin-inline-start:auto}
  #page-comments{flex:1;min-height:0}.comment-page{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--color-primary-700-300);overflow-wrap:anywhere}
  .comment-quote{margin:12px 0;border-left:3px solid var(--color-primary-400);padding:8px 12px;background:var(--color-surface-100-900);border-radius:0 6px 6px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;max-height:140px;overflow:auto}
  .comment-list{list-style:none;padding:0;margin:8px 0}.comment-list li{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--color-surface-200-800)}
  .comment-row{flex:1;min-width:0;text-align:left;width:100%;display:grid;gap:5px;padding:12px 8px;border-radius:6px}.comment-row:hover{background:var(--color-surface-100-900)}
  .comment-origin{display:flex;align-items:center;gap:6px;min-height:16px;font-size:10px;color:var(--color-surface-600-400)}.comment-excerpt,.comment-preview{display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.comment-excerpt{font-size:12px;font-weight:600}.comment-preview{font-size:12px;color:var(--color-surface-600-400)}
  .note-tags{display:flex;flex-wrap:wrap;gap:4px}.note-tag{max-width:100%;font-size:11px;line-height:1.4;padding:2px 6px;border-radius:4px;white-space:normal;overflow-wrap:anywhere}
  .comment-storage{margin:14px 0;padding:12px;border:1px solid var(--color-surface-200-800);border-radius:8px}.comment-storage .help{margin:0 0 8px}.comment-storage select{width:100%;margin-top:6px}
  .section-heading{flex-wrap:wrap}
  .count-summary{display:flex;align-items:center;gap:6px;flex:none}.result-count{font-variant-numeric:tabular-nums;white-space:nowrap}
  :global(.note-progress){display:flex;flex:none;width:16px;color:var(--color-primary-600-400)}
  :global(.note-progress [data-part=circle]){width:16px;height:16px}
  :global(.note-progress [data-part=circle-track]){stroke:var(--color-surface-200-800)}
  :global(.note-progress [data-part=circle-range]){stroke:currentColor}
  @media(prefers-reduced-motion:reduce){:global(.note-progress [data-part=circle-range]){animation:none;transition:none}}
  .back-link{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--color-surface-600-400);margin-bottom:12px;cursor:pointer}.back-link:hover:not(:disabled){color:var(--note-text);text-decoration:underline;text-underline-offset:3px}.back-link:disabled{opacity:.5;cursor:default}#notes-heading:focus{outline:none}
  .note-open{flex:none}.scope-summary{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:8px}.scope-context{flex:1;min-width:0;overflow-wrap:anywhere;margin:0;font-size:11px}
  :global(.scope-control [data-part=control]){padding:2px;gap:1px}
  :global(.scope-control [data-part=item]){padding:4px 8px;font-size:12px;line-height:20px}
  .empty-notes{padding:8px 0}.empty-notes p{margin:4px 0}
  .comment-pending{padding:10px;border:1px solid var(--color-warning-400);border-radius:6px}
</style>
