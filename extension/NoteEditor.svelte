<script lang="ts">
  import Favicon from './Favicon.svelte';
  import IconAction from './IconAction.svelte';
  import trashIcon from './assets/trash.svg?raw';
  import {quoteLabel} from './comments/anchor';

  let {url, comment = $bindable(''), existing, busy, canSave, canDelete, status, t, onsave, oncancel, ondelete, onopen}: {
    url: string;
    comment: string;
    existing: boolean;
    busy: boolean;
    canSave: boolean;
    canDelete: boolean;
    status: string;
    t: (key: string) => string;
    onsave: () => void;
    oncancel: () => void;
    ondelete: () => void;
    onopen: (event: MouseEvent, url: string) => void;
  } = $props();
</script>
<form onsubmit={event => { event.preventDefault(); onsave(); }}>
  <a class="comment-page" href={url} target="_blank" rel="noreferrer" onclick={event => { if (existing) onopen(event, url); }}><Favicon pageUrl={url} />{new URL(url).hostname} ↗</a>
  <blockquote class="comment-quote">{quoteLabel(url)}</blockquote>
  <label for="comment-body">{t('Comment')}</label>
  <textarea id="comment-body" class="textarea" rows="6" maxlength="10000" bind:value={comment} disabled={busy}></textarea>
  <p class="help">{t('Add tags at the end: #work #ideas.')}</p>
  <div class="actions editor-actions">
    <button type="submit" class="btn preset-filled-primary-500" disabled={busy || !canSave || !comment.trim()}>{t('Save comment')}</button>
    <button type="button" class="btn preset-tonal" disabled={busy} onclick={oncancel}>{t('Cancel')}</button>
    {#if existing}
      <IconAction label={t('Delete')} icon={trashIcon} class="delete-note" danger disabled={busy || !canDelete} onclick={ondelete} />
    {/if}
  </div>
  <p role="status" class="help">{t(status)}</p>
</form>
<style>
  .editor-actions{align-items:center}:global(.editor-actions .delete-note){margin-inline-start:auto}
  .comment-page{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--color-primary-700-300);overflow-wrap:anywhere}
  .comment-quote{margin:12px 0;border-left:3px solid var(--color-primary-400);padding:8px 12px;background:var(--color-surface-100-900);border-radius:0 6px 6px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;max-height:140px;overflow:auto}
</style>
