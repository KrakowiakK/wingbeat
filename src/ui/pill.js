/*
 * Pill: a row of links, tabs or radio buttons with a marker that stretches from the old choice to the new one. Made with HTML and CSS, without the
 * engine, because that was measured to be cheaper.
 *
 *   <nav data-ui="pill" aria-label="Main"><a href="/" aria-current="page"><svg …/><span>Home</span></a><a href="/search">…</a></nav>
 *   <div data-ui="pill" role="tablist"><button role="tab" aria-selected="true">Day</button>…</div>
 *   <fieldset data-ui="pill"><legend>View</legend><label><input type="radio" name="view" checked>Map</label>…</fieldset>
 *
 * The marker lies on the item with aria-current, with aria-selected="true", or with the radio that is checked; the page changes these, and the marker
 * goes there. The items may lie in a list, wrap to more rows, stand in a column, or scroll sideways.
 *
 * The marker is what lies between its edges, and the edge ahead is faster than the one behind. Over it lies a second row of the same icons and texts in
 * the other colour, cut to the marker, so everything changes its colour exactly at the edge. A spring and not a transition of CSS leads the edges:
 * somebody who changes his mind on the way finds the marker turning with the speed it has, and a transition starts every time from standing.
 */
const ITEM = ':is(a, button, label):not([data-ui])';
const CHOSEN = '[aria-current]:not([aria-current="false"]), [aria-selected="true"], :checked';
const AHEAD = 32; // how hard an edge is drawn to its place: the one ahead arrives in about 0.2 s, the one behind in 0.35 s
const BEHIND = 20;
/** What the copy of an item has to take over, because rules like "nav > a" do not reach it. */
const LOOK = ['display', 'flex-direction', 'align-items', 'justify-content', 'gap', 'padding', 'margin', 'width', 'height', 'box-sizing', 'font', 'letter-spacing', 'text-transform', 'text-align', 'white-space'];

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, calm }) => {
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true" inert><i></i><div></div></div>');
    const own = box.lastElementChild;
    const [cap, copies] = own.children;
    const edges = [0, 0, 0, 0].map(at => ({ at, speed: 0, to: at, pull: AHEAD })); // left, top, right, bottom
    let items = [];
    let item = null; // under the marker
    let last = 0; // the time of the last frame, 0 = at rest

    const paint = () => {
        const [x, y, right, bottom] = edges.map(edge => edge.at);
        Object.assign(cap.style, { left: `${x}px`, top: `${y}px`, width: `${right - x}px`, height: `${bottom - y}px` });
        copies.style.clipPath = `inset(${y}px calc(100% - ${right}px) calc(100% - ${bottom}px) ${x}px round var(--ui-round))`;
    };
    /** One step of a spring without swinging, exact for any time between two frames. */
    const step = (now) => {
        if (!own.isConnected) return;
        const time = Math.max(0, Math.min(.05, (now - last) / 1000)); // in Firefox the clock of the frames sometimes goes back a little
        last = now;
        for (const edge of edges) {
            const way = edge.at - edge.to;
            const push = edge.speed + edge.pull * way;
            const left = Math.exp(-edge.pull * time);
            edge.at = edge.to + (way + push * time) * left;
            edge.speed = (edge.speed - edge.pull * push * time) * left;
            if (Math.abs(edge.at - edge.to) < .2 && Math.abs(edge.speed) < 20) Object.assign(edge, { at: edge.to, speed: 0 });
        }
        paint();
        if (edges.some(edge => edge.at !== edge.to)) requestAnimationFrame(step); else last = 0;
    };
    /** The places of all the items, and the marker goes to the chosen one: at once when it only follows a new layout, or when there was none. */
    const place = () => {
        const chosen = items.find(el => el.matches(CHOSEN) || el.querySelector(CHOSEN));
        const zero = own.getBoundingClientRect();
        const spots = items.map(el => { const r = el.getBoundingClientRect(); return [r.left - zero.left, r.top - zero.top, r.right - zero.left, r.bottom - zero.top]; });
        [...copies.children].forEach((copy, i) => { copy.style.left = `${spots[i][0]}px`; copy.style.top = `${spots[i][1]}px`; });
        const spot = spots[items.indexOf(chosen)];
        own.style.opacity = spot ? 1 : 0;
        if (!spot) { item = null; return; }
        const soft = item && item !== chosen && !calm();
        const [across, down] = [0, 1].map(i => Math.sign(Math.round(spot[i] - edges[i].at)));
        edges.forEach((edge, i) => {
            edge.to = spot[i];
            const way = i % 2 ? !across && down : across; // on the way to another row it keeps its height
            if (soft) edge.pull = way ? ((way > 0) === (i > 1) ? AHEAD : BEHIND) : (AHEAD + BEHIND) / 2;
            else if (item !== chosen || !last) Object.assign(edge, { at: edge.to, speed: 0 });
        });
        if (item !== chosen && box.scrollWidth > box.clientWidth) { // the neighbours show a little too
            const [r, view] = [chosen.getBoundingClientRect(), box.getBoundingClientRect()];
            box.scrollBy({ left: Math.min(0, r.left - view.left - 40) + Math.max(0, r.right - view.right + 40), behavior: soft ? 'smooth' : 'auto' });
        }
        item = chosen;
        if (soft && !last) { last = performance.now(); requestAnimationFrame(step); } else if (!last) paint();
    };
    const make = () => {
        items = [...box.querySelectorAll(ITEM)].filter(el => !own.contains(el));
        const all = items.map((el) => {
            const copy = el.cloneNode(true);
            const [from, to] = [el, copy].map(node => [node, ...node.querySelectorAll('*')].filter(part => !part.ownerSVGElement));
            from.forEach((part, i) => { const css = getComputedStyle(part); for (const name of LOOK) to[i].style.setProperty(name, css.getPropertyValue(name)); });
            // A copy is a picture: no control, no element of the set, no scene of the engine, and nothing that these have put into the item.
            for (const part of copy.querySelectorAll('input, .wing-own, .motion-layer')) part.remove();
            for (const part of [copy, ...copy.querySelectorAll('*')]) {
                part.classList.remove('is-ui', 'is-motion', 'is-waiting');
                for (const { name } of [...part.attributes]) if (/^(id|href|name|for|role|tabindex|data-ui|data-motion|aria-.*)$/.test(name) && !part.ownerSVGElement) part.removeAttribute(name);
            }
            return copy;
        });
        copies.replaceChildren(...all);
        for (const el of [box, ...items]) size.observe(el);
        place();
    };
    const size = new ResizeObserver(() => { place(); });
    const change = new MutationObserver((list) => {
        const seen = list.filter(({ target }) => !own.contains(target));
        if (seen.some(({ type, attributeName: name }) => type !== 'attributes' || name === 'class')) make(); else if (seen.length) place();
    });
    change.observe(box, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-current', 'aria-selected', 'class'] });
    box.addEventListener('change', place, { signal });
    make();
    return {
        update: place,
        release() { size.disconnect(); change.disconnect(); },
    };
};
