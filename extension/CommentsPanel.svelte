<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { browser } from 'wxt/browser';
  import { pageKey, quoteLabel, type PageComment } from './comments/anchor';
  import type { CommentStorageState, FolderChoice } from './comments/bookmark-store';
  import type { CommentDraft } from './comments/background';
  let { t, draft, onclose }: { t: (key: string) => string; draft: CommentDraft | null; onclose: () => void } = $props();
  let storage = $state<CommentStorageState>({state: 'setup', legacyCount: 0, duplicateCount: 0});
  let choices = $state<FolderChoice[]>([]), folderChoice = $state(''), legacyRecords = $state<PageComment[]>([]);
  let refreshVersion = 0;
  let initialText = $state(''), existingCount = $state(0), pendingSave = $state(false);
  let records = $state<PageComment[]>([]), selected = $state(''), comment = $state('');
  let original = $state<PageComment | null>(null), busy = $state(true), error = $state(''), status = $state('');
  let pageStatus = $state<{page: string; missing: string[]; error: string} | null>(null);
  let handled = '', initialized = $state(false), pending = $state<CommentDraft | null>(null);
  const dirty = $derived(Boolean(selected) && comment !== (original?.comment ?? initialText));
  async function request(operation: string, extra: Record<string, unknown> = {}) {
    const result = await browser.runtime.sendMessage({ type: 'my-portal:comments', operation, ...extra });
    if (!result?.ok) throw new Error(result?.error || 'Could not save or load comments. Please try again.');
    return result;
  }
  async function refresh() {
    const version = ++refreshVersion, result = await request('list');
    if (version === refreshVersion) { records = result.records; storage = result.storage; legacyRecords = result.legacyRecords; }
    return result;
  }
  async function prepareStorage(choice?: string) {
    // Request directly from Save / folder selection, while the user gesture is active.
    if (!await browser.permissions.request({permissions: ['bookmarks']})) throw new Error('Bookmark access was not granted.');
    const result = await request('setup-storage', {choice});
    choices = result.choices; folderChoice = choices[0]?.id ?? '';
    existingCount = result.existingCount;
    const current = await refresh();
    if (!choices.length) adoptMigratedOriginal(current.records);
    return !choices.length;
  }
  async function connect(choice?: string) {
    if (pendingSave) { await save(choice); return; }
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
    busy = true;
    try {
      const result = await refresh();
      original = result.records.find((record: PageComment) => record.url === url) ?? null;
      const pageTitle = Array.from(title.replace(/\s+/g, ' ').trim()).slice(0, 500).join('');
      initialText = pageTitle ? pageTitle + '\n' : '';
      selected = url; comment = original?.comment ?? initialText; status = ''; error = ''; pendingSave = false;
    } catch { error = 'Could not save or load comments. Please try again.'; }
    finally { busy = false; }
    await tick();
    const input = document.getElementById('comment-body') as HTMLTextAreaElement | null;
    input?.focus();
    if (!original) input?.select();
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
  onMount(() => {
    if (!draft) document.getElementById('comments-heading')?.focus();
    void refresh().catch(() => { error = 'Could not save or load comments. Please try again.'; }).finally(() => { busy = false; initialized = true; });
    void browser.storage.session.get('commentPageStatus').then(saved => { pageStatus = saved.commentPageStatus as typeof pageStatus ?? null; }).catch(() => {});
    const statusChanged = (changes: Record<string, {newValue?: unknown}>, area: string) => { if (area === 'session' && changes.commentPageStatus) pageStatus = changes.commentPageStatus.newValue as typeof pageStatus ?? null; };
    browser.storage.onChanged.addListener(statusChanged);
    const changed = (message: {type?: string}) => {
      if (message.type === 'my-portal:comments-changed') void refresh().catch(() => { error = 'Could not save or load comments. Please try again.'; });
    };
    browser.runtime.onMessage.addListener(changed);
    return () => { ++refreshVersion; browser.storage.onChanged.removeListener(statusChanged); browser.runtime.onMessage.removeListener(changed); };
  });
  async function save(choice?: string) {
    if (busy || !selected || !comment.trim()) return;
    busy = true; error = ''; status = ''; pendingSave = true;
    try {
      if ((storage.state !== 'ready' || storage.legacyCount || choices.length) && !await prepareStorage(choice)) return;
      await request('save', { record: { url: selected, comment, updatedAt: new Date().toISOString() }, expectedRevision: original?.revision ?? original?.updatedAt ?? null });
      const result = await refresh(); original = result.records.find((record: PageComment) => record.url === selected) ?? null; comment = original?.comment ?? comment; status = 'Saved'; pendingSave = false;
    } catch (failure) { error = failure instanceof Error ? failure.message : 'Could not save or load comments. Please try again.'; pendingSave = false; await refresh().catch(() => {}); }
    finally { busy = false; }
  }
  async function remove() {
    if (!original || busy || !confirm(t('Delete this comment?'))) return;
    busy = true; error = '';
    try { await request('delete', { record: $state.snapshot(original), expectedRevision: original.revision ?? original.updatedAt }); await refresh(); selected = ''; original = null; comment = ''; }
    catch (failure) { error = failure instanceof Error ? failure.message : 'Could not save or load comments. Please try again.'; }
    finally { busy = false; }
  }
  function openBookmarks() {
    if (storage.folder) void browser.tabs.create({url: 'chrome://bookmarks/?id=' + encodeURIComponent(storage.folder.id)});
  }
  function mayLeave() { return !dirty || confirm(t('Discard unsaved changes?')); }
  function exportComments(items: PageComment[] = records) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(items.map(({url, comment, updatedAt}) => ({url, comment, updatedAt})), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'my-portal-comments.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>
<main id="page-comments">
  <div class="settings-title-row"><h1 id="comments-heading" tabindex="-1">{t('Page comments')}</h1><button class="btn icon-button" aria-label={t('Close comments')} onclick={() => { if (mayLeave()) onclose(); }} disabled={busy}>×</button></div>
  <p class="help">{t('Select text on a page, then right-click to add a comment.')}</p>
  <section class="comment-storage" aria-label={t('Comment storage')}>
    {#if storage.state === 'ready'}
      <p class="help">{t('Bookmark folder')}: <button class="folder-link" onclick={openBookmarks} title={t('Manage bookmarks')}>{storage.folder?.title}</button></p>
      <p class="help">{t('Comments are bookmark titles. Line breaks use two spaces.')}</p>
    {:else}
      <p class="help">{t(storage.state === 'missing' ? 'The comment folder is missing. Choose a folder again.' : 'An inscribo bookmark folder is prepared automatically when you save.')}</p>
      {#if choices.length}
        <p class="help">{t('Several inscribo folders were found. Choose one to continue.')}</p>
        <label for="comment-folder">{t('Choose an existing inscribo folder')}</label>
        <select id="comment-folder" class="select" bind:value={folderChoice} disabled={busy}>{#each choices as choice}<option value={choice.id}>{choice.label}</option>{/each}</select>
        <div class="actions"><button class="btn btn-sm preset-filled-primary-500" disabled={busy || !folderChoice} onclick={() => connect(folderChoice)}>{t('Use this folder')}</button><button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => connect('new')}>{t('Create a new folder')}</button></div>
      {:else if storage.state === 'missing'}
        <button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => connect()}>{t('Choose a folder again')}</button>
      {/if}
    {/if}
    {#if existingCount}<p class="help" role="status">{t('Using an existing folder. Existing bookmarks:')} {existingCount}</p>{/if}
    {#if storage.legacyCount}
      <p class="help">{t('Previous local comments are kept until migration is verified.')} ({storage.legacyCount})</p>
      <div class="actions"><button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => connect()}>{t(storage.state === 'ready' ? 'Retry migration' : 'Migrate previous comments')}</button><button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => exportComments(legacyRecords)}>{t('Export previous comments')}</button></div>
    {/if}
    {#if storage.duplicateCount}<p class="error">{t('Multiple bookmarks use this comment URL. Remove the duplicates in Chrome first.')}</p>{/if}
  </section>
  {#if pending}<div class="comment-pending"><p>{t('A new selection is waiting. Save your current comment or discard its changes.')}</p><button class="btn preset-tonal" disabled={busy} onclick={() => { if (mayLeave() && pending) void applyDraft(pending); }}>{t('Open new selection')}</button></div>{/if}
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
  {#if selected}
    {#if pageStatus?.page === pageKey(selected) && (pageStatus.error || pageStatus.missing.includes(selected))}<p class="error" role="status">{t(pageStatus.error || 'The text could not be located. The comment is still saved.')}</p>{/if}
    <form onsubmit={event => { event.preventDefault(); void save(); }}>
      <a class="comment-page" href={selected} target="_blank" rel="noreferrer">{new URL(selected).hostname} ↗</a>
      <blockquote class="comment-quote">{quoteLabel(selected)}</blockquote>
      <label for="comment-body">{t('Comment')}</label>
      <textarea id="comment-body" class="textarea" rows="6" maxlength="10000" bind:value={comment} disabled={busy}></textarea>
      <div class="actions"><button type="submit" class="btn preset-filled-primary-500" disabled={busy || choices.length > 0 || !comment.trim()}>{t('Save comment')}</button><button type="button" class="btn preset-tonal" disabled={busy} onclick={() => { if (mayLeave()) { selected = ''; original = null; pendingSave = false; } }}>{t('Cancel')}</button>{#if original}<button type="button" class="btn hover:preset-tonal-error" disabled={busy || storage.state !== 'ready'} onclick={remove}>{t('Delete')}</button>{/if}</div>
      <p role="status" class="help">{t(status)}</p>
    </form>
  {/if}
  <div class="section-heading"><h2>{t('Saved comments')} <span class="help">{records.length}</span></h2><button class="btn btn-sm preset-tonal" disabled={busy || !records.length} onclick={() => exportComments()}>{t('Export JSON')}</button></div>

  {#if !busy && !records.length}<p class="help">{t('No comments yet.')}</p>{/if}
  <ul class="comment-list">
    {#each records.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)) as record (record.url)}
      <li><button class="comment-row" disabled={busy} onclick={() => { if (mayLeave()) void select(record.url); }}><span class="comment-origin">{new URL(pageKey(record.url)).hostname}</span><span class="comment-excerpt">{quoteLabel(record.url)}</span><span class="comment-preview">{record.comment}</span></button></li>
    {/each}
  </ul>
</main>
<style>
  #page-comments{flex:1;min-height:0}.comment-page{font-size:12px;color:var(--color-primary-700-300);overflow-wrap:anywhere}
  .comment-quote{margin:12px 0;border-left:3px solid var(--color-primary-400);padding:8px 12px;background:var(--color-surface-100-900);border-radius:0 6px 6px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;max-height:140px;overflow:auto}
  .comment-list{list-style:none;padding:0;margin:8px 0}.comment-list li{border-bottom:1px solid var(--color-surface-200-800)}
  .comment-row{text-align:left;width:100%;display:grid;gap:5px;padding:12px 8px;border-radius:6px}.comment-row:hover{background:var(--color-surface-100-900)}
  .comment-origin{font-size:10px;color:var(--color-surface-600-400)}.comment-excerpt,.comment-preview{display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.comment-excerpt{font-size:12px;font-weight:600}.comment-preview{font-size:12px;color:var(--color-surface-600-400)}
  .comment-storage{margin:14px 0;padding:12px;border:1px solid var(--color-surface-200-800);border-radius:8px}.comment-storage .help{margin:0 0 8px}.folder-link{font-weight:600;text-decoration:underline;text-underline-offset:3px}.folder-link:hover{color:var(--color-primary-700-300)}.comment-storage select{width:100%;margin-top:6px}
  #comments-heading:focus{outline:none}
  .comment-pending{padding:10px;border:1px solid var(--color-warning-400);border-radius:6px}
</style>
