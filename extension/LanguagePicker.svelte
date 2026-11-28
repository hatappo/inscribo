<script lang="ts">
  import {Menu} from '@skeletonlabs/skeleton-svelte';
  import {languageOptions, type LanguagePreference} from './i18n.js';
  let {value, disabled = false, t, onchange}: {value: LanguagePreference; disabled?: boolean; t: (key: string) => string; onchange: (value: string) => void} = $props();
  let open = $state(false);
  const options = $derived([{value: 'auto', label: t('Automatic (browser)')}, ...languageOptions]);
  const label = $derived(options.find(option => option.value === value)?.label ?? t('Automatic (browser)'));
  $effect(() => { if (disabled) open = false; });
</script>
<label id="extension-language-label" for="extension-language">{t('Language')}</label>
<Menu open={open && !disabled} onOpenChange={event => open = event.open && !disabled}
  ids={{trigger:'extension-language'}} positioning={{placement:'bottom-start',gutter:6,sameWidth:true,strategy:'fixed'}}
  onSelect={({value}) => { if (!disabled) onchange(value); }}>
  <Menu.Trigger class="btn language-trigger" {disabled} data-value={value} aria-labelledby="extension-language-label extension-language-value">
    <span id="extension-language-value">{label}</span>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
  </Menu.Trigger>
  <Menu.Positioner class="language-positioner">
    <Menu.Content class="language-menu" aria-label={t('Language')}>
      {#each options as option (option.value)}
        <Menu.OptionItem type="radio" value={option.value} checked={value === option.value} disabled={disabled} data-language={option.value}>
          <Menu.ItemText>{option.label}</Menu.ItemText><Menu.ItemIndicator aria-hidden="true">✓</Menu.ItemIndicator>
        </Menu.OptionItem>
      {/each}
    </Menu.Content>
  </Menu.Positioner>
</Menu>
<style>
  :global(.language-trigger){display:inline-flex;align-items:center;justify-content:space-between;gap:12px;min-width:12rem;max-width:100%;border-radius:6px}
  :global(.language-trigger svg){flex:none}
  :global(.language-positioner){z-index:80}
  :global(.language-menu){font-size:12px;min-width:12rem;max-width:calc(100vw - 24px)}
</style>
