<script lang="ts">
  import { onMount } from 'svelte';
  import { AppBar, Toast, createToaster } from '@skeletonlabs/skeleton-svelte';
  import { browser } from 'wxt/browser';
  import { i18n, type LanguagePreference } from './i18n.js';
  import {createTutorialState} from './comments/onboarding-state';
  import {createBookmarkLibrary} from './bookmark-library';
  import IconAction from './IconAction.svelte';
  import refreshIcon from './assets/refresh-cw.svg?raw';
  import BookmarkLibrary from './BookmarkLibrary.svelte';
  import CommentsPanel from './CommentsPanel.svelte';
  import NoteSettings from './NoteSettings.svelte';
  import BrandMark from './BrandMark.svelte';
  import MarkerSettings from './MarkerSettings.svelte';
  import LanguagePicker from './LanguagePicker.svelte';
  import type { NoteData } from './comments/list';
  import CommentVisibility from './CommentVisibility.svelte';
  import Hint from './Hint.svelte';
  import { tooltipAttributes } from './tooltip-attributes';
  import type { CommentDraft } from './comments/background';
  import githubIcon from './assets/github.svg?raw';
  const homepage = browser.runtime.getManifest().homepage_url;
  const issuesUrl = homepage && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(homepage) ? homepage + '/issues' : null;
  import settingsIcon from './assets/settings.svg?raw';
  import eyeIcon from './assets/eye.svg?raw';
  import eyeClosedIcon from './assets/eye-closed.svg?raw';

  const toaster = createToaster({placement: 'bottom', duration: 4000, max: 2, offsets: {bottom: '60px', top: '12px', left: '12px', right: '12px'}});
  function notify(message: string) { if (!concealed) toaster.info({id: message, title: message}); }
  $effect(() => { if (concealed) toaster.remove(); });
  const tutorial = createTutorialState(browser.storage.local, browser.storage.onChanged);
  onMount(() => tutorial.start());
  function openSettings() {
    settingsOpen = true;
    void tutorial.record('openedSettings');
  }
  let noteData = $state<NoteData | null>(null);
  let draft = $state<CommentDraft | null>(null), settingsOpen = $state(false);
  let screen = $state<'notes' | 'bookmarks'>('notes');
  let bookmarkFolder = $state(''), bookmarkQuery = $state('');
  let preference = $state<LanguagePreference>('auto'), languageBusy = $state(false), languageError = $state('');
  const language = $derived(i18n.resolve(preference, navigator.languages));
  const t = (key: string) => i18n.t(key, language);
  $effect(() => { document.documentElement.lang = language; });
  // Never reveal notes before the session's blackout state is known.
  let privacyMode = $state(true), privacyReady = $state(false), privacyBusy = $state(false), privacyError = $state('');
  let lastPrivacyClick: number | undefined;
  const concealed = $derived(!privacyReady || privacyMode);
  const library = createBookmarkLibrary();
  let refreshing = $state(false), refreshAttempted = $state(false), noteRefreshFailed = $state(false);
  const bookmarkViewOpen = $derived(screen === 'bookmarks' && !settingsOpen && !concealed);
  const refreshError = $derived.by(() => {
    if (!refreshAttempted || refreshing) return '';
    if (noteRefreshFailed) return 'Could not refresh notes. Please try again.';
    if (bookmarkViewOpen) return '';
    if ($library.state === 'permission') return 'Allow access to browse your Chrome bookmarks.';
    if ($library.state === 'error') return 'Could not load bookmarks.';
    return '';
  });
  $effect(() => {
    if (!concealed) return () => library.reset();
  });
  async function refreshAll() {
    if (refreshing || concealed) return;
    refreshing = true;
    refreshAttempted = true;
    try {
      const [notes, bookmarks] = await Promise.allSettled([
        browser.runtime.sendMessage({type: 'inscribo:comments', operation: 'refresh'}),
        library.refresh()
      ]);
      if (concealed) return;
      noteRefreshFailed = notes.status === 'rejected' || !notes.value?.ok;
      if (!noteRefreshFailed && bookmarks.status === 'fulfilled' && bookmarks.value && $library.state === 'ready') {
        notify('Notes and bookmarks refreshed.');
      }
    } finally { refreshing = false; }
  }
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
  async function changeLanguage(value: string) {
    if (languageBusy) return;
    const next = i18n.preference(value);
    if (next === preference) return;
    languageBusy = true; languageError = '';
    try { await browser.storage.local.set({languagePreference: next}); preference = next; }
    catch { languageError = 'Could not save the language. Please try again.'; }
    finally { languageBusy = false; }
  }
  onMount(() => {
    let disposed = false, privacyChanged = false, draftChanged = false, languageChanged = false;
    const sync = (changes: Record<string, {newValue?: unknown}>, area: string) => {
      if (area === 'local' && changes.languagePreference) { languageChanged = true; preference = i18n.preference(changes.languagePreference.newValue); }
      if (area !== 'session') return;
      if (changes.privacyMode) { privacyChanged = true; privacyMode = changes.privacyMode.newValue === true; privacyReady = true; }
      if (changes.commentDraft) { draftChanged = true; draft = changes.commentDraft.newValue as CommentDraft | null ?? null; settingsOpen = false; if (draft) screen = 'notes'; }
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


<header class="panel-header" class:concealed>
  <nav class="panel-views" aria-label={t('Inscribo')} inert={concealed} aria-hidden={concealed}>
    <button aria-pressed={!settingsOpen && screen === 'notes'} onclick={() => { screen = 'notes'; settingsOpen = false; }}>{t('Page comments')}</button>
    <button aria-pressed={!settingsOpen && screen === 'bookmarks'} onclick={() => { screen = 'bookmarks'; settingsOpen = false; }}>{t('Bookmarks')}</button>
  </nav>
  <div class="header-actions">
    <IconAction id="refresh-bookmarks" label={t('Refresh')} hint={t('Refresh notes and bookmarks')} icon={refreshIcon} disabled={concealed} busy={refreshing} onclick={refreshAll} />
    <Hint text={privacyLabel} disabled={!privacyReady} triggerId="privacy-toggle">
      {#snippet children(attributes)}
        <button {...tooltipAttributes(attributes)} id="privacy-toggle" class="btn icon-button" disabled={!privacyReady || privacyBusy} aria-label={privacyLabel} onclick={togglePrivacy}>
          <span class="privacy-current" aria-hidden="true">{@html concealed ? eyeClosedIcon : eyeIcon}</span>
          <span class="privacy-action" aria-hidden="true">{@html concealed ? eyeIcon : eyeClosedIcon}</span>
        </button>
      {/snippet}
    </Hint>
    <Hint text={t('Inscribo settings')} disabled={concealed || settingsOpen} triggerId="settings-toggle">
      {#snippet children(attributes)}
        <button {...tooltipAttributes(attributes)} id="settings-toggle" class="btn icon-button" disabled={concealed} aria-pressed={settingsOpen} aria-label={t('Inscribo settings')} onclick={() => { if (settingsOpen) settingsOpen = false; else openSettings(); }}>{@html settingsIcon}</button>
      {/snippet}
    </Hint>
  </div>
</header>
<div class="panel-content" class:concealed>
  <div class="panel-body" inert={concealed} aria-hidden={concealed}>
    {#if refreshError}<p class="refresh-error error" role="alert">{t(refreshError)}</p>{/if}
    <div class="notes-screen" hidden={settingsOpen || screen !== 'notes'}><CommentsPanel {t} {notify} {draft} {tutorial} visible={screen === 'notes' && !settingsOpen && !concealed} onsettings={openSettings} ondata={data => noteData = data} /></div>
    {#if bookmarkViewOpen}
      <BookmarkLibrary {t} {library} bind:folderId={bookmarkFolder} bind:query={bookmarkQuery} />
    {/if}
    {#if settingsOpen}
      <main id="settings">
        <div class="settings-title-row"><h1>{t('Settings')}</h1><button class="btn icon-button" aria-label={t('Close settings')} onclick={() => settingsOpen = false}>×</button></div>
        <LanguagePicker value={preference} disabled={languageBusy} {t} onchange={changeLanguage} />
        <MarkerSettings {t} />
        <NoteSettings data={noteData} {t} {notify} />
        {#if languageError}<p class="error" role="alert">{t(languageError)}</p>{/if}
        {#if issuesUrl}
          <div class="issue-help"><a href={issuesUrl} target="_blank" rel="noopener noreferrer">{@html githubIcon}<span>{t('Report a bug or request a feature on GitHub')}</span></a></div>
        {/if}
      </main>
    {/if}
    <Toast.Group {toaster} class="panel-toasts">
      {#snippet children(toast)}
        <Toast {toast} class="panel-toast bg-surface-100-900">
          <Toast.Message><Toast.Title>{t(toast.title)}</Toast.Title></Toast.Message>
          <Toast.CloseTrigger aria-label={t('Close')} />
        </Toast>
      {/snippet}
    </Toast.Group>
    {#if $tutorial.error}<p class="help" role="status">{t($tutorial.error)}</p>{/if}
  </div>
</div>

<AppBar class={'extension-footer' + (concealed ? ' concealed' : '')}>
  {#snippet element(attributes)}<footer {...attributes}>{@render footerContents()}</footer>{/snippet}
</AppBar>
{#snippet footerContents()}
  <AppBar.Toolbar class="footer-toolbar">
    <AppBar.Headline class="footer-content"><BrandMark {t} {concealed} /></AppBar.Headline>
    <AppBar.Trail class="footer-actions">
      <CommentVisibility {t} {concealed} ontutorialwarning={() => tutorial.warn()} />
    </AppBar.Trail>
  </AppBar.Toolbar>
  {#if privacyError}<p class="privacy-error" role="alert">{t(privacyError)}</p>{/if}
{/snippet}

<style>
  .panel-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:2px 8px;padding:0 8px 0 16px;border-bottom:1px solid var(--color-surface-200-800);background:var(--color-surface-50-950)}
  .panel-views,.header-actions{display:flex;align-items:center}
  .panel-views{gap:14px}.header-actions{gap:2px;margin-inline-start:auto}
  .header-actions :global(.note-action){width:32px;height:32px;padding:6px;color:var(--color-surface-600-400);border-radius:6px}
  .header-actions :global(.note-action:hover:enabled){background:var(--color-surface-100-900);color:var(--note-text)}
  .panel-header.concealed{background:#000;border-color:#000}
  .panel-header.concealed nav,.panel-header.concealed :global(#refresh-bookmarks),.panel-header.concealed #settings-toggle{visibility:hidden}
  .panel-header.concealed #privacy-toggle{color:#a3a3a3}
  .refresh-error{margin:6px 16px}

  .panel-views button{padding:10px 1px 8px;border-bottom:2px solid transparent;font-weight:600;color:var(--color-surface-600-400);cursor:pointer}
  .panel-views button[aria-pressed=true]{border-color:var(--inscribo-ink);color:var(--note-text)}

  :global(.panel-toasts){width:min(340px,calc(100vw - 24px));z-index:90}
  :global(.panel-toast){padding:12px 14px;border:1px solid var(--color-surface-300-700);border-radius:8px;box-shadow:0 6px 24px #0002;color:var(--note-text);font-size:12px;gap:12px}
  :global(.panel-toast [data-part=title]){font-size:12px;font-weight:500;line-height:1.5}
  :global(.panel-toast [data-part=close-trigger]){flex:none;width:24px;height:24px;padding:4px}
  :global(.panel-toast [data-part=close-trigger] svg){width:16px;height:16px}

  @media(prefers-reduced-motion:reduce){:global(.panel-toast){transition:none}}
  .issue-help{margin-top:24px;padding-top:16px;border-top:1px solid var(--color-surface-200-800);font-size:12px;color:var(--color-surface-600-400)}
  .issue-help a{display:inline-flex;align-items:center;gap:8px;text-underline-offset:3px}.issue-help a:hover{text-decoration:underline}
  .issue-help :global(svg){width:16px;height:16px;flex:none}
</style>
