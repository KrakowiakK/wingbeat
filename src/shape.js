/*
 * Shapes that turn into one another (shape:#id in data-keys), the page's side: reads the outlines and prepares the paint. It lies separately, because
 * only pages that use it download it. The painter's side, which cuts the current shape out of the paint, is in morph.js.
 * Nothing is imported here, motion.js hands over what is needed: a page that loads it from an address of its own (motion.js?v=2) would get a second
 * engine.
 */
export const createForge = ({ find, hint, curvesOf, bbox, attrMatrix, make }) => {
    const KINDS = 'path, rect, circle, ellipse, line, polyline or polygon';
    /** Numbers x, y, x, y… moved by a matrix. */
    const carry = (list, m) => list.map((v, i) => (i % 2 ? m[1] * list[i - 1] + m[3] * v + m[5] : m[0] * v + m[2] * list[i + 1] + m[4]));
    /**
     * A length from the rules or the attributes, null for auto. all: what 100% is. The element itself would know it too, but Safari refuses to say it
     * inside a <symbol>. What calc() cannot join the rules give back as a sum: calc(20% - 5px).
     */
    const length = (el, css, key, all) => {
        const v = css[key] ?? el[key]?.baseVal.valueAsString; // the ends of a line are not in the rules
        if (v === 'auto') return null;
        const sum = !/[mn]/.test(v) && (all || !/%/.test(v)) && v.replace(/([-+]) /g, '$1').match(/[-+]?[\d.]+(e-?\d+)?(%|px)/g); // not min(), 3em, 5mm
        return sum ? sum.reduce((far, part) => far + parseFloat(part) * (/%/.test(part) ? all / 100 : 1), 0) : el[key]?.baseVal.value || 0;
    };
    /** The width, the height and the mean of the two that percentages are counted from. */
    const whole = (el) => { const { width: w, height: h } = el.ownerSVGElement?.viewBox.baseVal || {}; return [w, h, Math.hypot(w, h) / Math.SQRT2]; };
    /** The data of a path that looks like the element, starts at the same place and goes the same way round. */
    function outline(el) {
        const { localName: name } = el;
        if (name === 'path') return el.getAttribute('d');
        if (name === 'polyline') return `M${el.getAttribute('points')}`;
        if (name === 'polygon') return `M${el.getAttribute('points')}z`;
        const css = getComputedStyle(el);
        const [wide, high, mean] = whole(el);
        const [x, w, cx, a, x1, x2, y, h, cy, b, y1, y2, r] = ['x', 'width', 'cx', 'rx', 'x1', 'x2', 'y', 'height', 'cy', 'ry', 'y1', 'y2', 'r'].map((key, i) => length(el, css, key, i < 6 ? wide : i < 12 ? high : mean));
        if (name === 'line') return `M${x1} ${y1}L${x2} ${y2}`;
        let [rx, ry] = [a ?? b ?? r, b ?? a ?? r]; // one alone serves both ways
        if (!(rx && ry)) rx = ry = name === 'rect' ? 0 : 1e-6; // one that grows from nothing has its arcs from the start
        const arc = (large, ...to) => (rx && ry ? `A${rx} ${ry} 0 ${large} 1 ${to}` : '');
        if (name === 'circle' || name === 'ellipse') return `M${cx + rx} ${cy}${arc(1, cx - rx, cy)}${arc(1, cx + rx, cy)}z`;
        if (name !== 'rect') return '';
        [rx, ry] = [Math.min(rx, w / 2), Math.min(ry, h / 2)];
        return `M${x + rx} ${y}H${x + w - rx}${arc(0, x + w, y + ry)}V${y + h - ry}${arc(0, x + w - rx, y + h)}H${x + rx}${arc(0, x, y + h - ry)}V${y + ry}${arc(0, x + rx, y)}z`;
    }
    /** The outline in parts, one for every stroke of the pen: { kin, curves }. In kin a shorthand counts as what it stands for: H is a line. */
    function read(el) {
        const [kin, parts] = [[], []];
        const curves = curvesOf({ localName: 'path', getAttribute: () => outline(el) }, kin);
        let part, done = 0;
        if (curves) for (const [letter, ...count] of kin) {
            if (!count[0]) { part = null; continue; }
            if (!part) parts.push(part = { kin: '', curves: [] });
            const more = curves.slice(done, done = +count.join(''));
            part.kin += ({ M: 'L', H: 'L', V: 'L', S: 'C', T: 'Q' }[letter] || letter) + more.length;
            part.curves.push(...more.flat());
            if (letter === 'Z') part = null;
        }
        return parts;
    }
    /** What the element has, in the order of painting: fill, stroke. */
    const sides = (css) => {
        const list = ['fill', 'stroke'].filter(side => !/^(none|transparent|rgba\(.*, 0\))$/.test(css[side]) && parseFloat(css[`${side}Opacity`]) && (side === 'fill' || parseFloat(css.strokeWidth)));
        return /^[^f]*stroke/.test(css.paintOrder) ? list.reverse() : list;
    };
    return {
        sides,
        /**
         * The shapes that the keyframes of el lead through, in its own coordinates, each { kin, parts: [{ closed, curves }] }; every keyframe gets the
         * number of its shape as form. The same shape twice in a row counts once. A keyframe without shape: has the element's own. Nothing when no
         * keyframe has a shape.
         */
        forms(el, svg, keys) {
            if (!keys.some(key => key.form)) return null;
            const known = new Map(); // element -> its shape: one that comes back is not described twice
            const forms = [];
            let last;
            const wrong = (why) => { hint(el, `data-keys: ${why}, so the element keeps its own shape`); for (const key of keys) delete key.form; return null; };
            if (el.dataset.each !== undefined) return wrong('shape: does not work with data-each, put data-move on each of the elements');
            if (!(el instanceof SVGGeometryElement)) return wrong(`shape: works on a ${KINDS}`);
            const bare = sides(getComputedStyle(el)).join() === 'fill';
            for (const key of keys) {
                const from = key.form ? find(svg, key.form) : el;
                if (from !== last) {
                    const parts = from && read(from);
                    if (!parts?.length) return wrong(key.form ? `shape:${key.form} is not the #id of a ${KINDS} with valid data` : `shape: works on a ${KINDS} with valid data`);
                    const own = from !== el && attrMatrix(from);
                    if (!known.has(from)) known.set(from, { kin: parts.map(part => part.kin).join(), parts: parts.map(({ kin, curves }) => {
                        const closed = kin.includes('Z');
                        const list = own ? carry(curves, own) : curves;
                        // M20 50z is a point, and a point has the round ends of an open line. Safari's canvas draws them only when it has some length.
                        if (from.localName === 'path' && list.every((v, i) => v === list[i % 2])) return { closed: false, curves: [...list.slice(0, -2), list[0] + .01, list[1]] };
                        if (closed || !bare) return { closed, curves: list };
                        // A fill closes its outline by itself. With that line written down, the matching knows the whole of it.
                        const [x, y, u, v] = [...list.slice(-2), ...list];
                        return { closed: true, curves: [...list, x, y, x + (u - x) / 3, y + (v - y) / 3, u + (x - u) / 3, v + (y - v) / 3, u, v] };
                    }) });
                    forms.push(known.get(from));
                    last = from;
                }
                key.form = forms.length - 1;
            }
            return forms;
        },
        /**
         * One side of the element as a piece of the picture that holds the paint alone. m: from the element to the piece, node: the number of the
         * motion that has the shapes, chain: the groups around. Returns the plan for morph.js, the frame of all the shapes with their stroke, and how
         * to draw the paint.
         */
        dye(el, side, m, node, { forms, keys, draw }, chain, pen) {
            const css = pen.style(el);
            const extra = [[draw !== undefined, 'data-draw'], [css.strokeDasharray !== 'none', 'stroke-dasharray'], [css.vectorEffect === 'non-scaling-stroke', 'vector-effect'], [[css.markerStart, css.markerMid, css.markerEnd].some(v => v !== 'none'), 'markers'], [[el, ...chain].some(e => pen.style(e).filter !== 'none'), 'a filter, also of a group around it']].filter(([on]) => on).map(([, name]) => name);
            if (extra.length) hint(el, `a shape that changes (shape: in data-keys) is shown without ${extra.join(', ')}`);
            const line = side === 'fill' ? null : { half: length(el, css, 'strokeWidth', whole(el)[2]) / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), join: css.strokeLinejoin, cap: css.strokeLinecap, miter: parseFloat(css.strokeMiterlimit) };
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            for (const { parts } of forms) for (const { curves } of parts) carry(curves, m).forEach((v, i) => { box[i % 2] = Math.min(box[i % 2], v); box[i % 2 + 2] = Math.max(box[i % 2 + 2], v); });
            // Every point goes to the next shape along a straight line, so nothing leaves their common frame, unless back overshoots by a tenth.
            const past = keys.some(key => (key.own?.form || key.ease) === 'back') ? .1 * Math.max(box[2] - box[0], box[3] - box[1]) : 0;
            const reach = past + (line && line.half * Math.max(1.5, line.join === 'miter' && line.miter)); // 1.5 covers the corners of a square cap
            return {
                // Which way a line runs says nothing about holes when there is no fill, so the matching may turn every one of them. See sort() in morph.js.
                morph: { node, line, rule: sides(css).join() === 'stroke' ? 'evenodd' : css.fillRule, forms, m, steps: keys.map(key => key.form) },
                box: box.map((v, i) => (i < 2 ? v - reach : v + reach)),
                /**
                 * area: how much has to be painted; skip: what the window around the element has taken over. A stroke that reaches from one corner of the
                 * element beyond the furthest corner of the piece covers all of it, and covers it once, which counts for a translucent paint. Gradients
                 * and patterns still go by the frame of the element's own shape.
                 */
                draw: (_, refs, skip = [], area) => {
                    const { x, y, width, height } = bbox(el);
                    const [w, h] = [width || .01, height || .01]; // a flat line and a point have no corners, and beyond their ends there would be no paint
                    const back = new DOMMatrix(m).inverse();
                    const far = Math.max(...[0, 2].flatMap(i => [1, 3].map(j => back.transformPoint({ x: area[i], y: area[j] }))).map(p => Math.hypot(p.x - x, p.y - y)));
                    const c = make('path', { d: `M${x} ${y}h${w}v${h}h${-w}z`, transform: `matrix(${(attrMatrix(el) || [1, 0, 0, 1, 0, 0]).join(' ')})` });
                    c.style.cssText = `fill:none;stroke:${css[side]};stroke-opacity:${css[`${side}Opacity`]};stroke-width:${3 * far}px;stroke-dasharray:none;marker:none`;
                    pen.cite(css[side], refs);
                    pen.dress(el, c, ['opacity', 'clip-path', 'mask', 'visibility'].filter(name => !skip.includes(name)), refs);
                    return c;
                },
            };
        },
    };
};
