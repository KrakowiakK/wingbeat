/*
 * The lens as an element of Wingbeat UI: a picture with a piece of glass that a mouse or a finger moves about.
 *
 *   <figure data-ui="lens"><img src="/photos/hills.webp" width="800" height="500" alt="Green hills at dusk"></figure>
 *   <figure data-ui="lens" data-follow><svg viewBox="0 0 800 500" role="img" aria-label="Green hills at dusk">…</svg></figure>
 *
 *   data-size=".4"      the diameter, as a part of the shorter side of the picture
 *   data-at=".5 .5"     where it lies: across and down, 0..1
 *   data-follow         it follows a mouse over the picture without pressing, and goes back when the mouse leaves. Only a look: a drag writes the ranges
 *   data-by, data-zoom, data-blur, data-shadow     the glass itself, as in the effect, lens.js
 *
 * The picture stays the author's: an <img> lies untouched under ours, which shows the same file, and in an <svg> the glass is one group at its end. The
 * first element of the <svg> has to be an opaque background. The glass is decoration, without a role and out of the way of the keys; two ranges in the
 * box, across and down, give it both. One that is switched off holds its direction; with both the glass only lies there.
 * Where the glass cannot be painted, without WebAssembly or without the engine, the picture is a plain one: nothing takes a finger from the page, and the
 * ranges take no focus, because nobody would see where it is (the class is-plain on our node).
 * The engine and the glass are downloaded when the box comes near the screen, so a page pays nothing for a picture that nobody has scrolled to.
 */
const OPTICS = ['by', 'zoom', 'rim', 'split', 'blur', 'shine', 'shadow', 'light', 'colors']; // what goes on to the glass as it is written
const REST = .8; // the number that lifts the glass: 0 = it is not there yet, REST = it lies on the picture, 1 = somebody holds it
/**
 * Seconds the glass takes to come under the pointer. The events of a mouse and the frames of a screen have beats of their own: put there at once, the
 * glass stood still in one frame and went twice as far in the next. So short a time is a hand for the engine: the glass goes on with its speed, to
 * where it will be when the picture is seen, or nearly there, see steer and spring in painter.js.
 */
const SOFT = .03;
const RAW = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'; // in Chrome the second one is a frame late
const between = (v, a, b) => (a > b ? (a + b) / 2 : Math.max(a, Math.min(b, v)));
const wait = ms => new Promise((done) => { setTimeout(done, ms); });
/** The setter of the browser: React replaces the one of the element, and would take our change for its own. */
const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

