<script lang="ts">
  import {tick} from 'svelte';
  import {TagsInput} from '@skeletonlabs/skeleton-svelte';
  import Hint from './Hint.svelte';
  import {tooltipAttributes} from './tooltip-attributes';
  import searchIcon from './assets/search.svg?raw';
  import {tagQuery, type TagSuggestion} from './comments/tags';
  let {query = $bindable(''), selected = $bindable<string[]>([]), tags, t, onquery}: {
    query: string; selected: string[]; tags: TagSuggestion[]; t: (key: string) => string; onquery: (value: string) => void;
  } = $props();
  let input: HTMLInputElement, root: HTMLDivElement;
  let caret = $state(0), focused = $state(false), composing = $state(false), dismissed = $state(false), active = $state(0);
  const id = $props.id(), listId = id + '-suggestions';
  const token = $derived(tagQuery(query, caret));
  const candidates = $derived(tags.filter(tag => !selected.includes(tag.key) && tag.key.includes(token?.term ?? '')));
  const open = $derived(focused && !composing && !dismissed && !!token);
  const translations = $derived({
    clearTriggerLabel: t('Clear search'),
    deleteTagTriggerLabel: (value: string) => t('Remove tag') + ' #' + label(value),
    tagSelected: (value: string) => t('Tag selected') + ': #' + label(value),
    tagAdded: (value: string) => t('Tag selected') + ': #' + label(value),
    tagsPasted: (values: string[]) => t('Tag selected') + ': ' + values.map(value => '#' + label(value)).join(', '),
    tagEdited: (value: string) => '#' + label(value),
    tagUpdated: (value: string) => '#' + label(value),
    tagDeleted: (value: string) => t('Tag removed') + ': #' + label(value),
    noTagsSelected: t('No tags selected'),
    inputLabel: () => t('Search notes'),
  });
  function label(key: string) { return tags.find(tag => tag.key === key)?.label ?? key; }
  function update(value: string) {
    query = value; dismissed = false; active = 0;
    if (!composing) onquery(query);
  }
  function trackCaret() {
    caret = input?.selectionStart ?? query.length;
    active = 0; dismissed = false;
  }
  async function choose(tag: TagSuggestion) {
    if (!token || composing) return;
    if (!selected.includes(tag.key)) selected = [...selected, tag.key];
    const nextCaret = token.start;
    update(query.slice(0, token.start) + query.slice(token.end));
    dismissed = true;
    await tick(); input.focus(); input.setSelectionRange(nextCaret, nextCaret); caret = nextCaret;
  }
  function keydown(event: KeyboardEvent): boolean {
    if (composing || event.isComposing || event.keyCode === 229) return true;
    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      if (candidates.length) active = (active + (event.key === 'ArrowDown' ? 1 : -1) + candidates.length) % candidates.length;
      void tick().then(() => document.getElementById(listId + '-' + active)?.scrollIntoView({block: 'nearest'}));
      return true;
    }
    if (open && event.key === 'Enter') {
      event.preventDefault();
      const candidate = candidates[active];
      if (candidate) void choose(candidate);
      return true;
    }
    if (open && event.key === 'Escape') { event.preventDefault(); dismissed = true; return true; }
    // Ordinary text must never become a chip or disappear on Enter.
    if (event.key === 'Enter') { event.preventDefault(); return true; }
    return false;
  }
  function clear() {
    selected = []; query = ''; composing = false; onquery(''); dismissed = true; active = 0;
    input.focus();
  }
