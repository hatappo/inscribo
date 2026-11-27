<script lang="ts">
  import { onMount } from 'svelte';
  import { AppBar } from '@skeletonlabs/skeleton-svelte';
  import { browser } from 'wxt/browser';
  import { i18n } from './i18n.js';
  import CommentsPanel from './CommentsPanel.svelte';
  import CommentVisibility from './CommentVisibility.svelte';
  import Hint from './Hint.svelte';
  import { tooltipAttributes } from './tooltip-attributes';
  import type { CommentDraft } from './comments/background';
  import settingsIcon from './assets/settings.svg?raw';
  import lightbulbIcon from './assets/lightbulb.svg?raw';
  import lightbulbOffIcon from './assets/lightbulb-off.svg?raw';

  let draft = $state<CommentDraft | null>(null), settingsOpen = $state(false);
  let preference = $state<'auto' | 'en' | 'ja'>('auto'), languageBusy = $state(false), languageError = $state('');
  const language = $derived(i18n.resolve(preference, navigator.languages));
  const t = (key: string) => i18n.t(key, language);
  $effect(() => { document.documentElement.lang = language; });
  // Never reveal notes before the session's blackout state is known.
  let privacyMode = $state(true), privacyReady = $state(false), privacyBusy = $state(false), privacyError = $state('');
  let lastPrivacyClick: number | undefined;
  const concealed = $derived(!privacyReady || privacyMode);
  const privacyLabel = $derived(t(privacyMode ? 'Double-click to show content' : 'Click to hide content'));
  async function togglePrivacy(event: MouseEvent) {
    if (!privacyReady || privacyBusy) return;
    const now = performance.now();
    if (privacyMode && (lastPrivacyClick === undefined || now - lastPrivacyClick > 400)) {
      if (event.detail < 2) lastPrivacyClick = now;
      return;
    }
    lastPrivacyClick = undefined;
    const next = !privacyMode;
    privacyMode = true; privacyBusy = true; privacyError = '';
    try { await browser.storage.session.set({privacyMode: next}); privacyMode = next; }
    catch { privacyMode = true; privacyError = 'Could not save visibility. Content remains hidden. Double-click to try again.'; }
    finally { privacyBusy = false; }
  }
  async function changeLanguage(event: Event) {
    const input = event.currentTarget as HTMLSelectElement, next = i18n.preference(input.value);
    languageBusy = true; languageError = '';
    try { await browser.storage.local.set({languagePreference: next}); preference = next; }
    catch { languageError = 'Could not save the language. Please try again.'; }
    finally { languageBusy = false; input.value = preference; }
  }
  onMount(() => {
    let disposed = false, privacyChanged = false, draftChanged = false, languageChanged = false;
    const sync = (changes: Record<string, {newValue?: unknown}>, area: string) => {
      if (area === 'local' && changes.languagePreference) { languageChanged = true; preference = i18n.preference(changes.languagePreference.newValue); }
      if (area !== 'session') return;
      if (changes.privacyMode) { privacyChanged = true; privacyMode = changes.privacyMode.newValue === true; privacyReady = true; }
      if (changes.commentDraft) { draftChanged = true; draft = changes.commentDraft.newValue as CommentDraft | null ?? null; settingsOpen = false; }
    };
    browser.storage.onChanged.addListener(sync);
    void browser.storage.local.get('languagePreference').then(saved => {
      if (!disposed && !languageChanged) preference = i18n.preference(saved.languagePreference);
    }).catch(() => { if (!disposed) languageError = 'Could not read the saved settings. Reload the panel to try again.'; });
    void browser.storage.session.get(['privacyMode', 'commentDraft']).then(saved => {
      if (disposed) return;
      if (!privacyChanged) privacyMode = saved.privacyMode === true;
      if (!draftChanged) draft = saved.commentDraft as CommentDraft | null ?? null;
      privacyReady = true;
    }).catch(() => {
      if (!disposed) { privacyReady = true; privacyMode = true; privacyError = 'Could not restore visibility. Content remains hidden. Double-click to show it.'; }
    });
    return () => { disposed = true; browser.storage.onChanged.removeListener(sync); };
  });
</script>

<AppBar class={'extension-header' + (concealed ? ' concealed' : '')}>
  <AppBar.Toolbar class="header-toolbar">
    <AppBar.Headline class="header-content"><span class="brand">Inscribo</span></AppBar.Headline>
    <AppBar.Trail class="header-actions">
      <CommentVisibility {t} {concealed} />
      <Hint text={privacyLabel} disabled={!privacyReady} triggerId="privacy-toggle">
        {#snippet children(attributes)}
          <button {...tooltipAttributes(attributes)} id="privacy-toggle" class="btn icon-button" disabled={!privacyReady || privacyBusy} aria-label={privacyLabel} onclick={togglePrivacy}>
            <span class="privacy-current">{@html privacyMode ? lightbulbOffIcon : lightbulbIcon}</span>
            <span class="privacy-action" aria-hidden="true">{@html privacyMode ? lightbulbIcon : lightbulbOffIcon}</span>
          </button>
        {/snippet}
      </Hint>
      <Hint text={t('Inscribo settings')} disabled={concealed || settingsOpen} triggerId="settings-toggle">
        {#snippet children(attributes)}
          <button {...tooltipAttributes(attributes)} id="settings-toggle" class="btn icon-button" disabled={concealed} aria-pressed={settingsOpen} aria-label={t('Inscribo settings')} onclick={() => settingsOpen = !settingsOpen}>{@html settingsIcon}</button>
        {/snippet}
      </Hint>
    </AppBar.Trail>
  </AppBar.Toolbar>
  {#if privacyError}<p class="privacy-error" role="alert">{t(privacyError)}</p>{/if}
</AppBar>
<div class="panel-content" class:concealed>
  <div class="panel-body" inert={concealed} aria-hidden={concealed}>
    <div class="notes-screen" hidden={settingsOpen}><CommentsPanel {t} {draft} /></div>
    {#if settingsOpen}
      <main id="settings">
        <div class="settings-title-row"><h1>{t('Inscribo settings')}</h1><button class="btn icon-button" aria-label={t('Close settings')} onclick={() => settingsOpen = false}>×</button></div>
        <label for="extension-language">{t('Language')}</label>
        <select id="extension-language" class="select" value={preference} disabled={languageBusy} onchange={changeLanguage}>
          <option value="auto">{t('Automatic (browser)')}</option><option value="en">English</option><option value="ja">日本語</option>
        </select>
        {#if languageError}<p class="error" role="alert">{t(languageError)}</p>{/if}
      </main>
    {/if}
  </div>
</div>
