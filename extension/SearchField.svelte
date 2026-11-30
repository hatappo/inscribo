<script lang="ts">
  import type {Snippet} from 'svelte';
  import Hint from './Hint.svelte';
  import {tooltipAttributes} from './tooltip-attributes';
  import searchIcon from './assets/search.svg?raw';
  let {empty, clearLabel, onclear, children}: {
    empty: boolean; clearLabel: string; onclear: () => void; children: Snippet;
  } = $props();
</script>

<div class="search-input-wrap">
  {#if empty}<span class="search-placeholder" aria-hidden="true">{@html searchIcon}</span>{/if}
  {@render children()}
</div>
{#if !empty}
  <Hint text={clearLabel}>
    {#snippet children(attributes)}
      <button {...tooltipAttributes(attributes)} class="clear-search" type="button" aria-label={clearLabel} onclick={onclear}>×</button>
    {/snippet}
  </Hint>
{/if}

<style>
  .search-input-wrap{position:relative;flex:1;min-width:70px}
  .search-input-wrap :global(input){width:100%;max-width:100%;min-width:0;height:26px;padding:2px 4px;font-size:13px;background:transparent;border:0;outline:none}
  .search-input-wrap :global(input:focus-visible){outline:none}
  .search-placeholder{position:absolute;inset-inline-start:4px;top:50%;transform:translateY(-50%);display:grid;place-items:center;color:var(--color-surface-500);opacity:.8;pointer-events:none}
  .search-placeholder :global(svg){width:16px;height:16px}
  .clear-search{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:5px;color:var(--color-surface-600-400);font-size:18px;cursor:pointer}
  .clear-search:hover{color:var(--note-text);background:var(--color-surface-200-800)}
  .search-input-wrap :global(input[type=search]::-webkit-search-cancel-button){display:none}
</style>
