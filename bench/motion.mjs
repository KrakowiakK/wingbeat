// The motion at any moment: one formula, used where a contestant computes its own poses (PixiJS) and by the reference image of the checks.
const REST = { x: 0, y: 0, turn: 0, s: 1, sx: 1, sy: 1, alpha: 1, draw: 100 };

/** Every step between two keyframes: x²(3−2x), exactly cubic-bezier(1/3, 0, 2/3, 1). */
export const ease = u => u * u * (3 - 2 * u);

/** The steps of one period: [from, to, values at the start, values at the end], time 0..1. Only the fields that this motion uses. */
export const steps = ({ keys }) => {
    const fields = [...new Set(keys.flatMap(([, k]) => Object.keys(k)))];
    const full = k => Object.fromEntries(fields.map(f => [f, k[f] ?? REST[f]]));
    return keys.slice(1).map(([to, b], i) => [keys[i][0] / 100, to / 100, full(keys[i][1]), full(b)]);
};

/** Between two numbers or two outlines of the same build. */
export const mix = (a, b, u) => (typeof a === 'number' ? a + (b - a) * u : a.map((s, i) => s.map((v, k) => (typeof v === 'number' ? v + (b[i][k] - v) * u : v))));

/** A motion as a function: t seconds after the start -> its values, always in the same object. The steps are computed once, so a frame only finds its step and mixes. */
export const poser = (motion) => {
    const all = steps(motion), fields = Object.keys(all[0][2]), out = {};
    return (t) => {
        const p = (((t + (motion.phase || 0)) / motion.every) % 1 + 1) % 1;
        const [a, b, x, y] = all.find(q => p < q[1]) || all.at(-1);
        const u = ease((p - a) / (b - a));
        for (const k of fields) out[k] = mix(x[k], y[k], u);
        return out;
    };
};
/** The values of a motion at one moment. */
export const pose = (motion, t) => poser(motion)(t);