</script>
<div class="note-search" bind:this={root}
  onfocusout={event => { if (!(event.relatedTarget instanceof Node) || !root.contains(event.relatedTarget)) { focused = false; dismissed = true; } }}>
  <TagsInput value={selected} inputValue={query} onValueChange={({value}) => selected = value}
    onInputValueChange={({inputValue}) => update(inputValue)} {translations}
    ids={{input: 'note-search'}} editable={false} addOnPaste={false} delimiter={/(?!)/} validate={() => false}>
    <TagsInput.Control class="note-search-control">
      {#each selected as value, index (value)}
        <TagsInput.Item {value} {index}>
          <TagsInput.ItemPreview class="tag-chip">
            <TagsInput.ItemText>#{label(value)}</TagsInput.ItemText>
            <TagsInput.ItemDeleteTrigger aria-label={t('Remove tag') + ' #' + label(value)} />
          </TagsInput.ItemPreview>
        </TagsInput.Item>
      {/each}
      <div class="search-input-wrap">
        {#if !query && !selected.length}<span class="search-placeholder" aria-hidden="true">{@html searchIcon}</span>{/if}
        <!-- Search text also updates directly while TagsInput is navigating a selected chip. -->
        <TagsInput.Input>
          {#snippet element(attributes)}
            <input {...attributes} bind:this={input} value={query} type="text" role="combobox" aria-label={t('Search notes')}
              aria-autocomplete="list" aria-expanded={open} aria-controls={open ? listId : undefined}
              aria-activedescendant={open && candidates[active] ? listId + '-' + active : undefined}
              autocomplete="off" spellcheck="false"
              oninput={event => { const value = event.currentTarget.value; attributes.oninput?.(event); update(value); trackCaret(); }}
              onfocus={event => { attributes.onfocus?.(event); focused = true; trackCaret(); }}
              onselect={() => { if (caret !== input.selectionStart) trackCaret(); }} onclick={trackCaret}
              onkeydown={event => { if (!keydown(event)) attributes.onkeydown?.(event); }}
              oncompositionstart={() => { composing = true; }}
              oncompositionend={() => { composing = false; update(input.value); trackCaret(); }} />
          {/snippet}
        </TagsInput.Input>
      </div>
      {#if query || selected.length}
        <Hint text={t('Clear search')}>
          {#snippet children(attributes)}
            <button {...tooltipAttributes(attributes)} class="clear-search" type="button" aria-label={t('Clear search')} onclick={clear}>×</button>
          {/snippet}
        </Hint>
      {/if}
    </TagsInput.Control>
  </TagsInput>
  {#if open}
    <div class="tag-suggestions">
      <div id={listId} role="listbox" aria-label={t('Tags')}>
        {#each candidates as tag, index (tag.key)}
          <div id={listId + '-' + index} role="option" aria-selected={active === index} tabindex="-1"
            onpointermove={() => active = index} onpointerdown={event => event.preventDefault()} onclick={() => { void choose(tag); }}
            onkeydown={event => { if (event.key === 'Enter') void choose(tag); }}>
            <span>#{tag.label}</span><span class="tag-count" aria-hidden="true">{tag.count}</span>
          </div>
        {/each}
      </div>
      {#if !candidates.length}<p class="help" role="status">{t('No matching tags.')}</p>{/if}
    </div>
  {/if}
</div>
<style>
  .note-search{position:relative;margin:10px 0 4px}
  :global(.note-search-control){display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-height:34px;padding:3px 5px;border:1px solid var(--color-surface-300-700);border-radius:6px;background:var(--color-surface-50-950)}
  :global(.note-search-control):focus-within{outline:2px solid var(--note-text);outline-offset:2px}
  .search-input-wrap{position:relative;flex:1;min-width:70px}
  input{width:100%;max-width:100%;min-width:0;height:26px;padding:2px 4px;font-size:13px;background:transparent;border:0;outline:none}
  input:focus-visible{outline:none}
  .search-placeholder{position:absolute;left:4px;top:50%;transform:translateY(-50%);display:grid;place-items:center;color:var(--color-surface-500);opacity:.8;pointer-events:none}
  .search-placeholder :global(svg){width:16px;height:16px}
  :global(.tag-chip){display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:2px 5px;border-radius:5px;background:var(--color-primary-100-900);color:var(--color-primary-900-100);font-size:12px}
  :global(.tag-chip [data-part=item-text]){overflow-wrap:anywhere;min-width:0}
  :global(.tag-chip [data-part=item-delete-trigger]){display:grid;place-items:center;width:20px;height:20px;flex:none;border-radius:4px}
  :global(.tag-chip [data-part=item-delete-trigger]:hover){background:var(--color-primary-200-800)}
  :global(.note-search [data-part=item]){max-width:100%}
  :global(.tag-chip[data-highlighted]){outline:2px solid var(--note-text);outline-offset:1px}
  .clear-search{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:5px;color:var(--color-surface-600-400);font-size:18px;cursor:pointer}
  .clear-search:hover{color:var(--note-text);background:var(--color-surface-200-800)}
  .tag-suggestions{position:absolute;top:calc(100% + 5px);inset-inline:0;z-index:20;max-height:220px;overflow:auto;padding:4px;border:1px solid var(--color-surface-200-800);border-radius:7px;background:var(--color-surface-50-950);box-shadow:0 8px 24px #0002}
  [role=option]{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 9px;border-radius:5px;font-size:13px;cursor:pointer;overflow-wrap:anywhere}
  [role=option][aria-selected=true]{background:var(--color-surface-100-900)}
  .tag-count{color:var(--color-surface-600-400);font-variant-numeric:tabular-nums;flex:none}
  .tag-suggestions p{margin:6px 9px}
</style>
