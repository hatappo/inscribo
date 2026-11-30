<script lang="ts">
  import {Dialog} from '@skeletonlabs/skeleton-svelte';
  import {onMount} from 'svelte';
  import {browser} from 'wxt/browser';
  import IconAction from './IconAction.svelte';
  import Hint from './Hint.svelte';
  import {tooltipAttributes} from './tooltip-attributes';
  import imageIcon from './assets/image-plus.svg?raw';
  import emojiIcon from './assets/smile.svg?raw';
  import markerIcon from './assets/comment-marker.svg?raw';
  import {MARKER_IMAGE_KEY, normalizeMarkerImage, normalizeMarkerEmoji, readMarkerImage} from './comments/marker-image';
  let {t}: {t: (key: string) => string} = $props();
  let imageInput: HTMLInputElement;
  let emoji = $state(''), emojiOpen = $state(false);
  let image = $state<string | null>(null), ready = $state(false), busy = $state(false), error = $state('');
  onMount(() => {
    let disposed = false, revision = 0;
    const changed = (changes: Record<string, {newValue?: unknown}>, area: string) => {
      if (area === 'local' && changes[MARKER_IMAGE_KEY]) { revision++; image = readMarkerImage(changes[MARKER_IMAGE_KEY].newValue); }
    };
    browser.storage.onChanged.addListener(changed);
    void browser.storage.local.get(MARKER_IMAGE_KEY).then(data => { if (!disposed) { if (!revision) image = readMarkerImage(data[MARKER_IMAGE_KEY]); ready = true; } })
      .catch(() => { if (!disposed) error = 'Could not load the annotation icon. Reopen settings to try again.'; });
    return () => { disposed = true; browser.storage.onChanged.removeListener(changed); };
  });
  async function upload(event: Event) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0]; input.value = '';
    if (!file || busy || !ready) return;
    busy = true; error = '';
    try {
      const value = await normalizeMarkerImage(file);
      try { await browser.storage.local.set({[MARKER_IMAGE_KEY]: value}); image = value; emojiOpen = false; }
      catch { error = 'Could not save the annotation icon. Please try again.'; }
    } catch (failure) { error = failure instanceof Error ? failure.message : 'Choose a static PNG, JPEG or WebP image.'; }
    finally { busy = false; }
  }
  async function applyEmoji(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    busy = true; error = '';
    try {
      const value = await normalizeMarkerEmoji(emoji);
      try { await browser.storage.local.set({[MARKER_IMAGE_KEY]: value}); image = value; emojiOpen = false; }
      catch { error = 'Could not save the annotation icon. Please try again.'; }
    } catch (failure) { error = failure instanceof Error ? failure.message : 'Could not create the emoji icon.'; }
    finally { busy = false; }
  }
  async function reset() {
    busy = true; error = '';
    try { await browser.storage.local.remove(MARKER_IMAGE_KEY); image = null; }
    catch { error = 'Could not save the annotation icon. Please try again.'; }
    finally { busy = false; }
  }
</script>
<section class="marker-settings" aria-label={t('Annotation icon')}>
  <h2>{t('Annotation icon')}</h2>
  <p class="help">{t('Static PNG, JPEG or WebP, up to 5 MB and 4096 × 4096 pixels. Resized to 128 × 128 and saved on this device.')}</p>
  <Dialog open={emojiOpen} onOpenChange={({open}) => { if (!busy) { emojiOpen = open; error = ''; } }} initialFocusEl={() => document.getElementById('marker-emoji')} closeOnInteractOutside={!busy} closeOnEscape={!busy}>
    <div class="icon-actions">
      <div class="icon-choices">
        <IconAction id="choose-image" label={t('Choose image')} icon={imageIcon} disabled={!ready || busy} onclick={() => imageInput.click()} />
        <input bind:this={imageInput} id="marker-image-file" type="file" accept="image/png,image/jpeg,image/webp" aria-label={t('Choose image')} hidden disabled={!ready || busy} onchange={upload} />
        <Hint text={t('Choose emoji')} disabled={!ready || busy || emojiOpen} triggerId="choose-emoji">
          {#snippet children(attributes)}
            <Dialog.Trigger {...tooltipAttributes(attributes)} id="choose-emoji" class="btn note-action" aria-label={t('Choose emoji')} disabled={!ready || busy}>{@html emojiIcon}</Dialog.Trigger>
          {/snippet}
        </Hint>
      </div>
      <span class="marker-preview" aria-hidden="true">{#if image}<img src={image} alt="" />{:else}{@html markerIcon}{/if}</span>
    </div>
    {#if image}<div class="icon-reset"><button class="btn btn-sm preset-tonal" disabled={!ready || busy} onclick={reset}>{t('Restore default icon')}</button></div>{/if}
    {#if emojiOpen}
      <Dialog.Backdrop class="emoji-backdrop" />
      <Dialog.Positioner class="emoji-positioner">
        <Dialog.Content class="emoji-dialog">
          <Dialog.Title>{t('Choose emoji')}</Dialog.Title>
          <Dialog.Description>{t('Paste one emoji. It is saved as an image on this device.')}</Dialog.Description>
          <form class="emoji-form" onsubmit={applyEmoji}>
            <input id="marker-emoji" class="input" aria-label={t('Emoji')} bind:value={emoji} maxlength="64" autocomplete="off" spellcheck="false" disabled={!ready || busy} />
            <div class="emoji-controls">
              <button class="btn btn-sm preset-tonal" type="submit" disabled={!emoji.trim() || !ready || busy}>{t('Use emoji')}</button>
              <Dialog.CloseTrigger class="btn btn-sm preset-tonal" type="button" disabled={busy}>{t('Cancel')}</Dialog.CloseTrigger>
            </div>
            {#if error}<p class="error" role="alert">{t(error)}</p>{/if}
          </form>
        </Dialog.Content>
      </Dialog.Positioner>
    {/if}
  </Dialog>
  {#if error && !emojiOpen}<p class="error" role="alert">{t(error)}</p>{/if}
</section>
<style>
  .marker-settings{border-top:1px solid var(--color-surface-200-800);margin-top:24px;padding-top:4px}
  .icon-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}.icon-choices{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.icon-reset{margin-top:8px}
  .marker-preview{width:30px;height:30px;display:grid;place-items:center;flex-shrink:0}.marker-preview :global(svg),.marker-preview img{width:100%;height:100%}
  .emoji-form{margin-top:14px}.emoji-controls{display:flex;align-items:center;gap:10px}.emoji-form #marker-emoji{width:56px;height:38px;padding:4px 6px;text-align:center;font-size:22px;line-height:1.2}.emoji-controls{margin-top:14px}
  :global(.emoji-backdrop){position:fixed;inset:0;background:#0005;z-index:200}:global(.emoji-positioner){position:fixed;inset:0;display:grid;place-items:center;padding:16px;z-index:201}:global(.emoji-dialog){width:min(100%,320px);max-height:calc(100dvh - 32px);overflow:auto;padding:20px;border:1px solid var(--color-surface-300-700);border-radius:12px;background:var(--color-surface-50-950);box-shadow:0 16px 48px #0003}:global(.emoji-dialog [data-part=title]){margin:0 0 8px;font-size:16px;font-weight:600}:global(.emoji-dialog [data-part=description]){font-size:12px;color:var(--color-surface-600-400)}

</style>