/** The interface of an element is described at the top of ui.js. */
export default (box, options, { signal, once, engine }) => {
    const photo = box.querySelector('img, svg');
    if (!photo) throw new Error('data-ui="lens" needs an <img> or an <svg> with the picture');
    const ranges = [...box.querySelectorAll('input[type="range"]')].slice(0, 2);
    box.insertAdjacentHTML('beforeend', '<div class="wing-own is-plain" aria-hidden="true"><i hidden></i></div>');
    const own = box.lastElementChild;
    const grip = own.firstElementChild; // what the pointer takes hold of: it lies where the glass does, and is there only when the glass is
    const on = (el, type, work) => el.addEventListener(type, work, { signal });
    // In units of the picture: the corners of what is seen of it, the radius, how far the middle may go; and where the middle was drawn, lies when
    // nobody holds it, and goes now.
    let svg, seen, r, field, drawn, home, now;
    let [spot, at] = []; // the place of the middle in parts of the picture, and the data-at it came from
    let [made, ratio] = []; // for what the scene was built, see fit()
    let reach; // how far the numbers can take the glass from where it was drawn
    let held = null; // the pointer that holds it
    let press; // the event it took hold with
    let was; // the values of the ranges when it took hold; nothing until it has moved
    let away; // where the middle lies from that pointer
    let calm = 0; // when it will have caught up with the pointer
    let carried = false; // it follows a mouse, see data-follow
    let wanted = false; // the box has been near the screen
    let core; // the engine, once it is here: the scene may be built
    let ready = false; // the photo has come
    let given; // whether the author has made a scene of the drawing
    let [layer, lens] = []; // our group in the drawing, and in it the <circle> of the glass
    let later, doubt; // timers

    const lift = (to, time) => core.lead(svg, { 'wing-up': to }, { time });
    const go = (to, time) => { now = to; const [x, y] = to.map((v, i) => .5 + (v - drawn[i]) / reach / 2); core.lead(svg, { 'wing-x': x, 'wing-y': y }, { time }); };
    /** A place in the window, in units of the picture. Not with getScreenCTM(), because in Safari that knows nothing of a scale round the drawing. */
    const unit = (x, y) => {
        const area = svg.getBoundingClientRect();
        const { width, height } = getComputedStyle(svg);
        const at = new DOMPoint((x - area.left) / area.width * parseFloat(width), (y - area.top) / area.height * parseFloat(height)).matrixTransform(layer.getCTM().inverse());
        return [at.x, at.y];
    };
    const inside = to => to.map((v, i) => between(v, field[0][i], field[1][i]));
    const part = (to, [a, z]) => to.map((v, i) => (v - a[i]) / (z[i] - a[i] || 1));
    const place = (parts, [a, z]) => parts.map((v, i) => a[i] + v * (z[i] - a[i]));
    /** Its place when nobody holds it. The grip moves only then: until it is let go the pointer is captured. */
    const rest = (to, time) => {
        home = to;
        spot = part(to, seen);
        Object.assign(grip.style, { left: `${100 * spot[0]}%`, top: `${100 * spot[1]}%`, width: `${200 * r / (seen[1][0] - seen[0][0])}%` });
        if (carried) return;
        go(to, time);
        calm = performance.now() + time * 1000;
    };

    // The ranges say the same as the place of the glass. The one across runs the other way on a page from right to left.
    const turned = i => !i && getComputedStyle(ranges[0]).direction === 'rtl';
    const length = el => (el.max || 100) - el.min;
    /** A direction in which a hand cannot move it. */
    const stuck = el => el && (el.matches(':disabled') || !(length(el) > 0));
    /** Where the ranges put it; without one, and in a range from 0 to 0, it has a place all the same. */
    const read = () => inside(place(part(home, field).map((v, i) => {
        const el = ranges[i];
        if (!el) return v;
        const to = length(el) > 0 ? (el.value - el.min) / length(el) : .5;
        return turned(i) ? 1 - to : to;
    }), field));
    const write = () => part(inside(now), field).forEach((v, i) => {
        const el = ranges[i];
        if (!el || stuck(el)) return;
        const old = el.value;
        set.call(el, Number(el.min) + (turned(i) ? 1 - v : v) * length(el));
        if (el.value !== old) el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    });

    /** The end of a drag, for the page. */
    const tell = () => { ranges.forEach((el, i) => { if (was && was[i] !== el.value && el.isConnected) el.dispatchEvent(new Event('change', { bubbles: true })); }); };

    /** Only what is really painted can be held: without WebAssembly the engine shows the picture without the glass. */
    const check = async () => {
        const mine = lens;
        for (let i = 0; i < 9; i += 1) {
            const answer = core.stats(svg).then(rows => rows.some(({ el }) => el === mine), () => false);
            // A plain canvas answers at once; the painter of the glass first counts for a second, and nobody has to wait for that.
            for (const there of [Promise.race([answer, wait(200).then(() => true)]), answer]) {
                const yes = await there;
                if (!mine.isConnected) return;
                grip.hidden = !yes;
                if (yes) own.classList.remove('is-plain');
            }
            if (!grip.hidden) return;
            await wait(200);
        }
    };

    function make() {
        if (photo.localName === 'img') {
            const [w, h] = [photo.clientWidth, photo.clientHeight];
            const css = getComputedStyle(photo);
            // The same cut of the photo as object-fit and object-position give.
            const [nw, nh] = [photo.naturalWidth || w, photo.naturalHeight || h];
            const k = { cover: Math.max(w / nw, h / nh), contain: Math.min(w / nw, h / nh), none: 1 }[css.objectFit];
            const [iw, ih] = k ? [nw * k, nh * k] : [w, h];
            const [x, y] = css.objectPosition.split(' ').map((v, i) => parseFloat(v) * (v.endsWith('%') ? (i ? h - ih : w - iw) / 100 : 1) || 0);
            own.querySelector('svg')?.remove();
            own.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><image x="${x}" y="${y}" width="${iw}" height="${ih}"${k ? '' : ' preserveAspectRatio="none"'}/></svg>`); // always "none" would make Firefox pull an SVG file out of shape
            svg = own.firstElementChild;
            svg.firstElementChild.setAttribute('href', photo.currentSrc);
            svg.style.borderRadius = css.borderRadius;
        } else svg = photo;
        for (const old of svg.querySelectorAll('.wing-own')) old.remove(); // also in a box copied with innerHTML
        svg.insertAdjacentHTML('beforeend', '<g class="wing-own" aria-hidden="true"></g>');
        layer = svg.lastElementChild;
        const area = svg.getBoundingClientRect();
        seen = [unit(area.left, area.top), unit(area.right, area.bottom)];
        r = (parseFloat(box.dataset.size) || .4) * Math.min(...seen[1].map((v, i) => v - seen[0][i])) / 2;
        field = seen.map((corner, i) => corner.map(v => v + (i ? -1.1 : 1.1) * r));
        if (at !== (at = box.dataset.at ?? '')) spot = [0, 1].map((i) => { const v = parseFloat(at.trim().split(/\s+/)[i]); return Number.isNaN(v) ? .5 : v; });
        reach = 2 * Math.max(...seen[1].map((v, i) => v - seen[0][i]));
        home = inside(place(spot, seen));
        const [x, y] = drawn = read();
        const led = (name, keys) => `<g data-move="keys" data-lead="wing-${name}" data-origin="${x} ${y}" data-keys="${keys}">`;
        layer.innerHTML = `${led('x', `0 x:${-reach}; 100 x:${reach}`)}${led('y', `0 y:${-reach}; 100 y:${reach}`)}${led('up', `0 alpha:0 s:.6; ${100 * REST}; 100 s:1.05`)}<circle data-move="lens" cx="${x}" cy="${y}" r="${r}" fill="none"/></g></g></g>`;
        lens = layer.querySelector('circle');
        lens.style.display = 'none'; // here and not in the markup, where a strict style-src would refuse it
        for (const name of OPTICS) if (box.dataset[name]) lens.dataset[name] = box.dataset[name];
        // The first frame is the picture as it was, and then the glass grows out of it.
        carried = false;
        rest(drawn, 0);
        lift(0, 0);
        grip.hidden = true;
        clearTimeout(doubt);
        doubt = setTimeout(() => { own.classList.toggle('is-plain', grip.hidden); }, 5000);
        const rise = () => { lift(REST, .7); check(); };
        if (svg.matches('.is-motion')) setTimeout(rise, 400); else svg.addEventListener('motion:ready', rise, { once: true, signal }); // a scene built again does not announce itself
        given ??= 'motion' in svg.dataset;
        svg.dataset.motion ??= '';
        core.refresh(svg);
        core.scan();
    }

    /** Shows what is true now: the photo, its size, the attributes, the values of the ranges. While somebody holds the glass it waits. */
    const fit = () => {
        const area = photo.getBoundingClientRect();
        if (!core || !ready || signal.aborted || held !== null || !area.width) return;
        // Ours lies on the picture, also when that is narrower or lower than its place in the box.
        for (const [size, side] of [['width', 'left'], ['height', 'top']]) {
            own.style[size] = own.style[side] = '';
            const all = own.getBoundingClientRect()[size];
            if (Math.abs(all - area[size]) > 1) {
                own.style[size] = `${100 * area[size] / all}%`;
                own.style[side] = `${100 * (area[side] - own.getBoundingClientRect()[side]) / all}%`;
            }
        }
        const look = [photo.currentSrc, ...['at', 'size', ...OPTICS].map(name => box.dataset[name])].join('|');
        if (made === (made = look) && Math.abs(ratio * area.height / area.width - 1) < .01) { rest(read(), .3); return; }
        ratio = area.width / area.height;
        make();
    };
    const size = new ResizeObserver(() => { clearTimeout(later); later = setTimeout(fit, 150); });
    for (const el of [box, photo]) size.observe(el);
    on(photo, 'load', () => { ready = true; fit(); }); // another file: of srcset, of <picture>, or of a script
    on(photo, 'error', () => {
        ready = false;
        made = undefined;
        own.querySelector('svg')?.remove();
        grip.hidden = true;
        own.classList.add('is-plain');
    });

    /** Under the pointer, see SOFT, unless the glass is still on its way to it. Beyond the frame it goes a third of the way, and then less and less. */
    const pull = (e) => {
        const to = unit(e.clientX, e.clientY).map((v, i) => (held !== null && stuck(ranges[i]) ? home[i] : v + away[i]));
        go(inside(to).map((v, i) => { const more = to[i] - v; return v + more * r / (3 * r + 2 * Math.abs(more)); }), Math.max(SOFT, (calm - e.timeStamp) / 1000));
    };
    /** Whether a press takes hold of the glass. One that follows a mouse is under it everywhere, and is held only to set the ranges. */
    const holds = ({ target }) => (carried ? !grip.hidden && ranges[0] && (target === grip || photo.contains(target)) && !target.closest('a') : target === grip);
    on(box, 'mousedown', (e) => { if (holds(e)) e.preventDefault(); }); // otherwise it takes the focus away from the ranges
    on(box, 'pointerdown', (e) => {
        if (e.button || held !== null || !holds(e)) return;
        grip.setPointerCapture(held = e.pointerId);
        press = e;
        was = null;
        away = unit(e.clientX, e.clientY).map((v, i) => now[i] - v);
        ranges.find(el => el.matches(':enabled'))?.focus({ preventScroll: true, focusVisible: false });
        lift(1, .2);
    });
    on(grip, RAW, (e) => {
        if (e.pointerId !== held) return;
        pull(e);
        // A click on a glass that follows a mouse is no drag, and a hand is never quite still.
        if (carried && !was && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 4) return;
        was ??= ranges.map(el => el.value);
        write();
    });
    on(grip, 'lostpointercapture', (e) => { // comes after pointerup and after pointercancel
        if (e.pointerId !== held) return;
        held = null;
        if (was) { // a press alone has moved nothing, and a glass that follows a mouse goes on following it
            carried = false;
            home = inside(now);
            rest(read(), .3); // where the steps of the ranges allow it
        }
        if (!carried) lift(REST, .3);
        tell();
        fit(); // what has changed in the meantime
    });
    for (const el of ranges) on(el, 'input', () => { if (field && held === null) rest(read(), .3); });
    if ('follow' in box.dataset) for (const type of [RAW, 'pointerleave']) on(box, type, (e) => {
        if (!field || held !== null || e.pointerType === 'touch') return;
        const here = type === RAW && part(unit(e.clientX, e.clientY), seen).every(v => v >= 0 && v <= 1);
        if (here !== carried) {
            carried = here;
            away = [0, 0];
            if (here) { calm = e.timeStamp + 300; lift(1, .3); } else { rest(home, .7); lift(REST, .3); }
        }
        if (here) pull(e);
    });
    return {
        update: fit,
        release() {
            size.disconnect();
            clearTimeout(later);
            clearTimeout(doubt);
            if (svg === photo) {
                layer.remove();
                if (given) core.refresh(svg); else { delete svg.dataset.motion; core.scan(); }
            }
            // A patch has thrown our node out in the middle of a drag: the ranges are still there.
            if (held !== null) { held = null; tell(); }
        },
        async near(close) {
            if (close && lens && grip.hidden) check(); // it went away before the glass was there
            if (!close || wanted) return;
            wanted = true;
            // One after the other: the file of the glass holds the engine too, and Safari answers the second import() of a file before it has run.
            core = await once('glass', async () => { const it = await engine(); await import('./lens.js'); return it; });
            await photo.decode?.();
            ready = true;
            fit();
        },
        colours() { if (field) core.refresh(svg); },
    };
};
