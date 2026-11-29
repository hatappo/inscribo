<script lang="ts">
  import {onMount} from 'svelte';
  import type {HTMLAttributes} from 'svelte/elements';
  import {flip} from 'svelte/animate';
  import {cubicOut} from 'svelte/easing';
  import {Tooltip} from '@skeletonlabs/skeleton-svelte';

  let {t, concealed = false}: {t: (key: string) => string; concealed?: boolean} = $props();

  const words = ['Inscribo', 'coIn ribs', 'Icon ribs', 'born Icis', 'Boric Sin', 'bIn coirs', 'crib ions', 'corn ibis', 'sonic rib', 'bicornis'] as const;
  const meanings = ['', 'A coin and ribs', 'An icon and ribs', 'Icis is born (an invented name)', 'Sin of boric acid', 'A bin and coconut fibres', 'A crib and ions', 'Corn and an ibis', 'A rib of sound', 'Two-horned (Latin)'];
  // Stable letter identities let Svelte move the same eight glyphs between words.
  const frames = words.map(word => {
    const remaining = [...words[0]].map((letter, id) => ({letter, id}));
    let wordStart = false;
    const glyphs = [...word].flatMap(letter => {
      if (letter === ' ') { wordStart = true; return []; }
      const index = remaining.findIndex(item => item.letter.toLowerCase() === letter.toLowerCase());
      const original = remaining[index];
      if (!original) throw new Error('Wordmark frames must be anagrams of Inscribo.');
      remaining.splice(index, 1);
      const glyph = {id: original.id, letter, wordStart};
      wordStart = false;
      return [glyph];
    });
    if (remaining.length) throw new Error('Wordmark frames must use every letter of Inscribo.');
    return glyphs;
  });
  let brand: HTMLSpanElement;
  let frame = $state(0);
  let motionAllowed = $state(false);
  let captionVisible = $state(false);
  let nextFrame = 1;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function reset() {
    clearTimeout(timer);
    timer = undefined;
    frame = 0;
    captionVisible = false;
  }
  function canAnimate() {
    return motionAllowed && !concealed && !document.hidden && brand.matches(':hover');
  }
  function begin(event: PointerEvent) {
    if (!motionAllowed || concealed || event.pointerType === 'touch') return;
    reset();
    timer = setTimeout(() => {
      if (!canAnimate()) { reset(); return; }
      frame = nextFrame;
      nextFrame = nextFrame === frames.length - 1 ? 1 : nextFrame + 1;
      // Show the gloss only after the letters have settled. There is no idle loop.
      timer = setTimeout(() => {
        timer = undefined;
        if (canAnimate()) captionVisible = true;
      }, 700);
    }, 800);
  }
  $effect(() => { if (concealed) reset(); });
  onMount(() => {
    const preference = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');
    const updatePreference = () => {
      motionAllowed = preference.matches;
      if (!motionAllowed) reset();
    };
    const onVisibility = () => { if (document.hidden) reset(); };
    updatePreference();
    preference.addEventListener('change', updatePreference);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      reset();
      preference.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  });
</script>

<span class="brand-anchor" role="presentation" onpointerenter={begin} onpointerleave={reset} onpointercancel={reset}>
<Tooltip open={captionVisible && !concealed} onOpenChange={event => { if (!event.open) captionVisible = false; }}
  positioning={{placement: 'top-start', gutter: 8, overflowPadding: 12, strategy: 'fixed'}}>
  <Tooltip.Trigger>
    {#snippet element(attributes)}
<!-- Skeleton types custom triggers as buttons; this wordmark is not an action. -->
<span {...(attributes as unknown as HTMLAttributes<HTMLSpanElement>)} bind:this={brand} class="brand" role="img" aria-label="Inscribo" tabindex="-1">
  <!-- Reserve the widest phrase so neither the footer nor its hover target moves. -->
  {#each frames as glyphs}
    <span class="measure" aria-hidden="true">{#each glyphs as glyph}<span class:word-start={glyph.wordStart}>{glyph.letter}</span>{/each}</span>
  {/each}
  <span class="word" aria-hidden="true" data-word={words[frame]}>
    {#each frames[frame] as glyph (glyph.id)}
      <span class="letter" class:word-start={glyph.wordStart} animate:flip={{duration: motionAllowed ? 650 : 0, easing: cubicOut}}>{glyph.letter}</span>
    {/each}
  </span>
</span>
    {/snippet}
  </Tooltip.Trigger>
  {#if captionVisible && !concealed}
    <Tooltip.Positioner class="brand-hint-positioner">
      <Tooltip.Content class="anagram-tooltip">
        <span>{t(meanings[frame] ?? '')}</span>
      </Tooltip.Content>
    </Tooltip.Positioner>
  {/if}
</Tooltip>
</span>
<style>
  .brand-anchor{display:inline-grid}
  .brand{display:inline-grid;vertical-align:middle;white-space:nowrap;font:italic 600 20px/1.4 Georgia,serif;letter-spacing:-.6px;color:var(--inscribo-ink)}
  .word,.measure{grid-area:1/1;display:flex;align-items:baseline;justify-self:start}
  .measure{visibility:hidden;pointer-events:none}.letter{display:inline-block}
  .word-start{margin-inline-start:.23em}
  :global(.brand-hint-positioner){z-index:100;pointer-events:none}
  :global(.anagram-tooltip){max-width:min(240px,calc(100vw - 24px));padding:7px 10px;border:1px solid light-dark(#dfceaa,#63533b);border-radius:6px;background:light-dark(#fffaf0,#302b23);color:var(--inscribo-ink);box-shadow:0 3px 12px #00000012;font:11px/1.55 "Hiragino Kaku Gothic ProN","Yu Gothic",Meiryo,sans-serif;letter-spacing:0;white-space:normal;overflow-wrap:anywhere;pointer-events:none}
</style>
