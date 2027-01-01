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
 *
 * Browsers put boxes on whole pixels of the screen, and a clip-path anywhere between them. So on the way the cut alone draws the edges of the marker,
 * and its box goes a pixel further; at rest the box draws them, as it does for any button, so they are sharp wherever the page moves the row.
 */
const ITEM = ':is(a, button, label):not([data-ui])';
const CHOSEN = '[aria-current]:not([aria-current="false"]), [aria-selected="true"], :checked';
const AHEAD = 44; // how hard an edge is drawn to its place: the one ahead arrives in about 0.2 s, the one behind in 0.33 s
const BEHIND = 26;
/** What the copy of an item has to take over, because rules like "nav > a" do not reach it. */
const LOOK = ['display', 'flex-direction', 'align-items', 'justify-content', 'gap', 'padding', 'margin', 'width', 'height', 'box-sizing', 'font', 'letter-spacing', 'text-transform', 'text-align', 'white-space'];

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, calm }) => {
    box.insertAdjacentHTML('beforeend', '<div class="wing-own" aria-hidden="true" inert><i></i><div><i></i></div></div>');
    const own = box.lastElementChild;
    const [shadow, row] = own.children;
    const cap = row.firstChild;
    const edges = [0, 0, 0, 0].map(at => ({ at, speed: 0, turn: 0, to: at, pull: AHEAD })); // left, top, right, bottom; turn: how fast the speed changes
    let shift = [0, 0]; // what puts our node on a whole pixel of the screen
    let items = [];
    let pairs = []; // every part of them with its copy
    let item = null; // under the marker
    let last = 0; // the time of the last frame, 0 = at rest
    let first = false; // the next frame is the first one of a motion

    const paint = () => {
        const going = last > 0;
        const at = more => edges.map((edge, i) => edge.at + (i > 1 ? more : -more));
        // translate and not left and top: for Chrome those are a layout that jumps under the reader, and it counts that against the page.
        const lay = ({ style }, [x, y, right, bottom]) => { Object.assign(style, { translate: `${x}px ${y}px`, width: `${right - x}px`, height: `${bottom - y}px` }); };
        lay(shadow, at(0));
        lay(cap, at(going ? 1 : 0));
        const [x, y, right, bottom] = at(going ? 0 : 1); // at rest the corners are those of the box, a pixel within the cut
        row.style.clipPath = `inset(${y}px calc(100% - ${right}px) calc(100% - ${bottom}px) ${x}px round ${going ? 'var(--ui-round)' : 0})`;
        own.classList.toggle('is-going', going);
    };
    /**
     * One step of a spring without swinging, exact for any time between two frames. Its speed changes softly too, so a marker that stands does not leap
     * off, and a frame that comes late is no leap either, least of all the first one after a click that gave the page a lot to do.
     */
    const step = (now) => {
        if (!own.isConnected) return;
        const time = Math.max(0, Math.min(first ? 1 / 60 : 1 / 30, (now - last) / 1000)); // in Firefox the clock of the frames sometimes goes back a little
        last = now;
        first = false;
        for (const edge of edges) {
            const { pull } = edge;
            const way = edge.at - edge.to;
            const push = edge.speed + pull * way;
            const bend = (edge.turn + pull * (edge.speed + push)) / 2;
            const left = Math.exp(-pull * time);
            const off = (way + (push + bend * time) * time) * left;
            edge.speed = (push + 2 * bend * time) * left - pull * off;
            edge.turn = 2 * bend * left - pull * (2 * edge.speed + pull * off);
            edge.at = edge.to + off;
            if (Math.abs(off) < .05 && Math.abs(edge.speed) < 5) Object.assign(edge, { at: edge.to, speed: 0, turn: 0 });
        }
        if (edges.some(edge => edge.at !== edge.to)) requestAnimationFrame(step); else last = 0;
        paint();
    };
    /** The places of all the items, and the marker goes to the chosen one: at once when it only follows a new layout, or when there was none. */
    const place = () => {
        const chosen = items.find(el => el.matches(CHOSEN) || el.querySelector(CHOSEN));
        const zero = own.getBoundingClientRect();
        // In a dialog that opens with a scale, or on a page with zoom, a px of the window is not one of ours.
        const larger = zero.width / parseFloat(getComputedStyle(own).width);
        const zoom = Math.abs(larger - 1) > .001 ? larger : 1;
        const sharp = v => (zoom === 1 ? Math.round(v * devicePixelRatio) / devicePixelRatio : v); // where the browser draws the edge of a box
        const bare = [zero.left - shift[0] * zoom, zero.top - shift[1] * zoom]; // where our node lies without the shift of the last time
        const [left, top] = bare.map(sharp);
        shift = [left - bare[0], top - bare[1]];
        const spots = items.map(el => el.getBoundingClientRect());
        own.style.margin = `${shift[1]}px 0 0 ${shift[0]}px`;
        items.forEach((el, i) => { const { style } = row.children[i + 1]; style.left = `${(spots[i].left - left) / zoom}px`; style.top = `${(spots[i].top - top) / zoom}px`; });
        const r = spots[items.indexOf(chosen)];
        const seen = r?.width ? '1' : '0';
        if (own.style.opacity && own.style.opacity !== seen && !calm()) own.animate({ opacity: [getComputedStyle(own).opacity, seen] }, 150);
        own.style.opacity = seen;
        if (seen === '0') { item = null; return; }
        const spot = [sharp(r.left) - left, sharp(r.top) - top, sharp(r.right) - left, sharp(r.bottom) - top].map(v => v / zoom);
        const soft = item && item !== chosen && !calm();
        const [across, down] = [0, 1].map(i => Math.sign(Math.round(spot[i] - edges[i].at)));
        edges.forEach((edge, i) => {
            edge.to = spot[i];
            const way = i % 2 ? !across && down : across; // on the way to another row it keeps its height
            if (soft) {
                const pull = edge.pull = way ? ((way > 0) === (i > 1) ? AHEAD : BEHIND) : (AHEAD + BEHIND) / 2;
                // Another choice on the way: it keeps its speed and begins to turn at once, otherwise the marker is squeezed between its edges.
                if (edge.speed) edge.turn = -.4 * pull * (pull * (edge.at - edge.to) + 2 * edge.speed);
            } else if (item !== chosen || !last) Object.assign(edge, { at: edge.to, speed: 0, turn: 0 });
        });
        if (item !== chosen && box.scrollWidth > box.clientWidth) { // the neighbours show a little too
            const view = box.getBoundingClientRect();
            box.scrollBy({ left: (Math.min(0, r.left - view.left - 40) + Math.max(0, r.right - view.right + 40)) / zoom, behavior: soft ? 'smooth' : 'auto' });
        }
        item = chosen;
        if (soft && !last) { last = performance.now(); first = true; requestAnimationFrame(step); } else if (!last) paint();
    };
    /** The copies look like their items. All is read before anything is written, otherwise every copy would lay the page out again. */
    const dress = () => {
        // Only an item may be faint, when it is switched off. In it that is an icon whose scene of the engine shows instead.
        const looks = pairs.map(([part]) => { const css = getComputedStyle(part); return [...LOOK, ...(items.includes(part) ? ['opacity'] : [])].map(name => [name, css.getPropertyValue(name)]); });
        pairs.forEach(([, { style }], i) => { for (const look of looks[i]) style.setProperty(...look); });
    };
    const make = () => {
        items = [...box.querySelectorAll(ITEM)].filter(el => !own.contains(el));
        pairs = [];
        const all = items.map((el) => {
            const copy = el.cloneNode(true);
            const [from, to] = [el, copy].map(node => [node, ...node.querySelectorAll('*')].filter(part => !part.ownerSVGElement));
            pairs.push(...from.map((part, i) => [part, to[i]]));
            // A copy is a picture: no control, no element of the set, no scene of the engine, and nothing that these have put into the item.
            for (const part of copy.querySelectorAll('input, .wing-own, .motion-layer')) part.remove();
            for (const part of [copy, ...copy.querySelectorAll('*')]) {
                part.classList.remove('is-ui', 'is-motion', 'is-waiting');
                for (const { name } of [...part.attributes]) if (/^(id|href|name|for|role|tabindex|data-ui|data-motion|data-test.*|aria-.*)$/.test(name) && !part.ownerSVGElement) part.removeAttribute(name);
            }
            return copy;
        });
        dress();
        row.replaceChildren(cap, ...all);
        for (const el of [box, ...items]) size.observe(el, { box: 'border-box' });
        place();
    };
    const size = new ResizeObserver(() => { dress(); place(); });
    const change = new MutationObserver((list) => {
        const seen = list.filter(({ target }) => !own.contains(target));
        if (seen.some(({ type, attributeName: name }) => type !== 'attributes' || /^(class|disabled)$/.test(name))) make(); else if (seen.length) place();
    });
    change.observe(box, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-current', 'aria-selected', 'class', 'disabled'] });
    box.addEventListener('change', place, { signal });
    make();
    return {
        update: place,
        release() { size.disconnect(); change.disconnect(); },
    };
};
