// Generated from motion.css by "npm run build", do not edit. A browser cannot import CSS from a module, so the styles come in here.
// A constructed stylesheet needs no style-src 'unsafe-inline'. Nothing waits here, so the styles are in place before the engine starts.
const CSS = "svg.is-motion,\nsvg.is-waiting {\nopacity: 0;\n}\n@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference) {\nsvg[data-motion]:not(.is-shown):has([data-move=\"cue\"][data-cue=\"view\"]) {\nanimation: motion-late 0s 2.5s backwards;\n}\n}\n@keyframes motion-late {\nfrom {\nopacity: 0;\n}\n}\n[data-move=\"frames\"] > :not(title) ~ * {\ndisplay: none;\n}\nsvg[data-motion] * {\ntransition: none !important;\n}\n.motion-layer {\nposition: absolute !important;\nmin-width: 0 !important;\nmax-width: none !important;\nmin-height: 0 !important;\nmax-height: none !important;\nmargin: 0 !important;\npadding: 0 !important;\nborder: 0 !important;\nbox-shadow: none !important;\ntransition: none !important;\npointer-events: none;\n}\nsvg.is-motion:is(:focus-visible, :has(:focus-visible)) + canvas,\nsvg.is-motion:is(:focus-visible, :has(:focus-visible)) + img + canvas {\noutline: auto;\n}\n@media print {\nsvg.is-motion,\nsvg.is-waiting {\nopacity: 1;\n}\n.motion-layer {\ndisplay: none !important;\n}\n}\n";
try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
} catch { // Safari older than 16.4
    document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
}
