<span class="brand" role="img" aria-label="Inscribo">
  <span class="word" aria-hidden="true"><span class="initial">I</span><span class="suffix">nscribo</span></span>
  <span class="animal" aria-hidden="true">
    <span class="ear">i</span>
    <span class="face"><span>(</span><span class="eye">·</span><span class="muzzle">o</span><span class="eye">·</span><span>)</span></span>
  </span>
</span>
<style>
  .brand{position:relative;display:inline-block;vertical-align:middle;white-space:nowrap;font:italic 600 20px/1.4 Georgia,serif;letter-spacing:-.6px;color:var(--inscribo-ink)}
  .word{display:inline-flex}.initial,.suffix{display:inline-block;transform-origin:left center}
  .suffix{transition:transform .36s cubic-bezier(.22,1,.36,1) .16s,opacity .24s ease .16s}
  /* The original capital I stays visible and becomes the first ear. */
  .initial{position:relative;z-index:1;transition:transform .38s cubic-bezier(.22,1,.36,1) .14s}
  .animal{position:absolute;inset:0;pointer-events:none;font:inherit;letter-spacing:0;opacity:0;transform:translateX(-4px) scaleX(.05);transform-origin:26px center;clip-path:inset(0 100% 0 0);transition:transform .24s ease,clip-path .24s ease,opacity .16s ease}
  .ear{position:absolute;left:38px;top:-4px;transform:rotate(12deg);transform-origin:center bottom}
  .face{position:absolute;left:18px;top:12px;display:flex;align-items:center;gap:1px;font-size:16px;line-height:18px}
  .eye{font-size:18px}.muzzle{font-size:12px;align-self:flex-end;line-height:16px}
  @media(hover:hover) and (prefers-reduced-motion:no-preference){
    .brand:hover .suffix{transform:translateX(-.32em) scaleX(0);opacity:0;transition-delay:.7s}
    .brand:hover .initial{transform:translate(26px,-4px) rotate(-9deg) scale(.9,1);transition-delay:1.04s;transition-duration:.5s}
    .brand:hover .animal{opacity:1;transform:translateX(0) scaleX(1);clip-path:inset(0);transition:transform .48s cubic-bezier(.22,1,.36,1) 1.12s,clip-path .48s cubic-bezier(.22,1,.36,1) 1.12s,opacity .2s ease 1.12s}
  }
  @media(prefers-reduced-motion:reduce){.initial,.suffix,.animal{transition:none}}
</style>
