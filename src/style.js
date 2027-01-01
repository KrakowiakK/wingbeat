// Generated from motion.css by "npm run build", do not edit. A browser cannot import CSS from a module, so the styles come in here.
// A constructed stylesheet needs no style-src 'unsafe-inline'. Nothing waits here, so the styles are in place before the engine starts.
const CSS = "svg.is-motion,svg.is-waiting{opacity:0}@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference){svg[data-motion]:not(.is-shown):has([data-move=\"cue\"][data-cue=\"view\"]){animation:motion-late 0s 2.5s backwards}}@keyframes motion-late{from{opacity:0}}[data-move=\"frames\"] > :not(title) ~ *{display:none}svg[data-motion] *{transition:none !important}.motion-layer{position:absolute !important;min-width:0 !important;max-width:none !important;min-height:0 !important;max-height:none !important;margin:0 !important;padding:0 !important;border:0 !important;box-shadow:none !important;transition:none !important;pointer-events:none}svg.is-motion:is(:focus-visible, :has(:focus-visible)) + canvas,svg.is-motion:is(:focus-visible, :has(:focus-visible)) + img + canvas{outline:auto}@media print{svg.is-motion,svg.is-waiting{opacity:1}.motion-layer{display:none !important}}";
try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
} catch { // Safari older than 16.4
    document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
}
