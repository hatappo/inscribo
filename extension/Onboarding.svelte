<script lang="ts">
  import {slide, fade} from 'svelte/transition';
  import {cubicInOut} from 'svelte/easing';
  import {COMMENT_DISPLAY_MODES, COMMENT_DISPLAY_LABELS} from './comments/display';
  import {Steps} from '@skeletonlabs/skeleton-svelte';
  import {TUTORIAL_STEPS, TUTORIAL_START_DELAY_MS, TUTORIAL_CHAIN_DELAY_MS, TUTORIAL_DISMISS_HOLD_MS, TUTORIAL_DISMISS_DURATION_MS, tutorialSequence, type TutorialStepId, type TutorialCompletion} from './comments/onboarding';
  import openNoteImage from './assets/tutorial/open-note.png';
  import writeNoteImage from './assets/tutorial/write-note.png';
  import customizeIconImage from './assets/tutorial/customize-icon.png';
  import footerControls from './assets/tutorial/footer-controls.png';
  import {onMount, untrack, type Snippet} from 'svelte';
  import type {TutorialState} from './comments/onboarding-state';
  let {step, completed, tutorial, active, t, setup, example, noteUrl, busy, onopen, onsettings}: {
    step: TutorialStepId | null; completed: TutorialCompletion; tutorial: TutorialState; active: boolean; t: (key: string) => string; setup: Snippet;
    example: boolean; noteUrl?: string; busy: boolean; onopen: (url: string) => void; onsettings: () => void;
  } = $props();
  const steps = TUTORIAL_STEPS;
  const displayStep = $derived(steps.find(item => !sequence.checked[item.id])?.id ?? null);
  const activeIndex = $derived(displayStep === null ? steps.length : steps.findIndex(item => item.id === displayStep));
  let documentVisible = $state(false);
  let visibleSteps = $state<TutorialStepId[]>([]), finished = $state<TutorialStepId[]>([]);
  const sequence = $derived(tutorialSequence(completed, $tutorial.celebrated, finished));
  const eligible = $derived(active && documentVisible && sequence.next && visibleSteps.includes(sequence.next) ? sequence.next : null);
  let running = $state<TutorialStepId | null>(null);
  let continuing = false;
  let shown = $state(untrack(() => step !== null || sequence.next !== null));
  const descriptionDuration = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 120 : 300;
  $effect(() => {
    if (step !== null || sequence.next !== null) { shown = true; return; }
    // Let the final description fold before measuring the whole guide's outro.
    const timer = setTimeout(() => { shown = false; }, descriptionDuration());
    return () => clearTimeout(timer);
  });
  $effect(() => {
    const id = eligible;
    running = null;
    if (!id) { continuing = false; return; }
    const delay = continuing ? TUTORIAL_CHAIN_DELAY_MS : TUTORIAL_START_DELAY_MS;
    const timer = setTimeout(() => { running = id; }, delay);
    return () => clearTimeout(timer);
  });
  onMount(() => {
    const changed = () => { documentVisible = document.visibilityState === 'visible'; };
    changed(); document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  });
  function observeIndicator(node: HTMLElement, id: TutorialStepId) {
    const observer = new IntersectionObserver(([entry]) => {
      visibleSteps = visibleSteps.filter(value => value !== id);
      if (entry?.isIntersecting && entry.intersectionRatio >= .99) visibleSteps = [...visibleSteps, id];
    }, {threshold: [0, .99, 1]});
    observer.observe(node);
    return {destroy() { observer.disconnect(); visibleSteps = visibleSteps.filter(value => value !== id); }};
  }
  function foldDescription(node: HTMLElement) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return fade(node, {duration: 120});
    return slide(node, {duration: 300, easing: cubicInOut});
  }
  function dismiss(node: HTMLElement) {
    const delay = TUTORIAL_DISMISS_HOLD_MS;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return fade(node, {delay, duration: 120});
    const collapse = slide(node, {delay, duration: TUTORIAL_DISMISS_DURATION_MS, easing: cubicInOut});
    return {...collapse, css: (t: number, u: number) => `${collapse.css?.(t, u) ?? ''};opacity:${t ** 1.5}`};
  }
  function finish(event: AnimationEvent, id: TutorialStepId) {
    if (event.target !== event.currentTarget || !['step-complete', 'step-settle'].some(name => event.animationName.endsWith(name)) || running !== id || eligible !== id) return;
    // Interrupted/hidden animations never consume the persisted acknowledgement.
    continuing = true;
    finished = [...finished, id];
    void tutorial.celebrate(id);
  }
