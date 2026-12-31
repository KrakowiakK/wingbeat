/*
 * Shapes that turn into one another (shape:#id in data-keys), the page's side: reads the outlines and prepares the paint. It lies separately, because
 * only pages that use it download it. The painter's side, which cuts the current shape out of the paint, is in morph.js.
 * Nothing is imported here, motion.js hands over what is needed: a page that loads it from an address of its own (motion.js?v=2) would get a second
 * engine.
 */
export const createForge = ({ find, hint, listed, curvesOf, carry, join, spread, invert, bbox, attrMatrix, make }) => {
    const KINDS = 'path, rect, circle, ellipse, line, polyline or polygon';
    /** The data of a path that looks like the element, starts at the same place and goes the same way round. */
    function outline(el) {
        const { localName: name } = el;
        if (name === 'path') return el.getAttribute('d');
        if (name === 'polyline') return `M${el.getAttribute('points')}`;
        if (name === 'polygon') return `M${el.getAttribute('points')}z`;
        const css = getComputedStyle(el);
        // The sizes may come from a rule, and percentages only the element itself knows.
        const [x, y, w, h, cx, cy, r, a, b, x1, y1, x2, y2] = ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2'].map(key => (/px$/.test(css[key]) ? parseFloat(css[key]) : el[key]?.baseVal.value || 0));
        if (name === 'line') return `M${x1} ${y1}L${x2} ${y2}`;
        let [rx, ry] = [a || b || r, b || a || r]; // one alone serves both ways
        if (name === 'circle' || name === 'ellipse') [rx, ry] = [rx || 1e-6, ry || 1e-6]; // one that grows from nothing has its arcs from the start
        const arc = (large, ...to) => (rx && ry ? `A${rx} ${ry} 0 ${large} 1 ${to}` : '');
        if (name === 'circle' || name === 'ellipse') return `M${cx + rx} ${cy}${arc(1, cx - rx, cy)}${arc(1, cx + rx, cy)}z`;
        if (name !== 'rect') return '';
        [rx, ry] = [Math.min(rx, w / 2), Math.min(ry, h / 2)];
        return `M${x + rx} ${y}H${x + w - rx}${arc(0, x + w, y + ry)}V${y + h - ry}${arc(0, x + w - rx, y + h)}H${x + rx}${arc(0, x, y + h - ry)}V${y + ry}${arc(0, x + rx, y)}z`;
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
         * number of its shape as form. The same shape twice in a row counts once. A keyframe without shape: has the element's own.
         */
        forms(el, svg, keys) {
            const known = new Map(); // element -> its shape: one that comes back is not described twice
            const forms = [];
            let last;
            const wrong = (why) => { hint(el, `data-keys: ${why}, so the element keeps its own shape`); for (const key of keys) delete key.form; return null; };
            if (el.dataset.each !== undefined) return wrong('shape: does not work with data-each, put data-move on each of the elements');
            for (const key of keys) {
                const from = key.form ? find(svg, key.form) : el;
                if (from !== last) {
                    const parts = from && curvesOf(from, outline(from));
                    if (!parts?.length) return wrong(key.form ? `shape:${key.form} is not the #id of a ${KINDS} with valid data` : `shape: works on a ${KINDS} with valid data`);
                    if (!known.has(from)) known.set(from, { kin: parts.map(part => part.kin).join(), parts: parts.map(({ closed, curves }) => ({ closed, curves: from === el ? curves.flat() : carry(curves.flat(), listed(from)) })) });
                    forms.push(known.get(from));
                    last = from;
                }
                key.form = forms.length - 1;
            }
            return forms;
        },
        /**
         * One side of the element as a piece of the picture that holds the paint alone. m: from the element to the piece, node: the number of the
         * motion that has the shapes, chain: the groups around. Returns the plan for morph.js, the frame of all the shapes, how far a stroke reaches
         * out of it, and how to draw the paint.
         */
        dye(el, side, m, node, { forms, keys, draw }, chain, pen) {
            const css = pen.style(el);
            const extra = [[draw !== undefined, 'data-draw'], [css.strokeDasharray !== 'none', 'stroke-dasharray'], [css.vectorEffect === 'non-scaling-stroke', 'vector-effect'], [[css.markerStart, css.markerMid, css.markerEnd].some(v => v !== 'none'), 'markers'], [[el, ...chain].some(e => pen.style(e).filter !== 'none'), 'a filter, also of a group around it']].filter(([on]) => on).map(([, name]) => name);
            if (extra.length) hint(el, `a shape that changes (shape: in data-keys) is shown without ${extra.join(', ')}`);
            const line = side === 'fill' ? null : { half: parseFloat(css.strokeWidth) / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), join: css.strokeLinejoin, cap: css.strokeLinecap, miter: parseFloat(css.strokeMiterlimit) };
            const alone = !sides(css)[1];
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            const moved = new Map();
            for (const form of forms) if (!moved.has(form)) moved.set(form, { ...form, parts: form.parts.map(({ closed, curves }) => {
                const list = carry(curves, m);
                list.forEach((v, i) => { box[i % 2] = Math.min(box[i % 2], v); box[i % 2 + 2] = Math.max(box[i % 2 + 2], v); });
                if (!alone || line || closed) return { closed, curves: list };
                // A fill closes its outline by itself. With that line written down, the matching knows the whole of it.
                const [x, y, u, v] = [...list.slice(-2), ...list];
                return { closed: true, curves: [...list, x, y, x + (u - x) / 3, y + (v - y) / 3, u + (x - u) / 3, v + (y - v) / 3, u, v] };
            }) });
            // Every point goes to the next shape along a straight line, so nothing leaves their common frame, unless back overshoots by a tenth.
            const past = keys.some(key => (key.own?.form || key.ease) === 'back') ? .1 * Math.max(box[2] - box[0], box[3] - box[1]) : 0;
            return {
                // Which way a line runs says nothing about holes when there is no fill, so the matching may turn every one of them. See sort() in morph.js.
                morph: { node, line, rule: alone && line ? 'evenodd' : css.fillRule, forms: forms.map(form => moved.get(form)), steps: keys.map(key => key.form) },
                box,
                over: past + (line && line.half * Math.max(1.5, line.join === 'miter' && line.miter)), // 1.5 covers the corners of a square cap
                /**
                 * area: how much has to be painted; skip: what the window around the element has taken over. A stroke wider than the whole piece covers all
                 * of it, and covers it once, which counts for a translucent paint. Gradients and patterns still go by the frame of the element's own shape.
                 */
                draw: (area, refs, skip = []) => {
                    const { x, y, width, height } = bbox(el);
                    const [w, h] = [width || .01, height || .01]; // a flat line and a point have no corners, and beyond their ends there would be no paint
                    const [x0, y0, x1, y1] = join(spread(area, invert(m)), [x, y, x + width, y + height]);
                    const c = make('path', { d: `M${x} ${y}h${w}v${h}h${-w}z`, transform: `matrix(${(attrMatrix(el) || [1, 0, 0, 1, 0, 0]).join(' ')})` });
                    c.style.cssText = `fill:none;stroke:${css[side]};stroke-opacity:${css[`${side}Opacity`]};stroke-width:${3 * Math.hypot(x1 - x0, y1 - y0)}px;stroke-dasharray:none;marker:none`;
                    pen.cite(css[side], refs);
                    pen.dress(el, c, ['opacity', 'clip-path', 'mask', 'visibility'].filter(name => !skip.includes(name)), refs);
                    return c;
                },
            };
        },
    };
};
