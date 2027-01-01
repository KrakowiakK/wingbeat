/*
 * What a scene costs, for stats(svg). It lies separately, because only those who measure download it. motion.js loads it for the page (table) and
 * painter.js where it paints (count), so nothing may be imported here.
 */
/**
 * From now on counts in how many tiles per frame, on average, each piece is painted. Returns a function that ends it. The counters wrap the blocks only
 * for that time, so an ordinary frame knows nothing about them.
 */
function meter(engine, pieces) {
    const { min, max, ceil } = Math;
    const undo = [];
    const wrap = (owner, name, more) => { const was = owner[name]; owner[name] = (...how) => more(() => was.apply(owner, how), how[1]); undo.push(() => { owner[name] = was; }); };
    const sum = (list) => list.reduce((x, v) => x + v, 0);
    const rows = [engine, ...pieces].map(p => (p.row = { tiles: 0, bytes: p.bytes || engine.size() }));
    let frames = 0;
    wrap(engine, 'paint', (work) => { work(); frames += 1; for (const s of engine.stages) rows[0].tiles += sum(s.done); });
    for (const s of engine.stages) {
        for (const item of s.items) wrap(item, 'draw', (work, q) => { work(); item.piece.row.tiles += max(0, ceil((min(q[2], item.box[2]) - max(q[0], item.box[0])) / 64)); });
        if (s.dots) wrap(s.dots, 'dot', (work) => { const was = s.done.slice(); s.done.fill(0); work(); s.dots.piece.row.tiles += sum(s.done); was.forEach((v, i) => { if (v) s.done[i] = v; }); }); // the points of a swarm place themselves, over the whole layer, also where the previous ones have just left
    }
    return () => { for (const put of undo) put(); return rows.map(({ tiles: n, bytes }) => ({ tiles: n / (frames || 1), bytes })); };
}
/**
 * The cost of the whole scene and of its pieces, counted for one second. A plain canvas pastes everything in every frame, so there the size is enough.
 * weigh, extra: what painter.js knows about memory there, of a picture and of a piece.
 */
export function count(s, weigh, extra) {
    if (!s?.data) return [];
    const { engine, pieces, w, h } = s.data;
    if (!engine) return [{ sw: w, sh: h, all: weigh(s.data) }, ...pieces].map(p => ({ tiles: Math.ceil(p.sw / 64) * Math.ceil(p.sh / 16), bytes: p.sw * p.sh * (p.fine ? 20 : 4) + (p.all || extra(p)) }));
    return (s.costs ||= new Promise((done) => { const end = meter(engine, pieces); setTimeout(() => { s.costs = null; done(end()); }, 1000); }));
}
/** The same by elements, starting from the most expensive. ask: a question to the painter; file: the address of this file for it. */
export async function table({ svg, parts = [], tell, id }, ask, file) {
    const all = [svg, ...parts];
    const rows = tell ? await ask(tell, { do: 'cost', id, file }) : [];
    const sum = new Map(); // the letters of one text are one element
    rows.forEach(({ tiles, bytes }, i) => { const [n, b] = sum.get(all[i]) || [0, 0]; sum.set(all[i], [n + tiles, b + bytes]); });
    return [...sum].map(([el, [tiles, bytes]]) => ({ el, move: el === svg ? 'whole scene' : el.closest('[data-move]')?.dataset.move || 'still', tiles: +tiles.toFixed(1), megabytes: +(bytes / 1048576).toPrecision(3) }))
        .sort((a, b) => b.tiles - a.tiles || b.megabytes - a.megabytes);
}
