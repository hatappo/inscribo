<script lang="ts">
  import IconAction from './IconAction.svelte';
  import importIcon from './assets/database-arrow-up.svg?raw';
  import exportIcon from './assets/database-arrow-down.svg?raw';
  import {browser} from 'wxt/browser';
  import {bookmarkHtml, parseBookmarkHtml, MAX_IMPORT_BYTES, TRANSFER_ERRORS, type TransferNode} from './comments/bookmark-html';
  import {commentTitle, commentBody} from './comments/bookmark-store';
  import type {ImportPreview} from './comments/bookmark-transfer';
  import type {PageComment} from './comments/anchor';
  let {ready, legacy, t, notify}: { ready: boolean; legacy: PageComment[]; t: (key: string) => string; notify: (message: string) => void} = $props();
  let busy = $state(false), error = $state(''), preview = $state<ImportPreview | null>(null);
  let nodes: TransferNode[] = [], choices = $state<Record<string,string>>({});
  let input: HTMLInputElement;
  async function request(operation: string, extra: Record<string, unknown> = {}) {
    const result = await browser.runtime.sendMessage({type: 'inscribo:comments', operation, ...extra});
    if (!result?.ok) throw new Error(result?.error || 'Could not transfer bookmarks. Please try again.');
    return result;
  }
  function download(html: string) {
    const url = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
    const link = document.createElement('a'); link.href = url; link.download = 'inscribo-bookmarks.html'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportBookmarks() {
    busy = true; error = '';
    try { download((await request('export-bookmarks')).html); }
    catch (failure) { error = failure instanceof Error ? failure.message : 'Could not transfer bookmarks. Please try again.'; }
    finally { busy = false; }
  }
  function exportLegacy() {
    download(bookmarkHtml({title: 'inscribo', children: legacy.map(note => ({title: commentTitle(note.comment), url: note.url}))}));
  }
  async function readFile(event: Event) {
    const fileInput = event.currentTarget as HTMLInputElement, file = fileInput.files?.[0]; fileInput.value = '';
    if (!file || busy || !ready) return;
    busy = true; error = ''; preview = null; nodes = []; choices = {};
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error(TRANSFER_ERRORS.size);
      nodes = parseBookmarkHtml(await file.text(), document);
      preview = (await request('preview-import', {nodes})).preview;
    } catch (failure) { error = failure instanceof Error ? failure.message : 'Could not transfer bookmarks. Please try again.'; }
    finally { busy = false; }
  }
  async function importBookmarks() {
    if (!preview || busy || !ready) return;
    busy = true; error = '';
    try {
      await request('import-bookmarks', {nodes, revision: preview.revision, choices: $state.snapshot(choices)});
      preview = null; nodes = []; choices = {};
      notify('Bookmarks imported.');
    } catch (failure) {
      // A retry must review a fresh snapshot, including any successfully written entries.
      preview = null; nodes = []; choices = {};
      error = failure instanceof Error ? failure.message : 'Could not transfer bookmarks. Please try again.';
    } finally { busy = false; }
  }
</script>
<div class="actions transfer-actions">
  <IconAction id="import-bookmarks" label={t('Import')} hint={t('Import bookmark HTML')} icon={importIcon} disabled={busy || !ready} onclick={() => input.click()} />
  <IconAction id="export-bookmarks" label={t('Export')} hint={t('Export bookmarks as HTML')} icon={exportIcon} disabled={busy || !ready} onclick={exportBookmarks} />
  <input bind:this={input} id="bookmark-import-file" type="file" accept=".html,.htm,text/html" aria-label={t('Import bookmark HTML')} hidden onchange={readFile} />
  {#if legacy.length}<button class="btn btn-sm preset-tonal" disabled={busy} onclick={exportLegacy}>{t('Export previous comments')}</button>{/if}
</div>
<p class="help">{t('Export this folder with its subfolders, or merge a bookmark HTML file into it.')}</p>
{#if preview}
<section class="import-preview" aria-label={t('Review import')}>
  <h3>{t('Review import')}</h3>
  <ul class="import-summary">
    <li>{t('New bookmarks')}: {preview.additions}</li>
    {#if preview.folders}<li>{t('New folders')}: {preview.folders}</li>{/if}
    <li>{t('Identical bookmarks skipped')}: {preview.identical}</li>
    {#if preview.unsupported}<li>{t('Unsupported URLs skipped')}: {preview.unsupported}</li>{/if}
    {#if preview.conflicts.length}<li>{t('Conflicts')}: {preview.conflicts.length}</li>{/if}
  </ul>
  {#each preview.conflicts as conflict, index (conflict.key)}
    <fieldset class="import-conflict" disabled={busy}>
      <legend>{t('Same URL, different text')}</legend>
      <p class="conflict-url">{conflict.url}</p>
      {#if conflict.current.length}
        <h4>{t('Existing text')}</h4>
        {#each conflict.current as text}<p class="conflict-text">{commentBody(text)}</p>{/each}
      {/if}
      {#each conflict.incoming as entry, optionIndex}
        <h4>{t('Imported text')} {conflict.incoming.length > 1 ? optionIndex + 1 : ''}</h4>
        {#if entry.path.length}<p class="help">{entry.path.join(' / ')}</p>{/if}
        <p class="conflict-text">{commentBody(entry.title)}</p>
      {/each}
      {#if conflict.blocked}
        <p class="help">{t('Multiple destination bookmarks use this URL. This URL will be skipped.')}</p>
      {:else}
        <label for={'import-choice-' + index}>{t('Import action')}</label>
        <select id={'import-choice-' + index} class="select" value={choices[conflict.key] ?? 'keep'} onchange={event => choices = {...choices, [conflict.key]: event.currentTarget.value}}>
          <option value="keep">{t(conflict.current.length ? 'Keep existing text' : 'Skip this URL')}</option>
          {#each conflict.incoming as entry, optionIndex}<option value={entry.id}>{t('Use imported text')} {conflict.incoming.length > 1 ? optionIndex + 1 : ''}</option>{/each}
        </select>
      {/if}
    </fieldset>
  {/each}
  <p class="help">{t('Existing bookmarks stay in their folders. Nothing is written until you import.')}</p>
  <div class="actions">
    <button class="btn btn-sm preset-filled-primary-500" disabled={busy || !ready} onclick={importBookmarks}>{t('Import')}</button>
    <button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => {preview = null; nodes = []; choices = {};}}>{t('Cancel')}</button>
  </div>
</section>
{/if}
{#if error}<p class="error" role="alert">{t(error)}</p>{/if}
<style>
  .transfer-actions{margin-top:8px;align-items:center}.import-preview{border:1px solid var(--color-surface-300-700);border-radius:8px;padding:12px;margin-top:12px}
  h3{font-size:13px;font-weight:600;margin:0 0 8px}.import-summary{list-style:disc;padding-inline-start:18px;font-size:12px;line-height:1.8}
  .import-conflict{border-top:1px solid var(--color-surface-200-800);padding:8px 0 0;margin-top:16px;min-width:0}
  legend,h4{font-size:12px;font-weight:600}h4{margin:10px 0 4px}
  .conflict-url{font-size:11px;overflow-wrap:anywhere;color:var(--color-surface-600-400);margin:4px 0 8px}
  .conflict-text{white-space:pre-wrap;overflow-wrap:anywhere;max-height:140px;overflow:auto;font-size:12px;background:var(--color-surface-100-900);padding:8px;border-radius:6px;margin:4px 0}
  .import-conflict label{font-size:12px;margin:10px 0 4px}.import-conflict .help{margin:4px 0}
</style>
