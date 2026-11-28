<script lang="ts">
  import { browser } from 'wxt/browser';
  let { pageUrl }: {pageUrl: string} = $props();
  let failedSource = $state('');
  const source = $derived.by(() => {
    const page = new URL(pageUrl);
    // Passage text is not part of the favicon lookup key.
    page.hash = '';
    const url = new URL('chrome-extension://' + browser.runtime.id + '/_favicon/');
    url.searchParams.set('pageUrl', page.href);
    url.searchParams.set('size', '32');
    return url.href;
  });
</script>
<span class="favicon" aria-hidden="true">
  {#if failedSource !== source}
    <img src={source} alt="" width="16" height="16" loading="lazy" decoding="async" onerror={() => failedSource = source} />
  {:else}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
  {/if}
</span>
<style>
  .favicon{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:none;color:var(--color-surface-600-400)}
  img,svg{display:block;width:16px;height:16px;object-fit:contain}
</style>