</script>
{#if shown}
<section out:dismiss class="onboarding" class:first-step={displayStep === 'initialize'} aria-label={t('Getting started')}>
  <h2>{t('Getting started')}</h2>
  <Steps count={steps.length} step={activeIndex} orientation="vertical" linear class="tutorial-steps">
    <Steps.List role="list" aria-owns={undefined} aria-label={t('Getting started')}>
      {#each steps as item, index (item.id)}
        <Steps.Item {index} data-step-id={item.id} role="listitem" class="tutorial-step">
          <div class="step-rail">
            <Steps.Indicator>
              <span class="completion-mark" use:observeIndicator={item.id} data-celebrating={running === item.id ? '' : undefined} data-waiting={eligible === item.id && running !== item.id ? '' : undefined}
                class:celebrating={running === item.id} class:complete={sequence.checked[item.id]}
                data-current={item.id === displayStep ? '' : undefined} onanimationend={event => finish(event, item.id)} aria-hidden="true">
                <span class="badge-face"><span class="step-number">{index + 1}</span><svg class="step-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6" /></svg><span class="sheen"></span></span>
                <svg class="glints" viewBox="0 0 48 48" fill="currentColor"><path d="m39 3 1.6 5.4L46 10l-5.4 1.6L39 17l-1.6-5.4L32 10l5.4-1.6ZM7 31l1.2 4.8L13 37l-4.8 1.2L7 43l-1.2-4.8L1 37l4.8-1.2Z" /></svg>
              </span>
            </Steps.Indicator>
            {#if index < steps.length - 1}<Steps.Separator />{/if}
          </div>
          <div class="step-body">
            <h3 class:muted={item.id !== displayStep}>{t(item.title)}</h3>
            {#if item.id === displayStep}
            <div class="step-description" out:foldDescription>
              {#if item.id === 'initialize'}
                {#if completed.initialize}<p class="help">{t('Initialize Inscribo to allow bookmark access and prepare your note folder. This is only needed once.')}</p>
                {:else}{@render setup()}{/if}
              {:else if item.id === 'openedNote'}
                <p class="help">{t(noteUrl ? 'Open a saved note to see how it works.' : 'Select text on a page, add a note, then open it from the list.')}</p>
                {#if noteUrl}<button class="btn btn-sm preset-tonal" disabled={busy} onclick={() => noteUrl && onopen(noteUrl)}>{t(example ? 'Open example note' : 'Open a note')}</button>{/if}
                {#if noteUrl}{@render exampleImage(openNoteImage, 'Open a note from the list (screenshot)')}{/if}
              {:else if item.id === 'createdNote'}
                <p class="help">{t('Select text on a page, then right-click to add a comment.')} {t('Write your note directly on the page.')}</p>
                {@render exampleImage(writeNoteImage, 'Write and save a note (screenshot)')}
              {:else if item.id === 'changedVisibility'}
                <p class="help">{t('Change note visibility using the footer controls or by right-clicking the extension icon.')}</p>
                <figure class="footer-example">
                  <img src={footerControls} width="88" height="36" alt={t('Three display modes, with icons only selected')} />
                  <figcaption>{t('Footer controls (screenshot)')}</figcaption>
                </figure>
                <figure class="menu-example">
                  <svg viewBox="0 0 280 100" role="img" aria-label={t('Extension icon menu (illustration)')}>
                    <rect x="1" y="1" width="278" height="98" rx="8" class="menu-background" />
                    {#each COMMENT_DISPLAY_MODES as mode, row}
                      <circle cx="18" cy={20 + row * 30} r="5" class="radio-ring" />
                      {#if row === 1}<circle cx="18" cy={20 + row * 30} r="2.5" class="radio-dot" />{/if}
                      <text x="32" y={24 + row * 30}>{t(COMMENT_DISPLAY_LABELS[mode])}</text>
                    {/each}
                  </svg>
                  <figcaption>{t('Extension icon menu (illustration)')}</figcaption>
                </figure>
              {:else if item.id === 'openedSettings'}
                <p class="help">{t('Change your note icon in settings, or open the bookmark folder to rename or move it in Chrome.')}</p>
                <button class="btn btn-sm preset-tonal" disabled={busy} onclick={onsettings}>{t('Open settings')}</button>
                {@render exampleImage(customizeIconImage, 'Customize your icon (screenshot)')}
              {/if}
            </div>
            {/if}
          </div>
        </Steps.Item>
      {/each}
    </Steps.List>
  </Steps>
</section>
{/if}
{#snippet exampleImage(src: string, caption: string)}
  <figure class="control-example"><img {src} alt={t(caption)} /><figcaption>{t(caption)}</figcaption></figure>
{/snippet}
<style>
  .onboarding{margin-top:24px;padding-top:16px;border-top:1px solid var(--color-surface-200-800)}
  .onboarding.first-step{margin-top:0;padding-top:0;border-top:0}
  h2{font-size:13px;margin:0 0 16px;font-weight:600}h3{font-size:12px;font-weight:600;line-height:24px;margin:0}.muted{color:var(--color-surface-600-400)}
  :global(.tutorial-steps [data-part=list]){align-items:stretch;gap:0}
  :global(.tutorial-step){display:flex;flex-direction:row;align-items:stretch;gap:10px;min-width:0;flex:none}
  .step-rail{display:flex;flex-direction:column;align-items:center;flex:none;width:24px}
  :global(.tutorial-steps [data-part=indicator]){width:24px;height:24px;font-size:11px;flex:none;background:transparent;color:inherit}
  :global(.tutorial-steps [data-part=separator]){min-height:16px;width:1px;flex:1;margin:4px 0;background:var(--color-surface-200-800)}
  figure{margin:10px 0 12px}figcaption{font-size:10px;line-height:1.4;color:var(--color-surface-600-400);margin-top:5px}
  .control-example img{display:block;max-width:250px;width:100%;height:auto;border:1px solid var(--color-surface-200-800);border-radius:6px}
  .footer-example img{display:block;width:88px;height:auto;max-width:100%;border-radius:6px}
  .menu-example svg{display:block;max-width:280px;width:100%;height:auto;font:12px system-ui,sans-serif;fill:var(--note-text)}
  .menu-background{fill:var(--color-surface-50-950);stroke:var(--color-surface-300-700)}.radio-ring{fill:none;stroke:var(--color-surface-500)}.radio-dot{fill:var(--note-text)}
  .step-body{flex:1;min-width:0;padding-bottom:16px}.step-body p{margin:5px 0 10px}
  .step-body :global(.comment-storage){margin:4px 0 0;padding:0;border:0}
  .completion-mark{position:relative;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;color:var(--color-surface-600-400);isolation:isolate}
  .badge-face{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;border:1px solid var(--color-surface-300-700);border-radius:inherit;background:var(--color-surface-100-900)}
  .completion-mark[data-current] .badge-face{border-color:var(--inscribo-ink);color:var(--inscribo-ink)}
  .step-number,.step-check{grid-area:1/1}.step-number{font-weight:600}.step-check{width:15px;height:15px;opacity:0}
  .complete{color:var(--inscribo-ink)}.complete .badge-face{background:light-dark(#f5e7cb,#463822);border-color:light-dark(#dac294,#80653b)}.complete .step-number{opacity:0}.complete .step-check{opacity:1}
  .sheen{position:absolute;inset:-40%;background:linear-gradient(110deg,transparent 30%,#fff9ed55 42%,#fff9ed 50%,#f3dbad88 58%,transparent 70%);transform:translateX(-130%);opacity:0}
  .glints{position:absolute;width:48px;height:48px;max-width:none;inset:-12px;color:var(--inscribo-glow);opacity:0;pointer-events:none}
  .celebrating{animation:step-complete 1.4s ease-out both;color:var(--inscribo-ink)}
  .celebrating .badge-face{background:light-dark(#f5e7cb,#463822);border-color:var(--inscribo-glow)}
  .celebrating .sheen{animation:step-sheen 1.4s ease-in-out both}.celebrating .glints{animation:step-glints 1.4s ease-out both}
  .celebrating .step-number{animation:step-number-out 1.4s ease both}.celebrating .step-check{animation:step-check-in 1.4s cubic-bezier(.2,.8,.2,1) both}
  @keyframes step-complete{0%,100%{box-shadow:0 0 0 0 #e1c28c00;transform:scale(1)}35%{box-shadow:0 0 0 5px #e1c28c33,0 0 20px 4px #e1c28c88;transform:scale(1.1)}65%{box-shadow:0 0 0 9px #e1c28c00,0 0 12px 2px #e1c28c33;transform:scale(1)}}
  @keyframes step-sheen{0%,12%{transform:translateX(-130%);opacity:0}25%{opacity:1}58%{transform:translateX(130%);opacity:1}68%,100%{transform:translateX(130%);opacity:0}}
  @keyframes step-glints{0%,22%{opacity:0;transform:scale(.5) rotate(-12deg)}40%{opacity:1;transform:scale(1) rotate(0)}66%,100%{opacity:0;transform:scale(1.18) rotate(6deg)}}
  @keyframes step-number-out{0%,35%{opacity:1;transform:translateY(0)}52%,100%{opacity:0;transform:translateY(-5px)}}
  @keyframes step-check-in{0%,42%{opacity:0;transform:scale(.5)}66%{opacity:1;transform:scale(1.16)}80%,100%{opacity:1;transform:scale(1)}}
  @keyframes step-settle{from{opacity:1}to{opacity:1}}
  @media(prefers-reduced-motion:reduce){.celebrating{animation:step-settle .12s linear both}.celebrating .sheen,.celebrating .glints{display:none;animation:none}.celebrating .step-number{animation:none;opacity:0}.celebrating .step-check{animation:none;opacity:1}}
</style>
