<script lang="ts">
  import { browser } from 'wxt/browser';
  import Hint from './Hint.svelte';
  import { tooltipAttributes } from './tooltip-attributes';
  import IconAction from './IconAction.svelte';
  import refreshIcon from './assets/refresh-cw.svg?raw';
  import BookmarkTransfer from './BookmarkTransfer.svelte';
  import type { NoteData } from './comments/list';
  let { data, t, notify }: {data: NoteData | null; t: (key: string) => string; notify: (message: string) => void} = $props();
  let error = $state(''), refreshing = $state(false);
  async function refreshNotes() {
    if (refreshing) return;
    refreshing = true; error = '';
    try {
      const result = await browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'refresh'});
      if (!result?.ok) throw new Error('Refresh failed');
      notify('Notes refreshed.');
    } catch { error = 'Could not refresh notes. Please try again.'; }
    finally { refreshing = false; }
  }
  async function openBookmarks() {
    if (!data?.storage.folder) return;
    error = '';
    try { await browser.tabs.create({url: 'chrome://bookmarks/?id=' + encodeURIComponent(data.storage.folder.id)}); }
    catch { error = 'Could not open the bookmark folder. Please try again.'; }
  }

</script>
<section class="note-settings" aria-label={t('Comment storage')}>
  <h2>{t('Comment storage')}</h2>
  <div class="folder-row">
    {#if data?.storage.folder}
      <p class="help">{t('Bookmark folder')}: <Hint text={t('Manage bookmarks')}>
        {#snippet children(attributes)}
          <button {...tooltipAttributes(attributes)} class="folder-link" onclick={openBookmarks}>{data?.storage.folder?.title}</button>
        {/snippet}
      </Hint></p>
    {:else if data}
      <p class="help">{t(data.storage.state === 'missing' ? 'The comment folder is missing. Choose a folder again.' : 'Initialize Inscribo to allow bookmark access and prepare your note folder. This is only needed once.')}</p>
    {/if}
    <IconAction id="refresh-bookmarks" label={t('Refresh')} hint={t('Refresh from bookmarks')} icon={refreshIcon} busy={refreshing} onclick={refreshNotes} />
  </div>
  {#if data?.storage.folder}<p class="help">{t('Notes are bookmark titles.')}</p>{/if}
  <BookmarkTransfer ready={data?.storage.state === 'ready'} legacy={data?.legacyRecords ?? []} {t} {notify} />
  {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
</section>
<style>
  .note-settings{border-top:1px solid var(--color-surface-200-800);margin-top:24px;padding-top:4px}
  .folder-row{display:flex;align-items:center;gap:8px;margin:12px 0}.folder-row p{min-width:0;margin:0;overflow-wrap:anywhere}
  .folder-link{font-weight:600;text-decoration:underline;text-underline-offset:3px}.folder-link:hover{color:var(--color-primary-700-300)}
</style>
