<script lang="ts">
  import Hint from './Hint.svelte';
  import {tooltipAttributes} from './tooltip-attributes';
  let {label, hint = label, icon, id, disabled = false, busy = false, class: className = '', danger = false, onclick}: {
    label: string; hint?: string; icon: string; id?: string; disabled?: boolean; busy?: boolean; class?: string; danger?: boolean; onclick: (event: MouseEvent) => void;
  } = $props();
</script>
<Hint text={hint} disabled={disabled || busy} triggerId={id}>
  {#snippet children(attributes)}
    <button {...tooltipAttributes(attributes)} {id} type="button" class={`btn note-action ${className}`} class:danger class:busy aria-label={label} aria-busy={busy} disabled={disabled || busy} {onclick}>{@html icon}</button>
  {/snippet}
</Hint>
<style>
  .busy :global(svg){animation:spin 1s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){.busy :global(svg){animation:none}}
</style>
