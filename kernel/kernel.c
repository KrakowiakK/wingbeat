/*
 * The pixel painter of the animation engine (src): the loops that have to be fast without a graphics card.
 * Compile with ./build.sh (it picks the functions for each file). No libraries, no allocation: JS lays out the memory.
 *
 * A pixel: RGBA, 8 bits each, premultiplied. The target image is opaque (alpha 255), so the browser shows it without converting and without blending.
 * Soft fields (aurora, fog, fluid) are computed in a small float grid and reach the image only when enlarged, with dithering against banding in the
 * gradients.
 */
#include <wasm_simd128.h>
#include <stdint.h>
#define UNUSED __attribute__((unused))
#define INLINE static inline __attribute__((always_inline))
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))
typedef uint32_t u32;
typedef int32_t i32;
typedef uint8_t u8;
typedef uint16_t u16;
typedef int16_t i16;

// Copying one number everywhere is free. V8 breaks any other arrangement of four numbers into four dependent inserts (8 cycles), so we avoid those.
#define ALL(v, i) wasm_i32x4_shuffle(v, v, i, i, i, i)
/**
 * A constant held in a register. V8 does not move vector constants out of a loop, and the C compiler puts them right inside, so without this every
 * constant would be built anew at every turn (a third of the instructions when blending with the background). Call it before the loop.
 */
static inline v128_t hold(v128_t v) { __asm__("" : "+r"(v)); return v; }
/**
 * A rounding multiplication: p·q / 32768. One instruction on ARM. Six on Intel, because the browser corrects the result for -32768·-32768; in the
 * relaxed variant (embed.py) also one. That is why no weight may equal -32768, and a number converted to an integer has to fit the range.
 */
#define Q15(p, q) wasm_i16x8_q15mulr_sat(p, q)
#define MUL wasm_f32x4_mul
#define PLUS wasm_f32x4_add
#define LESS wasm_f32x4_sub
/** p + (q - p)·w, w: 0..32767. */
#define LERP(p_, q_, w_) ({ const v128_t p__ = p_; wasm_i16x8_add(p__, Q15(wasm_i16x8_sub(q_, p__), w_)); })
/**
 * Pixels in two halves: red with blue, and green with alpha. Eight 16-bit numbers in each without unpacking and packing, and a single weight per
 * pixel instead of separate ones for the first and the last two pixels.
 */
#define RB(v) wasm_v128_and(v, heldL)
#define GA(v) wasm_u16x8_shr(v, 8)
#define JOIN(rb, ga) wasm_v128_or(rb, wasm_i16x8_shl(ga, 8))
/** Constants for RB, over and scale; every function that uses them starts with HELD. */
#define HELD const v128_t UNUSED heldL = hold(wasm_i16x8_splat(255)), UNUSED held7 = hold(wasm_i16x8_splat(32767)), UNUSED heldA = hold(wasm_i8x16_const(3, 3, 3, 3, 7, 7, 7, 7, 11, 11, 11, 11, 15, 15, 15, 15));
#define GIVEN const v128_t heldL, const v128_t held7, const v128_t heldA
#define PASS heldL, held7, heldA
#define over(s, d) over_(s, d, PASS)
// The rest of the opacity in 1/32768: alpha repeated in both bytes is alpha·257, so half of that is alpha·128.5. It differs from dividing by 255 by a
// rounding once in a thousand cases.
INLINE v128_t over_(v128_t s, v128_t d, GIVEN) {
    const v128_t rest = wasm_v128_andnot(held7, wasm_u16x8_shr(wasm_i8x16_swizzle(s, heldA), 1));
    return wasm_u8x16_add_sat(s, JOIN(Q15(RB(d), rest), Q15(GA(d), rest)));
}
#define scale(s, k) ({ const v128_t s_ = s; JOIN(Q15(RB(s_), k), Q15(GA(s_), k)); }) // k: opacity·128, always below full
static inline v128_t load_part(const u32 *p, i32 n) { // n < 4: we neither read nor write outside the row
    v128_t v = wasm_v128_load32_zero(p);
    if (n > 1) v = wasm_v128_load32_lane(p + 1, v, 1);
    if (n > 2) v = wasm_v128_load32_lane(p + 2, v, 2);
    return v;
}
static inline void store_part(u32 *p, v128_t v, i32 n) {
    wasm_v128_store32_lane(p, v, 0);
    if (n > 1) wasm_v128_store32_lane(p + 1, v, 1);
    if (n > 2) wasm_v128_store32_lane(p + 2, v, 2);
}
static inline void store_some(u32 *p, v128_t v, i32 from, i32 to) { // only pixels from..to-1 of the four
    if (from <= 0 && to >= 4) { wasm_v128_store(p, v); return; }
    if (from <= 0 && to > 0) wasm_v128_store32_lane(p, v, 0);
    if (from <= 1 && to > 1) wasm_v128_store32_lane(p + 1, v, 1);
    if (from <= 2 && to > 2) wasm_v128_store32_lane(p + 2, v, 2);
    if (from <= 3 && to > 3) wasm_v128_store32_lane(p + 3, v, 3);
}
/** The shares of two neighbours in 1/32768, computed once: [32768-128f ×4, 128f ×4] for f = 0..255. */
static v128_t share[256];
/** The weights for enlarging a grid 4, 8 and 16 times (two blocks per vector), and the Bayer pattern, two neighbouring cells at a time: [p ×4, q ×4]. */
static v128_t steps[14], dither[64];

// ---------- the image ----------
// fb: the image being painted, back: the layer under it (the background, or what the previous stage drew).
// Everything paints only inside the rectangle CL..CR, CT..CB, and the result does not depend on how the image was divided into rectangles.
// The shared beginning of memory, below the kernels' constants and stacks (build.sh). Only pixels.js sets the image and the clip.
// In rub, globe and relief we copy the parameters before the loop, or clang reads them again after every pixel written.
typedef struct { u32 *image, *background; i32 width, height, left, top, right, bottom; } Screen;
#define SCREEN ((Screen *)16)
// A private copy for the sprites. The compiler then knows that writing a pixel does not change the bounds of the window.
static u32 *fb, *back;
static i32 W, H, CL, CT, CR, CB;
void target(u32 *image, u32 *background, i32 w, i32 h) {
    fb = SCREEN->image = image; back = SCREEN->background = background; W = SCREEN->width = w; H = SCREEN->height = h;
    CL = CT = SCREEN->left = SCREEN->top = 0; CR = SCREEN->right = w; CB = SCREEN->bottom = h;
}
void clip(i32 x0, i32 y0, i32 x1, i32 y1) {
    CL = SCREEN->left = MAX(0, x0); CT = SCREEN->top = MAX(0, y0);
    CR = SCREEN->right = MIN(W, x1); CB = SCREEN->bottom = MIN(H, y1);
}
void restore(void) {
    if (CR > CL) for (i32 y = CT; y < CB; y++) __builtin_memcpy(fb + y * W + CL, back + y * W + CL, (CR - CL) * 4);
}
/** Straight alpha from getImageData -> premultiplied. */
void premultiply(u32 *p, i32 n) {
    for (; n--; p++) {
        u32 a = *p >> 24;
        if (!a) *p = 0;
        else if (a < 255) {
            u32 r = (*p & 255) * a + 127, g = (*p >> 8 & 255) * a + 127, b = (*p >> 16 & 255) * a + 127;
            *p = r / 255 | g / 255 << 8 | b / 255 << 16 | a << 24;
        }
    }
}
/**
 * The map of a sprite: which parts of a row draw anything at all, and which are full and need no blending with the background. Row v takes samples
 * from v and v-1 and from u and u-1, so we look at all four. first[v]..first[v+1]: the numbers of its runs. out = 0: only counts the runs.
 */
typedef struct { i16 from, to; u8 solid, flat; i16 part; } Run; // flat: the whole run has one colour, part: the island it lies on
/**
 * An island: a rectangle of the sprite that holds something, with a transparent 1 px margin. The empty rest of a sparse drawing (a starry sky) takes
 * no memory. at: the address of pixel (0, 0) of the whole sprite, as if its rows were as wide as the island, so pixel (u, v) is always at + v·wide +
 * u. Islands do not overlap and are ordered from the left.
 */
typedef struct { u32 at; i32 wide; i16 x0, y0, x1, y1; } Part;
#define SPOTAT(part, u, v) ((const u32 *)((part)->at + (u32)(((v) * (part)->wide + (u)) * 4)))
i32 map_runs(const Part *parts, i32 count, i32 h, i32 *first, Run *out) {
    i32 n = 0;
    for (i32 v = 0; v < h; v++) {
        if (out) first[v] = n;
        for (i32 k = 0; k < count; k++) {
            const Part *part = parts + k;
            if (v <= part->y0 || v >= part->y1) continue;
            const i32 w = part->x1;
            const u32 *p = SPOTAT(part, 0, v), *q = p - part->wide;
            for (i32 u = part->x0 + 1; u < w;) {
                #define ANY(u) (p[u] | p[(u) - 1] | q[u] | q[(u) - 1]) // the whole pixel, because light has colour without opacity
                #define FULL(u) ((p[u] & p[(u) - 1] & q[u] & q[(u) - 1]) >> 24 == 255)
                if (!ANY(u)) { u++; continue; }
                i32 a = u, full = FULL(u), gap = 0, solid = 0;
                if (full) { while (u < w && FULL(u)) u++; if (u - a >= 12) solid = 1; }
                if (!solid) {
                    // a run with transparency: jumps over short holes, ends before a long full part
                    for (full = 0; u < w; u++) {
                        if (!ANY(u)) { if (++gap > 8) { u++; break; } full = 0; continue; }
                        gap = 0;
                        if (FULL(u)) { if (++full >= 24) { u -= full - 1; full = 0; break; } } else full = 0;
                    }
                }
                if (solid) { // a full part: we set long patches of one colour apart, because filling them is enough
                    #define SAME(u) (p[u] == p[(u) - 1] && p[u] == q[u] && p[u] == q[(u) - 1])
                    for (i32 i = a, start = a; i < u;) {
                        i32 e = i; while (e < u && SAME(e)) e++;
                        if (e - i >= 16) {
                            if (i > start) { if (out) out[n] = (Run){ start, i, 1, 0, k }; n++; }
                            if (out) out[n] = (Run){ i, e, 1, 1, k };
                            n++; start = i = e;
                        } else i = e + 1;
                        if (i >= u && start < u) { if (out) out[n] = (Run){ start, u, 1, 0, k }; n++; }
                    }
                    continue;
                }
                if (out) out[n] = (Run){ a, u - gap, 0, 0, k };
                n++;
            }
        }
    }
    if (out) first[h] = n;
    return n;
}

// ---------- sprites ----------
// One row: the source r1 (current) and r0 (previous), a fractional shift fx, fy in 1/256 of a pixel. A purely vertical or purely horizontal movement
// takes one blend instead of three, and on a whole pixel none.
INLINE void blend_row(u32 *d, const u32 *r0, const u32 *r1, i32 n, i32 fx, i32 fy, i32 alpha, const i32 hx, const i32 hy, GIVEN) {
    const v128_t wx = wasm_i16x8_splat(fx << 7), wy = wasm_i16x8_splat(fy << 7), al = wasm_i16x8_splat((i16)(alpha << 7));
    for (; n > 0; n -= 4, d += 4, r0 += 4, r1 += 4) {
        v128_t s = wasm_v128_load(r1);
        if (hx | hy) {
            const v128_t b = hx ? wasm_v128_load(r1 - 1) : s, c = hy ? wasm_v128_load(r0) : s, e = hx && hy ? wasm_v128_load(r0 - 1) : s;
            if (!wasm_v128_any_true(wasm_v128_or(wasm_v128_or(s, b), wasm_v128_or(c, e)))) continue;
            v128_t rb = RB(s), ga = GA(s);
            if (hx) { rb = LERP(rb, RB(b), wx); ga = LERP(ga, GA(b), wx); }
            if (hy) {
                v128_t rb0 = RB(c), ga0 = GA(c);
                if (hx) { rb0 = LERP(rb0, RB(e), wx); ga0 = LERP(ga0, GA(e), wx); }
                rb = LERP(rb, rb0, wy); ga = LERP(ga, ga0, wy);
            }
            if (alpha < 256) { rb = Q15(rb, al); ga = Q15(ga, al); }
            s = JOIN(rb, ga);
        } else {
            if (!wasm_v128_any_true(s)) continue;
            if (alpha < 256) s = scale(s, al);
        }
        if (n >= 4) wasm_v128_store(d, over(s, wasm_v128_load(d)));
        else store_part(d, over(s, load_part(d, n)), n);
    }
}
INLINE void row(u32 *d, const u32 *r0, const u32 *r1, i32 n, i32 fx, i32 fy, i32 alpha, GIVEN) {
    if (fx && fy) blend_row(d, r0, r1, n, fx, fy, alpha, 1, 1, PASS);
    else if (fx) blend_row(d, r0, r1, n, fx, fy, alpha, 1, 0, PASS);
    else if (fy) blend_row(d, r0, r1, n, fx, fy, alpha, 0, 1, PASS);
    else blend_row(d, r0, r1, n, fx, fy, alpha, 0, 0, PASS);
}
INLINE void row_solid(u32 *d, const u32 *r0, const u32 *r1, i32 n, i32 fx, i32 fy, GIVEN) {
    if (!(fx | fy)) { __builtin_memcpy(d, r1, n * 4); return; }
    const v128_t wx = wasm_i16x8_splat(fx << 7), wy = wasm_i16x8_splat(fy << 7);
    for (; n > 0; n -= 4, d += 4, r0 += 4, r1 += 4) { // inside a patch everything is opaque, and blending 255 with 255 gives 255
        const v128_t s1 = wasm_v128_load(r1); v128_t rb = RB(s1), ga = GA(s1);
        if (fx) { const v128_t b = wasm_v128_load(r1 - 1); rb = LERP(rb, RB(b), wx); ga = LERP(ga, GA(b), wx); }
        if (fy) {
            const v128_t c = wasm_v128_load(r0); v128_t rb0 = RB(c), ga0 = GA(c);
            if (fx) { const v128_t e = wasm_v128_load(r0 - 1); rb0 = LERP(rb0, RB(e), wx); ga0 = LERP(ga0, GA(e), wx); }
            rb = LERP(rb, rb0, wy); ga = LERP(ga, ga0, wy);
        }
        const v128_t s = JOIN(rb, ga);
        if (n >= 4) wasm_v128_store(d, s); else store_part(d, s, n);
    }
}
/** A shift x, y in 1/256 of a pixel. shift: a separate horizontal shift for every row (waving), or 0. */
void sprite(const Part *parts, i32 sh, const i32 *first, const Run *runs, i32 x, i32 y, i32 alpha, const i32 *shift) {
    HELD
    i32 Y = y >> 8, fy = y & 255;
    for (i32 dy = MAX(CT, Y + 1); dy < MIN(CB, Y + sh); dy++) {
        i32 v = dy - Y, xx = shift ? x + shift[v] + ((shift[v - 1] - shift[v]) * fy >> 8) : x, X = xx >> 8, fx = xx & 255;
        for (const Run *q = runs + first[v], *end = runs + first[v + 1]; q < end; q++) {
            i32 xs = MAX(CL, X + q->from), xe = MIN(CR, X + q->to);
            if (xs >= xe) continue;
            u32 *d = fb + dy * W + xs;
            const Part *part = parts + q->part; const i32 sw = part->wide;
            const u32 *r1 = SPOTAT(part, xs - X, v);
            if (q->flat && alpha == 256) { const v128_t c = wasm_i32x4_splat(*r1); i32 n = xe - xs; for (; n >= 4; n -= 4, d += 4) wasm_v128_store(d, c); if (n) store_part(d, c, n); }
            else if (q->solid && alpha == 256) row_solid(d, r1 - sw, r1, xe - xs, fx, fy, PASS);
            else row(d, r1 - sw, r1, xe - xs, fx, fy, alpha, PASS);
        }
    }
}
/** Marks in mask the tiles in which a sprite standing at x, y (1/256 of a pixel) really draws something: the empty places between stars are left in peace. */
void touch(const i32 *first, const Run *runs, i32 sh, i32 x, i32 y, const i32 *shift, u8 *mask, i32 cols, i32 rows, i32 from, i32 to) {
    const i32 Y = y >> 8;
    for (i32 r = MAX(0, from); r < MIN(rows, to); r++) {
        u8 *m = mask + r * cols;
        for (i32 dy = MAX(r * 16, Y); dy < MIN((r + 1) * 16, Y + sh); dy++) {
            const i32 v = dy - Y, X = (shift ? x + shift[v] + ((shift[MAX(0, v - 1)] - shift[v]) * (y & 255) >> 8) : x) >> 8;
            for (const Run *q = runs + first[v], *end = runs + first[v + 1]; q < end; q++) {
                const i32 a = X + q->from, b = X + q->to - 1;
                if (b >= 0) for (i32 c = MAX(0, a) >> 6; c < cols && c <= b >> 6; c++) m[c] = 1;
            }
        }
    }
}
/** Which tiles a sprite covers entirely (map: 1) when it stands at x, y (1/256 of a pixel). Whatever lies under them need not be painted. */
void shadow(const i32 *first, const Run *runs, i32 sh, i32 x, i32 y, u8 *map, i32 cols, i32 rows) {
    const i32 X = x >> 8, Y = y >> 8;
    for (i32 r = 0; r < rows; r++, map += cols) {
        const i32 y0 = r * 16, y1 = MIN(H, y0 + 16);
        __builtin_memset(map, y0 > Y && y1 <= Y + sh, cols);
        if (!map[0]) continue;
        for (i32 dy = y0; dy < y1; dy++) {
            i32 c = 0; // the first tile about which this row has not decided yet
            for (const Run *q = runs + first[dy - Y], *end = runs + first[dy - Y + 1]; q < end; q++) {
                if (!q->solid) continue;
                const i32 a = MAX(0, X + q->from); while (q + 1 < end && q[1].solid && q[1].from == q->to) q++;
                const i32 b = X + q->to; if (b <= 0) continue;
                for (; c < MIN(cols, (a + 63) >> 6); c++) map[c] = 0;
                c = MAX(c, b >= W ? cols : b >> 6);
            }
            for (; c < cols; c++) map[c] = 0;
        }
    }
}
/**
 * Vertical waving: every column has its own shift (a flag). src: a rotated bitmap, pixel (u, v) lies at u·sh + v, so four pixels of a column are read
 * at once.
 */
void columns(const u32 *src, i32 sw, i32 sh, i32 x, i32 y, i32 alpha, const i32 *shift, const i16 *light) {
    HELD
    const i32 X = x >> 8, fx = x & 255; const v128_t left = wasm_i16x8_splat(fx), here = wasm_i16x8_splat(256 - fx);
    for (i32 u = MAX(1, CL - X), last = MIN(sw, CR - X); u < last; u++) { // the last column is empty, but with a fraction the one before it reaches into it
        const i32 yy = y + shift[u] + ((shift[u - 1] - shift[u]) * fx >> 8), Y = yy >> 8, fy = yy & 255, k = alpha * light[u] >> 8, e = MIN(CB, Y + sh);
        const v128_t up = wasm_i16x8_splat(fy), low = wasm_i16x8_splat(256 - fy), dim = wasm_i16x8_splat(k), dimA = wasm_i32x4_splat(k | alpha << 16); // shade darkens the colour, not the opacity
        i32 dy = MAX(CT, Y + 1);
        const u32 *p = src + u * sh + (dy - Y); u32 *o = fb + dy * W + X + u;
        for (; dy < e; dy += 4, p += 4, o += 4 * W) {
            const v128_t a = wasm_v128_load(p), b = wasm_v128_load(p - 1), c = wasm_v128_load(p - sh), d = wasm_v128_load(p - sh - 1);
            if (!wasm_v128_any_true(wasm_v128_or(wasm_v128_or(a, b), wasm_v128_or(c, d)))) continue;
            #define PAIR(p_, q_, r_, s_) wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_mul(p_, r_), wasm_i16x8_mul(q_, s_)), 8)
            v128_t rb = RB(a), ga = GA(a), rb1 = RB(b), ga1 = GA(b);
            if (fx) { rb = PAIR(rb, RB(c), here, left); ga = PAIR(ga, GA(c), here, left); rb1 = PAIR(rb1, RB(d), here, left); ga1 = PAIR(ga1, GA(d), here, left); }
            rb = wasm_u16x8_shr(wasm_i16x8_mul(PAIR(rb, rb1, low, up), dim), 8); ga = wasm_u16x8_shr(wasm_i16x8_mul(PAIR(ga, ga1, low, up), dimA), 8);
            const i32 n = e - dy; v128_t was = wasm_v128_load32_zero(o);
            #define NEXT_ROW(i) if (n > i) was = wasm_v128_load32_lane(o + i * W, was, i);
            NEXT_ROW(1) NEXT_ROW(2) NEXT_ROW(3)
            const v128_t s = over(JOIN(rb, ga), was);
            wasm_v128_store32_lane(o, s, 0);
            #define PUT_ROW(i) if (n > i) wasm_v128_store32_lane(o + i * W, s, i);
            PUT_ROW(1) PUT_ROW(2) PUT_ROW(3)
        }
    }
}
/**
 * data-draw: pixels from..to of a list ordered by moments (time) get their opacity from the progress; changed: the 16×16 fields that changed because
 * of it. See draw.js.
 */
void reveal(u32 *px, i32 w, const u32 *spot, const u32 *ink, const uint16_t *time, i32 from, i32 to, float head, float tail, float soft, u8 *changed, i32 across) {
    i32 last = -1; u32 share = 0;
    for (i32 k = from; k < to; k++) {
        const i32 v = time[k];
        if (v != last) { const float s = MAX(0.f, MIN(1.f, MIN((head - v) / soft, 1 - (tail - v) / soft))); share = (u32)(256 * s + .5f); last = v; }
        const u32 x = spot[k] & 65535, y = spot[k] >> 16, c = ink[k];
        px[y * w + x] = ((c & 0xff00ff) * share >> 8 & 0xff00ff) | ((c >> 8 & 0xff00ff) * share & 0xff00ff00);
        changed[(y >> 4) * across + (x >> 4)] = 1;
    }
}
// A single pixel at any position in the source, by the same calculation as four at once in turned.
static inline v128_t pick(const u32 *src, i32 sw, i32 u, i32 v) {
    const u32 *p = src + (v >> 16) * sw + (u >> 16);
    const v128_t m = LERP(wasm_u16x8_load8x8(p), wasm_u16x8_load8x8(p + sw), wasm_i16x8_splat((v & 65535) >> 1));
    return LERP(m, wasm_i64x2_shuffle(m, m, 1, 1), wasm_i16x8_splat((u & 65535) >> 1));
}
/**
 * The map of a sprite's emptiness: for every 4×4 square the distance (in squares, counted like a king's moves) to the nearest one that holds
 * something. A rotated sprite reads the bitmap at a slant, so the runs from map_runs do not help it, while this distance says how far it may jump in
 * any direction. out: (w/4 + 1) × (h/4 + 1) bytes.
 */
void gaps(const u32 *src, i32 w, i32 h, u8 *out) {
    const i32 cols = (w >> 2) + 1, rows = (h >> 2) + 1;
    for (i32 r = 0; r < rows; r++) for (i32 c = 0; c < cols; c++) { // with the neighbour's edge, because a sample reaches one pixel further
        u32 any = 0;
        for (i32 y = r * 4; y <= MIN(h - 1, r * 4 + 4); y++) for (i32 x = c * 4; x <= MIN(w - 1, c * 4 + 4); x++) any |= src[y * w + x];
        out[r * cols + c] = any ? 0 : 255;
    }
    for (i32 back = 0; back < 2; back++) for (i32 k = 0; k < rows * cols; k++) {
        const i32 i = back ? rows * cols - 1 - k : k, r = i / cols, c = i % cols, s = back ? 1 : -1; i32 near = 254;
        #define SEE(dr, dc) if (r + (dr) >= 0 && r + (dr) < rows && c + (dc) >= 0 && c + (dc) < cols) near = MIN(near, out[i + (dr) * cols + (dc)]);
        SEE(0, s) SEE(s, -1) SEE(s, 0) SEE(s, 1)
        out[i] = MIN(out[i], near + 1);
    }
}
INLINE void turned(const u32 *src, i32 sw, i32 sh, i32 cx0, i32 cy0, i32 cx1, i32 cy1, float a, float b, float c, float d, float e, float f, const i32 alpha, const i32 flat, const u8 *gaps) {
    const i32 faded = alpha < 256;
    HELD
    const i32 ia = (i32)(a * 65536), ib = (i32)(b * 65536);
    const float mu = sw - 1.01f, mv = sh - 1.01f;
    const i32 gw = (sw >> 2) + 1; const float hop = 4 * 65535.f / MAX(1, MAX(ia < 0 ? -ia : ia, ib < 0 ? -ib : ib)); // image pixels per square of the map of emptiness
    const v128_t al = wasm_i16x8_splat((i16)(alpha << 7)), low = hold(wasm_i32x4_splat(255)), down = wasm_i32x4_make(0, ib, 2 * ib, 3 * ib), du = wasm_i16x8_splat((i16)(4 * ia)), dv = wasm_i16x8_splat((i16)(4 * ib));
    #define SPOTS(d) wasm_i16x8_make(0, 0, d, d, 2 * (d), 2 * (d), 3 * (d), 3 * (d))
    const v128_t u03 = SPOTS(ia), v03 = SPOTS(ib);
    for (i32 y = MAX(cy0, CT); y < MIN(cy1, CB); y++) {
        float u0 = c * y + e, v0 = d * y + f, lo = MAX(cx0, CL - 4), hi = MIN(cx1, CR + 4);
        if (a > 1e-6f) { lo = MAX(lo, -u0 / a); hi = MIN(hi, (mu - u0) / a); }
        else if (a < -1e-6f) { lo = MAX(lo, (mu - u0) / a); hi = MIN(hi, -u0 / a); }
        else if (u0 < 0 || u0 >= mu) continue;
        if (b > 1e-6f) { lo = MAX(lo, -v0 / b); hi = MIN(hi, (mv - v0) / b); }
        else if (b < -1e-6f) { lo = MAX(lo, (mv - v0) / b); hi = MIN(hi, -v0 / b); }
        else if (v0 < 0 || v0 >= mv) continue;
        if (!(lo < hi)) continue;
        i32 xs = (i32)__builtin_ceilf(lo), xe = (i32)__builtin_ceilf(hi);
        // The place in the source depends only on the pixel, not on how the image was divided into rectangles.
        i32 u = (i32)(int64_t)(u0 * 65536) + ia * xs, v = (i32)(int64_t)(v0 * 65536) + ib * xs;
        u32 *o = fb + y * W + xs;
        // The ends of a run computed in floats may stick out by a fraction, so we take them off in integers, and the middle goes without checks.
        #define OUT(u, v) (((u) | (v)) < 0 || (u) >> 16 >= sw - 1 || (v) >> 16 >= sh - 1)
        while (xs < xe && OUT(u, v)) { xs++; o++; u += ia; v += ib; }
        while (xs < xe && OUT(u + ia * (xe - 1 - xs), v + ib * (xe - 1 - xs))) xe--;
        if (xs < CL) { i32 skip = CL - xs; xs += skip; o += skip; u += ia * skip; v += ib * skip; }
        xe = MIN(xe, CR);
        // The fractions of the position are the lower 16 bits, so a step to the right is a plain addition that wraps by itself.
        v128_t fu = wasm_i16x8_add(wasm_i16x8_splat((i16)u), u03), fv = wasm_i16x8_add(wasm_i16x8_splat((i16)v), v03);
        for (; xs + 3 < xe; xs += 4, o += 4, u += 4 * ia, v += 4 * ib, fu = wasm_i16x8_add(fu, du), fv = wasm_i16x8_add(fv, dv)) {
            // Empty: the map says how many squares around are empty too, so we jump over the whole of that run at once. A very short jump does not
            // pay.
            #define LEAP { if (gaps) { const i32 n = (i32)((gaps[(v >> 18) * gw + (u >> 18)] - 1) * hop) - 3 & ~3; \
                if (n >= 8) { xs += n; o += n; u += ia * n; v += ib * n; fu = wasm_i16x8_add(fu, wasm_i16x8_splat((i16)(ia * n))); fv = wasm_i16x8_add(fv, wasm_i16x8_splat((i16)(ib * n))); } } continue; }
            const i32 r0 = v >> 16, r3 = (v + 3 * ib) >> 16;
            v128_t a0, a1, b0, b1; // four neighbouring samples for each of the four pixels
            if (((u + 3 * ia) >> 16) - (u >> 16) == 3 && r3 - r0 < 2 && r0 - r3 < 2) {
                // A small rotation: they lie side by side in the source too, with at most one step into the next row.
                const i32 r = MIN(r0, r3); const u32 *p = src + r * sw + (u >> 16);
                a0 = wasm_v128_load(p); a1 = wasm_v128_load(p + 1); b0 = wasm_v128_load(p + sw); b1 = wasm_v128_load(p + sw + 1);
                if (r0 != r3) {
                    const v128_t next = wasm_i32x4_gt(wasm_i32x4_shr(wasm_i32x4_add(wasm_i32x4_splat(v), down), 16), wasm_i32x4_splat(r)), c0 = wasm_v128_load(p + 2 * sw), c1 = wasm_v128_load(p + 2 * sw + 1);
                    a0 = wasm_v128_bitselect(b0, a0, next); a1 = wasm_v128_bitselect(b1, a1, next); b0 = wasm_v128_bitselect(c0, b0, next); b1 = wasm_v128_bitselect(c1, b1, next);
                }
            } else {
                #define SPOT(k) (src + ((v + (k) * ib) >> 16) * sw + ((u + (k) * ia) >> 16))
                const u32 *p0 = SPOT(0), *p1 = SPOT(1), *p2 = SPOT(2), *p3 = SPOT(3);
                #define TWO(p, q) wasm_v128_load64_lane(q, wasm_v128_load64_zero(p), 1)
                v128_t p = TWO(p0, p1), q = TWO(p2, p3); a0 = wasm_i32x4_shuffle(p, q, 0, 2, 4, 6); a1 = wasm_i32x4_shuffle(p, q, 1, 3, 5, 7);
                p = TWO(p0 + sw, p1 + sw); q = TWO(p2 + sw, p3 + sw); b0 = wasm_i32x4_shuffle(p, q, 0, 2, 4, 6); b1 = wasm_i32x4_shuffle(p, q, 1, 3, 5, 7);
            }
            // A patch of one colour: all samples are equal, so the result is ready. We check only in sprites that have such patches.
            if (flat && !wasm_v128_any_true(wasm_v128_or(wasm_v128_xor(a0, a1), wasm_v128_or(wasm_v128_xor(a0, b0), wasm_v128_xor(a0, b1))))) {
                if (!wasm_v128_any_true(a0)) LEAP
                if (faded) a0 = scale(a0, al);
                wasm_v128_store(o, !faded && wasm_i32x4_all_true(wasm_i32x4_eq(wasm_u32x4_shr(a0, 24), low)) ? a0 : over(a0, wasm_v128_load(o)));
                continue;
            }
            if (!flat && !wasm_v128_any_true(wasm_v128_or(wasm_v128_or(a0, a1), wasm_v128_or(b0, b1)))) LEAP
            const v128_t gu = wasm_u16x8_shr(fu, 1), gv = wasm_u16x8_shr(fv, 1);
            #define HALF(of) LERP(LERP(of(a0), of(b0), gv), LERP(of(a1), of(b1), gv), gu)
            v128_t rb = HALF(RB), ga = HALF(GA);
            if (faded) { rb = Q15(rb, al); ga = Q15(ga, al); }
            wasm_v128_store(o, over(JOIN(rb, ga), wasm_v128_load(o)));
        }
        for (; xs < xe; xs++, o++, u += ia, v += ib) {
            v128_t m = pick(src, sw, u, v);
            if (faded) m = Q15(m, al);
            wasm_v128_store32_lane(o, over(wasm_u8x16_narrow_i16x8(m, m), wasm_v128_load32_zero(o)), 0);
        }
    }
}
/**
 * Any matrix: u = a*x + c*y + e, v = b*x + d*y + f (from the screen to the source). flat: the sprite has large patches of one colour, empty: the map
 * from gaps, or 0.
 */
void affine(const u32 *src, i32 sw, i32 sh, i32 cx0, i32 cy0, i32 cx1, i32 cy1, float a, float b, float c, float d, float e, float f, i32 alpha, i32 flat, const u8 *empty) {
    if (flat) turned(src, sw, sh, cx0, cy0, cx1, cy1, a, b, c, d, e, f, alpha, 1, empty); else turned(src, sw, sh, cx0, cy0, cx1, cy1, a, b, c, d, e, f, alpha, 0, empty);
}

// ---------- windows ----------
/**
 * A group seen through a window (clip-path, mask, opacity). tile: for every tile 1 when it is entirely visible, 0 when not at all, and at the edge
 * the address of the 64×16 opacity. mix = 0, before the group is painted: puts aside what is already on the image; mix = 1, after it: was + (is -
 * was)·opacity. kept: the address of the pixel (0, 0) put aside; only the painted rectangle is stored, so the buffer may start further on.
 */
void pane(const u32 *tile, u32 kept, i32 cols, i32 mix) {
    HELD
    const v128_t four = hold(wasm_i8x16_const(0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3));
    for (i32 y = CT; y < CB; y++) for (i32 x = CL, end; x < CR; x = end) {
        const u32 look = tile[(y >> 4) * cols + (x >> 6)]; end = MIN(CR, (x | 63) + 1);
        if (look == 1) continue;
        u32 *d = fb + y * W + x, *k = (u32 *)(kept + (u32)((y * W + x) * 4)); i32 n = end - x;
        if (!mix) { __builtin_memcpy(k, d, n * 4); continue; }
        if (!look) { __builtin_memcpy(d, k, n * 4); continue; }
        for (const u8 *a = (const u8 *)look + (y & 15) * 64 + (x & 63); n > 0; n -= 4, d += 4, k += 4, a += 4) {
            const v128_t w = wasm_u16x8_shr(wasm_i8x16_swizzle(wasm_v128_load32_zero(a), four), 1), was = wasm_v128_load(k), now = wasm_v128_load(d); // 255 -> 32767, that is, exactly what is there
            const v128_t s = JOIN(LERP(RB(was), RB(now), w), LERP(GA(was), GA(now), w));
            if (n >= 4) wasm_v128_store(d, s); else store_part(d, s, n);
        }
    }
}

// From here on the kernels of the effects read the same settings from shared memory.
#define fb SCREEN->image
#define back SCREEN->background
#define W SCREEN->width
#define H SCREEN->height
#define CL SCREEN->left
#define CT SCREEN->top
#define CR SCREEN->right
#define CB SCREEN->bottom

// ---------- soft fields: a small float RGBA grid (0..1), enlarged onto the image ----------
static const u8 bayer[64] = { 0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21 };
/** A float grid 0..1 -> fixed point 8.6 (0..16320), four channels per point. Everything after this is computed on 16-bit numbers. */
void pack(const v128_t *g, i32 n, i16 *out) {
    const v128_t k = wasm_f32x4_splat(255 * 64), top = wasm_f32x4_splat(1);
    #define FIXED(v) wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_mul(wasm_f32x4_pmin(v, top), k)))
    for (; n > 0; n -= 2, g += 2, out += 8) wasm_v128_store(out, wasm_i16x8_narrow_i32x4(FIXED(g[0]), FIXED(g[1])));
}
/** A grid between two keyframes: u = 0..1, light = 0..1: the opacity of the group. */
void between(const i16 *a, const i16 *b, i32 n, float u, float light, i16 *out) {
    const v128_t k = wasm_i16x8_splat((i16)(u * 32767)), l = wasm_i16x8_splat((i16)(light * 32767)); const i32 faded = light < 1;
    for (; n > 0; n -= 2, a += 8, b += 8, out += 8) {
        v128_t p = wasm_v128_load(a); p = LERP(p, wasm_v128_load(b), k);
        wasm_v128_store(out, faded ? Q15(p, l) : p);
    }
}
enum { OVER, ADD, KEEP }; // lay a colour with alpha, add light, write to the store
/** Four blocks onto the image. A block is a pixel (zoom 1) or a 2×2 square (zoom 2): on a dense screen a soft field has nothing finer. */
/** The same when all four blocks lie entirely inside: without checks. n: the number of the pixel, two: whether to paint the second row of the pair as well. */
INLINE void lay_in(i32 n, v128_t q, const i32 zoom, const i32 mode, const u32 *from, u32 *to, GIVEN) {
    #define BLEND(n_, q_) { const v128_t d_ = wasm_v128_load(from + (n_)); wasm_v128_store(to + (n_), mode == ADD ? wasm_u8x16_add_sat(d_, q_) : over(q_, d_)); }
    if (zoom == 1) { BLEND(n, q) return; }
    const v128_t l = wasm_i32x4_shuffle(q, q, 0, 0, 1, 1), r = wasm_i32x4_shuffle(q, q, 2, 2, 3, 3);
    BLEND(n, l) BLEND(n + 4, r) BLEND(n + W, l) BLEND(n + W + 4, r)
}
static const u32 *under_; // where to take what lies under the field from: the image (fb) or straight from the layer below (back)
INLINE void lay(i32 x, i32 y, v128_t q, const i32 zoom, const i32 mode, i32 left, i32 right, i32 top, i32 bottom, GIVEN) {
    #define MERGE(o_, q_, at_) { const i32 n_ = o_; u32 *t_ = fb + n_; const i32 a_ = left - (at_), b_ = right - (at_); \
        if (b_ > 0 && a_ < 4) { v128_t d_ = wasm_v128_load(under_ + n_); store_some(t_, mode == ADD ? wasm_u8x16_add_sat(d_, q_) : over(q_, d_), a_, b_); } }
    if (zoom == 1) { MERGE(y * W + x, q, x) return; }
    v128_t l = wasm_i32x4_shuffle(q, q, 0, 0, 1, 1), r = wasm_i32x4_shuffle(q, q, 2, 2, 3, 3);
    for (i32 k = 0; k < 2; k++, y++) if (y >= top && y < bottom) { MERGE(y * W + x, l, x) MERGE(y * W + x + 4, r, x + 4) }
}
/** Pastes one row of blocks c (starting at the left edge of the field) at height by. */
INLINE void paste_row(const u32 *c, i32 by, i32 x0, i32 y0, i32 left, i32 right, i32 top, i32 bottom, const i32 zoom, const i32 mode, GIVEN) {
    const i32 a = ((left - x0 + zoom - 1) / zoom + 3) & ~3, b = (right - x0) / zoom & ~3, y = y0 + by * zoom; // a..b: fours of blocks entirely inside
    const u32 *under = under_; u32 *to = fb;
    i32 bx = (left - x0) / zoom & ~3;
    #define EDGE(end) for (; bx * zoom + x0 < (end); bx += 4) lay(x0 + bx * zoom, y, wasm_v128_load(c + bx), zoom, mode, left, right, top, bottom, PASS);
    if (y >= top && y + zoom <= bottom && a < b) {
        EDGE(x0 + a * zoom)
        for (i32 n = y * W + x0 + bx * zoom; bx < b; bx += 4, n += 4 * zoom) lay_in(n, wasm_v128_load(c + bx), zoom, mode, under, to, PASS);
    }
    EDGE(right)
}
// Four ready variants, shared by spread and blit; called once per row, so the call itself weighs nothing.
#define KIND(name, zoom, mode) static __attribute__((noinline)) void name(const u32 *c, i32 by, i32 x0, i32 y0, i32 left, i32 right, i32 top, i32 bottom) { HELD paste_row(c, by, x0, y0, left, right, top, bottom, zoom, mode, PASS); }
KIND(paste_over, 1, OVER) KIND(paste_add, 1, ADD) KIND(paste_over2, 2, OVER) KIND(paste_add2, 2, ADD)
#define PASTE(c, by) { if (zoom == 1) { if (mode == ADD) paste_add(c, by, x0, y0, left, right, top, bottom); else paste_over(c, by, x0, y0, left, right, top, bottom); } \
    else if (mode == ADD) paste_add2(c, by, x0, y0, left, right, top, bottom); else paste_over2(c, by, x0, y0, left, right, top, bottom); }
/** Stretches a row of the grid: span blocks per point (4, 8 or 16), with dithering. No conditions inside: an empty point costs as much as a full one. */
INLINE void stretch(const i16 *line, i32 from, i32 to, const i32 span, const v128_t *dith, u32 *out) {
    v128_t w[8]; const v128_t d0 = dith[0], d1 = dith[1], d2 = dith[2], d3 = dith[3];
    for (i32 m = 0; m < span / 2; m++) w[m] = steps[span / 2 - 2 + m];
    v128_t v = wasm_v128_load64_splat(line + from * 4); out += from * span;
    #define PART(m_, d_) wasm_i16x8_shr(wasm_i16x8_add(wasm_i16x8_add(v, Q15(slope, w[m_])), d_), 6)
    #define FOUR(at, m_, p, q) wasm_v128_store(out + (at), wasm_u8x16_narrow_i16x8(PART(m_, p), PART((m_) + 1, q)));
    #define NEXT const v128_t next = wasm_v128_load64_splat(line + i * 4 + 4), slope = wasm_i16x8_sub(next, v);
    if (span == 4) for (i32 i = from; i < to; i++) { NEXT if (i & 1) FOUR(0, 0, d2, d3) else FOUR(0, 0, d0, d1) v = next; out += 4; }
    else for (i32 i = from; i < to; i++) { NEXT for (i32 m = 0; m < span / 2; m += 4) { FOUR(2 * m, m, d0, d1) FOUR(2 * m + 4, m + 2, d2, d3) } v = next; out += span; }
}
/**
 * Enlarges a grid onto the image: sx × sy pixels per point, sx = 4, 8 or 16 times zoom. x0, y0 divisible by zoom. fresh: takes the background of the
 * whole rectangle from the layer below, so it need not be copied first. mode KEEP: instead of the image it goes to the store (one pixel per block,
 * wide per row), from which blit pastes it many times. line: a buffer for a row of the grid, strip: for a row of blocks.
 */
void spread(const i16 *grid, i32 gw, i32 gh, i32 x0, i32 y0, i32 x1, i32 y1, i32 sx, i32 sy, i32 zoom, i32 mode, i16 *line, u32 *strip, u32 *cache, i32 wide, i32 fresh) {
    const i32 left = MAX(x0, CL), right = MIN(x1, CR), top = MAX(y0, CT), bottom = MIN(y1, CB);
    if (left >= right || top >= bottom) return;
    under_ = fresh ? back : fb;
    const i32 span = sx / zoom, l = (left - x0) / zoom, r = (right - x0 + zoom - 1) / zoom; // in blocks
    const i32 i0 = l / span, i1 = MIN(gw - 1, (r - 1) / span + 1), low = l & ~3, size = ((r + 3) & ~3) - low;
    const v128_t few = hold(wasm_i16x8_splat(25)); // 0.4 of a level of brightness: nothing can be seen
    v128_t dith[4];
    for (i32 by = (top - y0) / zoom; by * zoom + y0 < bottom; by++) {
        const i32 j = MIN(by * zoom / sy, gh - 2);
        const v128_t t = wasm_i16x8_splat((i16)MIN(32767, (by * zoom - j * sy) * 32768 / sy));
        const i16 *a = grid + j * gw * 4, *b = a + gw * 4;
        v128_t any = wasm_i16x8_splat(0);
        for (i32 i = i0 & ~1; i <= i1; i += 2) {
            v128_t p = wasm_v128_load(a + i * 4), q = wasm_i16x8_add(p, Q15(wasm_i16x8_sub(wasm_v128_load(b + i * 4), p), t));
            wasm_v128_store(line + i * 4, q); any = wasm_i16x8_max(any, q);
        }
        if (!wasm_v128_any_true(wasm_i16x8_gt(any, few))) { // an empty row
            if (mode == KEEP) __builtin_memset(cache + by * wide + low, 0, size * 4);
            else if (fresh) for (i32 y = MAX(top, y0 + by * zoom); y < MIN(bottom, y0 + (by + 1) * zoom); y++) __builtin_memcpy(fb + y * W + left, back + y * W + left, (right - left) * 4);
            continue;
        }
        if (i1 == gw - 1) __builtin_memcpy(line + gw * 4, line + (gw - 1) * 4, 8);
        const v128_t *d = dither + ((y0 / zoom + by) & 7) * 8;
        for (i32 h = 0; h < 4; h++) dith[h] = d[(x0 / zoom + 2 * h) & 7];
        const i32 end = (r + span - 1) / span;
        if (span == 4) stretch(line, i0, end, 4, dith, strip); else if (span == 8) stretch(line, i0, end, 8, dith, strip); else stretch(line, i0, end, 16, dith, strip);
        if (mode == KEEP) __builtin_memcpy(cache + by * wide + low, strip + low, size * 4);
        else PASTE(strip, by)
    }
}
/** Pastes the store of a field: several times cheaper than enlarging the grid anew. */
void blit(const u32 *cache, i32 wide, i32 x0, i32 y0, i32 x1, i32 y1, i32 zoom, i32 mode, i32 fresh) {
    const i32 left = MAX(x0, CL), right = MIN(x1, CR), top = MAX(y0, CT), bottom = MIN(y1, CB);
    if (left >= right) return;
    under_ = fresh ? back : fb;
    for (i32 by = (top - y0) / zoom; by * zoom + y0 < bottom; by++) PASTE(cache + by * wide, by)
}
// ---------- lazy repainting ----------
// We divide the screen into tiles of 64×16 pixels. A soft field changes slowly, so a tile waits until a difference that can be seen at all (limit)
// has added up, and only then is it painted anew.
#define TW 64
#define TH 16
/** Compares two grids: writes into rate by how many levels of brightness (of 255) each tile changed. Returns the largest change. */
float stir(const i16 *now, const i16 *was, i32 gw, i32 gh, i32 sx, i32 sy, i32 x0, i32 y0, i32 x1, i32 y1, float *rate, i32 cols) {
    i32 most = 0;
    if (x0 >= x1 || y0 >= y1) return 0;
    for (i32 r = y0 / TH; r <= (y1 - 1) / TH; r++) {
        const i32 ja = (MAX(y0, r * TH) - y0) / sy, jb = MIN(gh - 1, (MIN(y1, (r + 1) * TH) - 1 - y0) / sy + 1);
        for (i32 c = x0 / TW; c <= (x1 - 1) / TW; c++) {
            const i32 ia = (MAX(x0, c * TW) - x0) / sx, ib = MIN(gw - 1, (MIN(x1, (c + 1) * TW) - 1 - x0) / sx + 1);
            v128_t m = wasm_i16x8_splat(0);
            for (i32 j = ja; j <= jb; j++) for (i32 i = ia; i <= ib; i += 2) m = wasm_i16x8_max(m, wasm_i16x8_abs(wasm_i16x8_sub(wasm_v128_load(now + (j * gw + i) * 4), wasm_v128_load(was + (j * gw + i) * 4))));
            m = wasm_i16x8_max(m, wasm_i32x4_shuffle(m, m, 2, 3, 0, 1)); m = wasm_i16x8_max(m, wasm_i32x4_shuffle(m, m, 1, 0, 3, 2));
            const i32 d = MAX(wasm_i16x8_extract_lane(m, 0), wasm_i16x8_extract_lane(m, 1));
            rate[r * cols + c] = d / 64.f; most = MAX(most, d);
        }
    }
    return most / 64.f;
}
/** Adds the change (rate times k) and marks the tiles in which it can already be seen. Returns their number. */
i32 pile(float *acc, const float *rate, i32 n, float k, float limit, u8 *mask) {
    i32 count = 0;
    for (i32 i = 0; i < n; i++) if ((acc[i] += rate[i] * k) > limit) { mask[i] = 1; count++; }
    return count;
}
/** Tiles just painted start counting the difference from zero. */
void settle(const u8 *painted, float *acc, i32 n) { for (i32 i = 0; i < n; i++) if (painted[i]) acc[i] = 0; }
/** Changes under tiles that something covers entirely are invisible: erases them. */
void hush(u8 *mask, const u8 *map, i32 n) { for (i32 i = 0; i < n; i += 16) wasm_v128_store(mask + i, wasm_v128_andnot(wasm_v128_load(mask + i), wasm_v128_load(map + i))); }
/** Adds the new changes to the tiles waiting for painting and clears the list of new ones. */
void queue(u8 *todo, u8 *mask, i32 n) { for (i32 i = 0; i < n; i += 16) { wasm_v128_store(todo + i, wasm_v128_or(wasm_v128_load(todo + i), wasm_v128_load(mask + i))); wasm_v128_store(mask + i, wasm_i32x4_splat(0)); } }
/** Adds to mask the tiles marked in more. */
void merge(u8 *mask, const u8 *more, i32 n) { for (i32 i = 0; i < n; i += 16) wasm_v128_store(mask + i, wasm_v128_or(wasm_v128_load(mask + i), wasm_v128_load(more + i))); }
/** The tiles marked in both lists. */
void both(const u8 *a, const u8 *b, u8 *out, i32 n) { for (i32 i = 0; i < n; i += 16) wasm_v128_store(out + i, wasm_v128_and(wasm_v128_load(a + i), wasm_v128_load(b + i))); }
/** Erases from mask the tiles that have just been painted. */
void wipe(const u8 *painted, u8 *mask, i32 n) { for (i32 i = 0; i < n; i++) if (painted[i]) mask[i] = 0; }
/** The largest jump between neighbouring pixels of a sprite, 0..255: says how far it may shift before anything can be seen. */
__attribute__((minsize)) i32 contrast(const u32 *src, i32 w, i32 h, i32 wide) {
    v128_t most = wasm_i32x4_splat(0);
    for (i32 y = 0; y + 1 < h; y++) for (i32 x = 0; x + 1 < w; x += 4) {
        const u32 *p = src + y * wide + x; i32 n = MIN(4, w - 1 - x);
        v128_t a, b, c;
        if (n == 4) { a = wasm_v128_load(p); b = wasm_v128_load(p + 1); c = wasm_v128_load(p + wide); }
        else { a = load_part(p, n); b = load_part(p + 1, n); c = load_part(p + wide, n); }
        #define GAP(q) wasm_v128_or(wasm_u8x16_sub_sat(a, q), wasm_u8x16_sub_sat(q, a))
        most = wasm_u8x16_max(most, wasm_u8x16_max(GAP(b), GAP(c)));
    }
    u8 out[16]; i32 m = 0; wasm_v128_store(out, most);
    for (i32 i = 0; i < 16; i++) m = MAX(m, out[i]);
    return m;
}

/** A 1-2-1 blur along both axes: smooths the grid before enlarging. */
void smooth(v128_t *g, i32 w, i32 h, v128_t *tmp) {
    v128_t half = wasm_f32x4_splat(.5f), quarter = wasm_f32x4_splat(.25f);
    for (i32 y = 0; y < h; y++) for (i32 x = 0; x < w; x++) {
        const v128_t *p = g + y * w;
        tmp[y * w + x] = wasm_f32x4_add(wasm_f32x4_mul(p[x], half), wasm_f32x4_mul(wasm_f32x4_add(p[MAX(x - 1, 0)], p[MIN(x + 1, w - 1)]), quarter));
    }
    for (i32 y = 0; y < h; y++) for (i32 x = 0; x < w; x++) {
        const v128_t *c = tmp + y * w + x;
        g[y * w + x] = wasm_f32x4_add(wasm_f32x4_mul(*c, half), wasm_f32x4_mul(wasm_f32x4_add(y ? c[-w] : *c, y < h - 1 ? c[w] : *c), quarter));
    }
}
/** Soft overexposure: bright places approach white gently, without flat patches and without a change of hue. */
void expose(v128_t *g, i32 n, float k) {
    const v128_t K = wasm_f32x4_splat(k), one = wasm_f32x4_splat(1), few = wasm_f32x4_splat(1e-4f), spill = wasm_f32x4_make(.035f, .035f, .035f, 0);
    for (i32 i = 0; i < n; i++) {
        v128_t c = wasm_f32x4_mul(g[i], K), m = wasm_f32x4_pmax(wasm_f32x4_pmax(ALL(c, 0), ALL(c, 1)), ALL(c, 2));
        if (!wasm_v128_any_true(wasm_f32x4_gt(m, few))) { g[i] = wasm_f32x4_splat(0); continue; }
        v128_t over = wasm_f32x4_mul(wasm_f32x4_mul(m, m), spill); // the excess of light spills over to the other colours
        g[i] = wasm_f32x4_div(wasm_f32x4_add(wasm_f32x4_replace_lane(c, 3, 0), over), wasm_f32x4_add(wasm_f32x4_add(one, m), ALL(over, 0)));
    }
}

/** A sine from a table; the argument is in turns. */
#define wavetable ((float *)64) // shared by the aurora and the swarm
void setup(const float *t) {
    __builtin_memcpy(wavetable, t, 1025 * sizeof(float));
    for (i32 span = 4; span <= 16; span *= 2) for (i32 m = 0; m < span / 2; m++) { const i32 a = 2 * m * 32768 / span, b = (2 * m + 1) * 32768 / span; steps[span / 2 - 2 + m] = wasm_i16x8_make(a, a, a, a, b, b, b, b); }
    for (i32 i = 0; i < 64; i++) { const i32 p = bayer[i], q = bayer[(i & 56) | ((i + 1) & 7)]; dither[i] = wasm_i16x8_make(p, p, p, p, q, q, q, q); }
}
void weights(void) {
    for (i32 f = 0; f < 256; f++) {
        const i32 a = MIN(32767, (256 - f) * 128), b = f * 128; share[f] = wasm_i16x8_make(a, a, a, a, b, b, b, b);
    }
}
static inline float turn(float x) { x -= __builtin_floorf(x); x *= 1024; i32 i = (i32)x & 1023; return wavetable[i] + (wavetable[i + 1] - wavetable[i]) * (x - (i32)x); }

/**
 * Aurora: a curtain is a curve seen almost from the side. We walk along it with an even step and at every point add a vertical column of light; where
 * the curtain folds, the columns bunch up into bright edges by themselves. g: a w × h grid, tmp: a buffer of the same size. The colour depends only
 * on how much light fell and how high, so we gather two numbers instead of four channels: the sum of the light and the sum of the light times the
 * height. They lie in columns, so a ray goes four storeys at a time, and we turn them into a colour once, at the end.
 */
void aurora(v128_t *g, float *tmp, i32 w, i32 h, float t, i32 curtains, const float *low, const float *high, float gain) {
    #define F(v) wasm_f32x4_splat(v)
    if (h < 2) { __builtin_memset(g, 0, w * h * 16); return; } // columns rounded up to four storeys would not fit into tmp
    const i32 tall4 = (h + 3) & ~3, column = 2 * tall4; // in a column: light, then light times height
    const v128_t zero = hold(F(0)), one = hold(F(1)), half = hold(F(.5f)), dip = hold(F(.12f)), floors = hold(wasm_f32x4_const(0, 1, 2, 3));
    __builtin_memset(tmp, 0, w * column * 4);
    for (i32 c = 0; c < curtains; c++) {
        const float seed = c * 3.17f, base = h * (.86f - .15f * c), pace = 1.f - .22f * c;
        const i32 steps = w * 3;
        for (i32 i = 0; i < steps; i++) {
            const float s = (float)i / steps * 1.3f - .15f;
            const float x = s + .045f * turn(s * 1.3f + t * .019f * pace + seed) + .030f * turn(s * 3.1f - t * .027f * pace + seed * 2) + .010f * turn(s * 7.3f + t * .041f + seed);
            const float fx = x * w; const i32 X = (i32)fx;
            if (fx < 0 || X >= w - 1) continue;
            const float bottom = base + h * (.10f * turn(s * 1.3f + t * .019f * pace + seed + .2f) + .055f * turn(s * 3.1f - t * .027f * pace + seed * 2 + .2f));
            const float ray = .5f + .28f * turn(s * 23.f + 1.6f * turn(s * 2.3f + t * .021f) + t * .05f) + .22f * turn(s * 57.f - t * .083f + seed);
            const float body = .62f + .38f * turn(s * .9f - t * .023f + seed * 1.3f), rim = MIN(1.f, MIN(s + .15f, 1.15f - s) * 5);
            const float power = gain * body * body * rim * (.45f + .55f * ray) / (1.f + c * .8f);
            if (power < .004f || bottom < 0) continue;
            const float tall = h * (.34f + .42f * ray * body), decay = MAX(.1f, 1.f - 2.7f / tall), d2 = decay * decay;
            // m = power · decay^(the storey above the bottom edge): four consecutive powers, and at every four all of them times decay⁴
            const i32 brim = (i32)bottom; i32 y = MIN(h - 1, brim + 2) & ~3;
            float k = power; for (i32 n = y; n < brim; n++) k *= decay; for (i32 n = y; n > brim; n--) k /= decay;
            const float up = 1 / decay; v128_t m = MUL(F(k), wasm_f32x4_make(1, up, up * up, up * up * up)); const v128_t next = F(d2 * d2);
            const v128_t P = F(power), R = F(fx - X), PER = F(1.5f / tall), BOTTOM = F(bottom);
            float *left = tmp + X * column;
            for (; y >= 0; y -= 4, m = MUL(m, next)) {
                const v128_t rise = LESS(BOTTOM, PLUS(F((float)y), floors));
                const v128_t v = wasm_v128_bitselect(wasm_f32x4_pmax(zero, MUL(P, PLUS(one, MUL(rise, half)))), m, wasm_f32x4_lt(rise, zero)); // a soft bottom edge
                const v128_t hue = MUL(v, wasm_f32x4_pmax(zero, wasm_f32x4_pmin(one, LESS(MUL(rise, PER), dip)))), v1 = MUL(v, R), hue1 = MUL(hue, R);
                #define GIVE(to, what) wasm_v128_store(to, PLUS(wasm_v128_load(to), what))
                GIVE(left + y, LESS(v, v1)); GIVE(left + tall4 + y, LESS(hue, hue1)); GIVE(left + column + y, v1); GIVE(left + column + tall4 + y, hue1);
                if (y <= brim - 4 && wasm_f32x4_extract_lane(m, 3) < .001f) break;
            }
        }
    }
    const v128_t A = wasm_v128_load(low), D = LESS(wasm_v128_load(high), A);
    for (i32 y = 0; y < h; y++) { const float *p = tmp + y; for (i32 x = 0; x < w; x++, p += column) *g++ = PLUS(MUL(A, wasm_v128_load32_splat(p)), MUL(D, wasm_v128_load32_splat(p + tall4))); }
    #undef F
}
/** Fog and clouds: the product of two drifting layers of tileable 256×256 noise (0..1). */
void fog(v128_t *g, i32 w, i32 h, const float *noise, float t, float zoom, const float *color, float amount, i32 edge) {
    v128_t C = wasm_v128_load(color);
    for (i32 y = 0; y < h; y++) {
        float v = (y + .5f) / h, side = edge == 1 ? v : edge == 2 ? 1 - v : 4 * v * (1 - v); // 1: thickens downwards, 2: upwards
        for (i32 x = 0; x < w; x++) {
            float n[2];
            for (i32 k = 0; k < 2; k++) {
                float a = x * zoom * (k ? 1.9f : 1.f) + t * (k ? 7.f : 3.6f) + 300 * k, b = y * zoom * (k ? 3.8f : 2.2f) + t * (k ? -.8f : .5f) + 90 * k;
                a -= __builtin_floorf(a / 256) * 256; b -= __builtin_floorf(b / 256) * 256;
                i32 ia = (i32)a, ib = (i32)b; float fa = a - ia, fb_ = b - ib;
                const float *r = noise + (ib & 255) * 256, *q = noise + (ib + 1 & 255) * 256; i32 i1 = ia + 1 & 255; ia &= 255;
                n[k] = (r[ia] * (1 - fa) + r[i1] * fa) * (1 - fb_) + (q[ia] * (1 - fa) + q[i1] * fa) * fb_;
            }
            float m = n[0] * .65f + n[1] * .35f - .36f;
            m = MAX(0.f, MIN(1.f, m * 2.6f)) * side * amount;
            g[y * w + x] = wasm_f32x4_mul(C, wasm_f32x4_splat(m));
        }
    }
}

// ---------- water: a reflection of what has already been drawn above it ----------
/**
 * A wave from the cursor and from objects: the classic grid of heights, a = now, b = before (the result goes to b). busy: the largest swing in a row.
 * w has to be of the form 4k + 2.
 */
void pond(const float *a, float *b, i32 w, i32 h, float keep, float *busy) {
    const v128_t half = hold(wasm_f32x4_splat(.5f)), k = wasm_f32x4_splat(keep);
    for (i32 y = 1; y < h - 1; y++) {
        const float *p = a + y * w; float *q = b + y * w; v128_t most = wasm_f32x4_splat(0);
        for (i32 x = 1; x + 4 < w; x += 4) {
            v128_t s = wasm_f32x4_add(wasm_f32x4_add(wasm_v128_load(p + x - 1), wasm_v128_load(p + x + 1)), wasm_f32x4_add(wasm_v128_load(p + x - w), wasm_v128_load(p + x + w)));
            s = wasm_f32x4_mul(wasm_f32x4_sub(wasm_f32x4_mul(s, half), wasm_v128_load(q + x)), k);
            wasm_v128_store(q + x, s); most = wasm_f32x4_pmax(most, wasm_f32x4_abs(s));
        }
        busy[y] = MAX(MAX(wasm_f32x4_extract_lane(most, 0), wasm_f32x4_extract_lane(most, 1)), MAX(wasm_f32x4_extract_lane(most, 2), wasm_f32x4_extract_lane(most, 3)));
    }
}
#define F(v) wasm_f32x4_splat(v)
/** sin(2πx), with an error of up to 0.001; four at once, without a table. Needs WAVES before the loop. */
#define WAVES const v128_t held8 = hold(F(8)), held16 = hold(F(16)), heldP = hold(F(.775f)), heldQ = hold(F(.225f));
#define sine(x) sine_(x, held8, held16, heldP, heldQ)
INLINE v128_t sine_(v128_t x, v128_t c8, v128_t c16, v128_t p, v128_t q) {
    x = LESS(x, wasm_f32x4_nearest(x));
    v128_t y = MUL(x, LESS(c8, MUL(c16, wasm_f32x4_abs(x))));
    return MUL(y, PLUS(p, MUL(q, wasm_f32x4_abs(y))));
}
/**
 * The reflection reads the layer underneath (back), that is, whatever stands above the water, not the reeds and sparks in front of it. The wave has
 * one point per cell pixels (4 or 8), the same as the grid of rings, so four points are computed at once without looking for neighbours. Rows without
 * rings (busy) skip half of the calculations.
 */
void water(i32 x0, i32 y0, i32 x1, i32 y1, float t, float dots, float amp, float squash, const float *tint, float deep, const float *waves, const float *busy, i32 gw, i32 gh, const i32 cell, float shine) {
    WAVES HELD
    const i32 depth = y1 - y0, end = MIN(x1, CR), hop4 = 4 * cell;
    if (x0 >= end || x1 <= CL) return;
    // We start one block before the clip: the gleam flows from the previous point, so that point has to be known.
    const i32 k0 = MAX(0, (CL - x0) / hop4 - 1) * 4, xs = x0 + k0 * cell;
    const v128_t zero = hold(F(0)), k256 = hold(F(256)), k6 = hold(F(.6f)), k4 = hold(F(.4f)), k7 = hold(F(.7f)), most = hold(F(.8f)), low = hold(F(-.8f)), half = hold(F(.5f)), k16 = hold(F(.16f)), k3 = hold(F(.3f)), i255 = hold(wasm_i32x4_splat(255));
    const v128_t ends = wasm_i32x4_splat((W - cell - 2) << 8), top = F((float)MAX(0, y0 - 1)), wide = wasm_i32x4_splat(W), G = F(255 * 32), SH = F(shine), part = F(1.f / cell), hop = F((float)(4 * cell)), first = PLUS(F((float)xs), MUL(wasm_f32x4_make(0, 1, 2, 3), F((float)cell)));
    #define PLACE(i) hold(wasm_i8x16_const(i, i, i, i, i, i, i, i, i + 4, i + 4, i + 4, i + 4, i + 4, i + 4, i + 4, i + 4))
    const v128_t spot0 = PLACE(0), spot1 = PLACE(1), spot2 = PLACE(2), spot3 = PLACE(3);
    for (i32 y = MAX(y0, CT); y < MIN(y1, CB); y++) {
        const float d = (y - y0) / dots, far = 90.f / (d + 14.f);              // the nearer the horizon, the denser the waves
        const float strength = MIN(amp * dots * (.25f + d * .02f), amp * dots * 2.6f), mix = tint[3] + (deep - tint[3]) * (float)(y - y0) / depth;
        const v128_t p1 = F(far * 1.15f + t * .32f), p2 = F(far * .61f - t * .23f), f1 = F(.0045f * (.45f + far * .22f) / dots), f2 = F(-.0083f * (.45f + far * .22f) / dots), S1 = F(strength), S2 = F(strength * 1.2f);
        const i32 wm = (i32)(256 * (1 - mix)); const v128_t WM = wasm_i32x4_splat(wm);
        const v128_t col = wasm_i32x4_splat((i32)(tint[0] * mix * 255) | (i32)(tint[1] * mix * 255) << 8 | (i32)(tint[2] * mix * 255) << 16 | (i32)0xff000000);
        const v128_t mirror = F(y0 - 1 - (y - y0) * squash), soft = F(MIN(1.f, (y - y0) / (8.f * dots))), sparkle = F(1.5f * shine * MIN(1.f, d / 5) * MIN(1.f, 26.f / (d + 6)));
        const i32 gy = MIN((y - y0) / cell, gh - 2); const float ty = (float)((y - y0) - gy * cell) / cell;
        const float *h0 = waves + (gy + 1) * gw + 1, *h1 = waves + MIN(gy + 2, gh - 1) * gw + 1;
        const i32 rings = MAX(busy[gy + 1], busy[MIN(gy + 2, gh - 1)]) > .0008f;
        const v128_t TY = F(ty), TX = F(1 - ty), R1 = F(20 * dots), R2 = F(26 * dots);
        v128_t at = first, last = zero; i32 begun = 0; u32 *o = fb + y * W + xs;
        for (i32 k = k0, x = xs; x < end; k += 4, at = PLUS(at, hop)) {
            const v128_t s1 = sine(PLUS(MUL(at, f1), p1)), s2 = sine(PLUS(MUL(at, f2), p2));
            v128_t dx = MUL(PLUS(MUL(s1, k6), MUL(s2, k4)), S1), dy = MUL(LESS(s1, s2), S2);
            // The gleam changes smoothly between the points, otherwise the wave has steps.
            v128_t gl = wasm_f32x4_pmax(zero, wasm_f32x4_pmin(half, MUL(LESS(MUL(s1, MUL(s2, s2)), k7), sparkle)));
            if (rings) { // the slope of the rings on the water in both directions
                #define L(p) wasm_v128_load(p)
                v128_t slope = PLUS(MUL(LESS(L(h0 + k - 1), L(h0 + k + 1)), TX), MUL(LESS(L(h1 + k - 1), L(h1 + k + 1)), TY)), steep = LESS(L(h0 + k), L(h1 + k));
                slope = wasm_f32x4_pmax(low, wasm_f32x4_pmin(most, slope)); steep = wasm_f32x4_pmax(low, wasm_f32x4_pmin(most, steep));
                dx = PLUS(dx, MUL(slope, R1)); dy = PLUS(dy, MUL(steep, R2));
                gl = PLUS(gl, MUL(wasm_f32x4_pmax(zero, wasm_f32x4_pmin(k16, MUL(PLUS(slope, steep), k3))), SH));
            }
            // Where to take a pixel from and with what weight: the shift by a fraction and the darkening are one multiplication, shared by the whole
            // point of the wave.
            const v128_t sy = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_pmin(top, wasm_f32x4_pmax(zero, LESS(mirror, wasm_f32x4_abs(MUL(dy, soft))))));
            const v128_t px = wasm_i32x4_max(zero, wasm_i32x4_min(ends, wasm_i32x4_trunc_sat_f32x4(MUL(PLUS(at, dx), k256))));
            const v128_t from = wasm_i32x4_add(wasm_i32x4_mul(sy, wide), wasm_i32x4_shr(px, 8)), w0 = wasm_i32x4_shr(wasm_i32x4_mul(wasm_v128_and(px, i255), WM), 8), w = wasm_v128_or(wasm_i32x4_sub(WM, w0), wasm_i32x4_shl(w0, 16));
            #define BOTH(of) wasm_i16x8_add(wasm_i16x8_mul(of(a), wa), wasm_i16x8_mul(of(b), wb))
            #define DIM wasm_u8x16_add_sat(wasm_v128_or(wasm_u16x8_shr(BOTH(RB), 8), wasm_v128_andnot(BOTH(GA), heldL)), col)
            #define WEIGHT(i) wasm_i16x8_shuffle(w, w, i, i, i, i, i, i, i, i)
            gl = MUL(wasm_f32x4_pmin(gl, k6), G);
            if (!begun) { last = ALL(gl, 0); begun = 1; }
            // Between the points the gleam goes straight, every two pixels: the start is the previous point, and the step is one cell-th of the
            // difference.
            const v128_t was = wasm_i32x4_shuffle(last, gl, 3, 4, 5, 6), rise = wasm_i32x4_trunc_sat_f32x4(MUL(LESS(gl, was), part)); v128_t lit = wasm_i32x4_trunc_sat_f32x4(was);
            last = gl;
            if (x >= CL && x + hop4 <= end) {
                // Only the writing has two variants (4 or 8 pixels per point). The rest of the calculation is shared.
                #define NODE(i, where, count) { \
                    const u32 *p = back + wasm_i32x4_extract_lane(from, i); const v128_t wa = WEIGHT(2 * i), wb = WEIGHT(2 * i + 1); \
                    for (i32 q = 0; q < count; q++, p += 4, o += 4) { const v128_t a = L(p), b = L(p + 1); wasm_v128_store(o, wasm_u8x16_add_sat(DIM, wasm_i8x16_swizzle(shine_[q], where))); } }
                #define FOUR_WAVES(count) { \
                    const v128_t twice = wasm_i32x4_add(rise, rise); v128_t shine_[2]; /* brightness, two pixels at a time */ \
                    for (i32 q = 0; q < count; q++) { \
                        const v128_t early = wasm_i32x4_add(lit, rise), late = wasm_i32x4_add(early, twice), pair = wasm_i16x8_narrow_i32x4(wasm_i32x4_shr(early, 5), wasm_i32x4_shr(late, 5)); \
                        shine_[q] = wasm_u8x16_narrow_i16x8(pair, pair); lit = wasm_i32x4_add(late, rise); \
                    } \
                    NODE(0, spot0, count) NODE(1, spot1, count) NODE(2, spot2, count) NODE(3, spot3, count) }
                if (cell == 4) FOUR_WAVES(1) else FOUR_WAVES(2)
                x += hop4;
                continue;
            }
            if (x + hop4 <= CL) { x += hop4; o += hop4; continue; } // before the clip: only the gleam was needed
            i32 spot[4], share_[4], start[4], step[4];
            wasm_v128_store(spot, from); wasm_v128_store(share_, w); wasm_v128_store(start, lit); wasm_v128_store(step, rise);
            for (i32 n = 0; n < 4 && x < end; n++, x += cell, o += cell) {
                const u32 *p = back + spot[n]; const v128_t wa = wasm_i16x8_splat(share_[n] & 0xffff), wb = wasm_i16x8_splat(share_[n] >> 16);
                for (i32 q = 0, now = start[n]; q < cell && x + q < end; q += 4, now += step[n] * 4) {
                    const v128_t a = L(p + q), b = L(p + q + 1);
                    const i32 g0 = MAX(0, now + step[n]) >> 5, g1 = MAX(0, now + step[n] * 3) >> 5;
                    store_some(o + q, wasm_u8x16_add_sat(DIM, wasm_i64x2_make(g0 * 0x0101010101010101ll, g1 * 0x0101010101010101ll)), CL - x - q, end - x - q);
                }
            }
        }
    }
}
#undef F
#undef L

// Eight calls before the loop of the swarm. In the aurora turn stays inside the loop without the cost of a call.
static __attribute__((noinline)) float angle(float x) { return turn(x); }

// ---------- the swarm: thousands of glowing points between two shapes ----------
// Four points at once: the position in both shapes (-1..1), a random number, the displacement by the cursor and its velocity, colours.
typedef struct { v128_t ax, ay, az, bx, by, bz, seed, ox, oy, vx, vy, c[4]; } Dots;
#define F(v) wasm_f32x4_splat(v)
/**
 * The tiles touched by points. A point records only its own tile and whether it sticks out to the right (2), down (4) or diagonally (8); we spread
 * the rest at the end, once per tile.
 */
static void stamp(const u8 *own, u8 *mask, i32 cols) {
    const i32 n = cols * ((H + TH - 1) / TH);
    for (i32 i = 0; i < n; i++) {
        const i32 v = own[i];
        if (!v) continue;
        mask[i] = 1;
        if (v & 2) mask[i + 1] = 1;
        if (v & 4) mask[i + cols] = 1;
        if (v & 8) mask[i + cols + 1] = 1;
    }
}
/**
 * Everything that can be is computed four points at a time: also the number of the pixel, of the tile and of the cell in the grid of the glow. Only
 * the placing itself is done one by one. trail, under: the numbers of the pixels and what lay under them (for rub); own: the tiles touched by this
 * swarm, mask: the tiles to show.
 */
i32 swarm(Dots *p, i32 n, float cx, float cy, float size, float mixing, float spinA, float tiltA, float spinB, float tiltB, float t, float dt, float mx, float my, float reach, float dot, float gain, float hx0, float hy0, float hole, v128_t *halo, i32 hw, i32 hh, i32 x0, i32 y0, i32 x1, i32 y1, i32 cell, i32 *trail, v128_t *under, u8 *own, u8 *mask, i32 cols) {
    WAVES
    i32 drawn = 0; const i32 wide = dot > 1 ? 3 : 2;
    const v128_t ca = F(angle(spinA + .25f)), sa = F(angle(spinA)), pa = F(angle(tiltA + .25f)), qa = F(angle(tiltA)), cb = F(angle(spinB + .25f)), sb = F(angle(spinB)), pb = F(angle(tiltB + .25f)), qb = F(angle(tiltB));
    const v128_t pull = F(MIN(1.f, dt * 7) * 3), drag = F(MAX(0.f, 1 - dt * 5)), step = F(dt * 4), zero = hold(F(0)), one = hold(F(1)), half = hold(F(.5f)), CX = F(cx), CY = F(cy), SIZE = F(size * 2.6f);
    const v128_t L = F(x0 + 1), T = F(y0 + 1), R = F(x1 - 4), B = F(y1 - 3), HX = F(hx0), HY = F(hy0), HOLE = F(hole * hole), power = F(255 * 8 * dot);
    const v128_t c55 = hold(F(.55f)), c35 = hold(F(.35f)), c45 = hold(F(.45f)), c6 = hold(F(6)), c15 = hold(F(15)), c10 = hold(F(10)), c4 = hold(F(4)), c7 = hold(F(7)), c13 = hold(F(13)), c31 = hold(F(31)), c06 = hold(F(.6f)), c75 = hold(F(.75f)), c25 = hold(F(.25f)), c26 = hold(F(2.6f)), c006 = hold(F(.006f)), c28 = hold(F(.28f)), c256 = hold(F(256));
    const v128_t MIXING = F(mixing * 1.55f), t1 = F(t * .11f), t2 = F(t * .09f), t3 = F(t * .4f), GAIN = F(gain);
    const v128_t X0 = F((float)x0), Y0 = F((float)y0), INV = F(1.f / cell), GX = F((float)(hw - 2)), GY = F((float)(hh - 2)), HW = F((float)hw), WIDE = wasm_i32x4_splat(W), COLS = wasm_i32x4_splat(cols), rest = wasm_i32x4_splat(wide - 1), i255 = hold(wasm_i32x4_splat(255));
    const v128_t above = wasm_i32x4_splat(CT - 1), below = wasm_i32x4_splat(CB - wide + 1), full = hold(wasm_i16x8_splat(32767)), eighth = hold(wasm_i16x8_splat(4096));
    const i32 near = mx > x0 - 2 * reach && mx < x1 + 2 * reach && my > y0 - 2 * reach && my < y1 + 2 * reach;
    if (trail) __builtin_memset(own, 0, cols * ((H + TH - 1) / TH));
    if (hw < 2 || hh < 2) halo = 0;
    for (; n > 0; n -= 4, p++) {
        const v128_t seed = p->seed;
        v128_t e = wasm_f32x4_pmax(zero, wasm_f32x4_pmin(one, LESS(MIXING, MUL(seed, c55))));
        v128_t k = MUL(MUL(MUL(e, e), e), PLUS(MUL(e, LESS(MUL(e, c6), c15)), c10)), swirl = MUL(MUL(MUL(k, LESS(one, k)), c4), PLUS(c35, MUL(seed, half)));
        v128_t xa = PLUS(MUL(p->ax, ca), MUL(p->az, sa)), za = LESS(MUL(p->az, ca), MUL(p->ax, sa)), xb = PLUS(MUL(p->bx, cb), MUL(p->bz, sb)), zb = LESS(MUL(p->bz, cb), MUL(p->bx, sb));
        v128_t ya = LESS(MUL(p->ay, pa), MUL(za, qa)), yb = LESS(MUL(p->by, pb), MUL(zb, qb)); za = PLUS(MUL(za, pa), MUL(p->ay, qa)); zb = PLUS(MUL(zb, pb), MUL(p->by, qb));
        v128_t x = PLUS(xa, MUL(LESS(xb, xa), k)), y = PLUS(ya, MUL(LESS(yb, ya), k)), z = PLUS(za, MUL(LESS(zb, za), k));
        v128_t s1 = sine(PLUS(MUL(seed, c7), t1)), s2 = sine(LESS(MUL(seed, c13), t2)), loose = PLUS(c006, MUL(c28, swirl));
        x = PLUS(x, MUL(s1, loose)); y = PLUS(y, MUL(s2, loose)); z = PLUS(z, MUL(MUL(LESS(s1, s2), half), swirl));
        v128_t per = wasm_f32x4_div(SIZE, PLUS(c26, z)), sx = PLUS(CX, MUL(x, per)), sy = PLUS(CY, MUL(y, per));
        // Points behind the sphere they circle disappear.
        v128_t ux = LESS(sx, HX), uy = LESS(sy, HY), hidden = wasm_v128_and(wasm_f32x4_gt(z, zero), wasm_f32x4_lt(PLUS(MUL(ux, ux), MUL(uy, uy)), HOLE));
        if (dt > 0) {
            if (near) {
                v128_t hx = LESS(PLUS(sx, p->ox), F(mx)), hy = LESS(PLUS(sy, p->oy), F(my)), d2 = PLUS(MUL(hx, hx), MUL(hy, hy)), close = wasm_v128_andnot(wasm_f32x4_lt(d2, F(reach * reach)), hidden);
                if (wasm_v128_any_true(close)) {
                    v128_t d = PLUS(wasm_f32x4_sqrt(d2), F(.01f)), f = wasm_v128_and(close, wasm_f32x4_div(MUL(LESS(one, MUL(d, F(1 / reach))), F(reach * 9 * dt)), d));
                    p->vx = PLUS(p->vx, MUL(hx, f)); p->vy = PLUS(p->vy, MUL(hy, f));
                }
            }
            p->vx = MUL(LESS(p->vx, MUL(p->ox, pull)), drag); p->vy = MUL(LESS(p->vy, MUL(p->oy, pull)), drag);
            p->ox = PLUS(p->ox, MUL(p->vx, step)); p->oy = PLUS(p->oy, MUL(p->vy, step));
        }
        sx = PLUS(sx, p->ox); sy = PLUS(sy, p->oy);
        const i32 left = wasm_i32x4_bitmask(wasm_v128_andnot(wasm_v128_and(wasm_v128_and(wasm_f32x4_ge(sx, L), wasm_f32x4_ge(sy, T)), wasm_v128_and(wasm_f32x4_lt(sx, R), wasm_f32x4_lt(sy, B))), hidden));
        if (!left) continue;
        const v128_t shine = MUL(MUL(GAIN, PLUS(c45, MUL(c55, wasm_f32x4_pmax(zero, wasm_f32x4_pmin(one, LESS(half, MUL(z, c06))))))), PLUS(c75, MUL(c25, sine(PLUS(MUL(seed, c31), t3)))));
        const v128_t X = wasm_i32x4_trunc_sat_f32x4(MUL(sx, c256)), Y = wasm_i32x4_trunc_sat_f32x4(MUL(sy, c256)), ix = wasm_i32x4_shr(X, 8), iy = wasm_i32x4_shr(Y, 8);
        const i32 shown = left & wasm_i32x4_bitmask(wasm_v128_and(wasm_i32x4_gt(iy, above), wasm_i32x4_lt(iy, below))); // in the visible part
        const v128_t at = wasm_i32x4_add(wasm_i32x4_mul(iy, WIDE), ix), px = wasm_i32x4_shl(wasm_v128_and(X, i255), 4), py = wasm_i32x4_shl(wasm_v128_and(Y, i255), 4); // the pixel and the places in the table of shares
        v128_t tile = zero, code = zero;
        if (trail) {
            const v128_t tx = wasm_i32x4_shr(ix, 6), ty = wasm_i32x4_shr(iy, 4), right = wasm_i32x4_sub(wasm_i32x4_shr(wasm_i32x4_add(ix, rest), 6), tx), down = wasm_i32x4_sub(wasm_i32x4_shr(wasm_i32x4_add(iy, rest), 4), ty);
            tile = wasm_i32x4_add(wasm_i32x4_mul(ty, COLS), tx); code = wasm_v128_or(wasm_v128_or(wasm_i32x4_shl(right, 1), wasm_i32x4_shl(down, 2)), wasm_i32x4_shl(wasm_v128_and(down, right), 3));
        }
        v128_t node = zero, u = zero, v = zero;
        if (halo) {
            const v128_t gx = MUL(LESS(sx, X0), INV), gy = MUL(LESS(sy, Y0), INV), fx = wasm_f32x4_pmin(wasm_f32x4_floor(gx), GX), fy = wasm_f32x4_pmin(wasm_f32x4_floor(gy), GY);
            u = LESS(gx, fx); v = LESS(gy, fy); node = wasm_i32x4_trunc_sat_f32x4(PLUS(MUL(fy, HW), fx));
        }
        #define DOT(i) if (left & 1 << i) { \
            const v128_t c = MUL(p->c[i], ALL(shine, i)); \
            if (halo) { /* onto four nodes of the grid: the glow flows together with the point instead of jumping */ \
                v128_t *h = halo + wasm_i32x4_extract_lane(node, i); const v128_t U = ALL(u, i), lower = MUL(c, ALL(v, i)), upper = LESS(c, lower), r = MUL(upper, U), q = MUL(lower, U); \
                h[0] = PLUS(h[0], LESS(upper, r)); h[1] = PLUS(h[1], r); h[hw] = PLUS(h[hw], LESS(lower, q)); h[hw + 1] = PLUS(h[hw + 1], q); \
            } \
            if (shown & 1 << i) { \
                const i32 spot = wasm_i32x4_extract_lane(at, i); u32 *o = fb + spot; \
                if (trail) { trail[drawn] = spot; own[wasm_i32x4_extract_lane(tile, i)] |= 1 | wasm_i32x4_extract_lane(code, i); } \
                /*
                 * A point spread over neighbouring pixels: it flows instead of jumping. The numbers are 8.3, the shares in 1/32768, and the vertical
                 * ones eight times smaller, so the result is in 8 bits at once.
                 */ \
                v128_t q = wasm_i32x4_trunc_sat_f32x4(MUL(c, power)); q = wasm_i16x8_narrow_i32x4(q, q); \
                const v128_t sideways = *(const v128_t *)((const u8 *)share + wasm_i32x4_extract_lane(px, i)), rows = wasm_u16x8_shr(*(const v128_t *)((const u8 *)share + wasm_i32x4_extract_lane(py, i)), 3); \
                const v128_t up = wasm_i64x2_shuffle(rows, rows, 0, 0), low = wasm_i64x2_shuffle(rows, rows, 1, 1); \
                if (wide == 2) { \
                    const v128_t was = wasm_v128_load64_lane(o + W, wasm_v128_load64_zero(o), 1); \
                    q = Q15(q, sideways); q = wasm_u8x16_add_sat(was, wasm_u8x16_narrow_i16x8(Q15(q, up), Q15(q, low))); \
                    wasm_v128_store64_lane(o, q, 0); wasm_v128_store64_lane(o + W, q, 1); \
                    if (trail) under[drawn++] = was; \
                } else { \
                    const v128_t a = Q15(q, wasm_i64x2_shuffle(sideways, full, 0, 2)), b = Q15(q, wasm_i64x2_shuffle(sideways, zero, 1, 2)), w0 = wasm_v128_load(o), w1 = wasm_v128_load(o + W), w2 = wasm_v128_load(o + 2 * W); \
                    wasm_v128_store(o, wasm_u8x16_add_sat(w0, wasm_u8x16_narrow_i16x8(Q15(a, up), Q15(b, up)))); \
                    wasm_v128_store(o + W, wasm_u8x16_add_sat(w1, wasm_u8x16_narrow_i16x8(Q15(a, eighth), Q15(b, eighth)))); \
                    wasm_v128_store(o + 2 * W, wasm_u8x16_add_sat(w2, wasm_u8x16_narrow_i16x8(Q15(a, low), Q15(b, low)))); \
                    if (trail) { v128_t *z = under + drawn++ * 3; z[0] = w0; z[1] = w1; z[2] = w2; } \
                } \
            } }
        DOT(0) DOT(1) DOT(2) DOT(3)
    }
    if (trail) stamp(own, mask, cols);
    return drawn;
}
#undef F
/** Takes the points of the previous frame off, starting from the last: gives back the pixels that lay under them. */
void rub(const i32 *trail, const v128_t *under, i32 n, i32 wide, const u8 *own, u8 *mask, i32 cols) {
    const Screen screen = *SCREEN;
    stamp(own, mask, cols);
    while (n--) {
        u32 *o = screen.image + trail[n];
        if (wide == 2) { wasm_v128_store64_lane(o, under[n], 0); wasm_v128_store64_lane(o + screen.width, under[n], 1); }
        else for (i32 r = 0; r < 3; r++) wasm_v128_store(o + r * screen.width, under[n * 3 + r]);
    }
}

// ---------- the planet: a flat map wound onto a sphere ----------
/**
 * The planet turns around its axis, so every pixel of the circle always looks at the same row of the map, and the column shifts by the same amount
 * for all of them. That is why place (the number of the map's point without the rotation) is computed once, and the fraction of the rotation gives a
 * single, shared pair of weights. The map is twice as dense along both axes (dense), 3 bytes per point, and place already counts in bytes. A row is
 * one circumference (round points) plus the first point repeated. seams: [the smallest, the largest column of the map] in every row of a strip of 16
 * pixels, so the end of the map's row is checked once per strip, and pixel by pixel only in the one strip through which it is passing. light:
 * brightness 0..256, cover: opacity 0..256, rim: in every row [the start, the end of the circle, the start, the end of full opacity].
 */
static void slice(const Screen screen, const u8 *tex, const u32 *place, const i16 *seams, i32 round, const uint16_t *light, const uint16_t *cover, const i16 *rim, i32 size, i32 x, i32 y, i32 spin, i32 f, i32 alpha, i32 left, i32 right) {
    HELD
    const v128_t w = wasm_i16x8_splat(f << 7), solid = hold(wasm_i32x4_splat((i32)0xff000000)), top = hold(wasm_i16x8_splat(256));
    const i32 strips = (size + 15) >> 4, start = left & ~15; u32 near[16];
    const u8 *ahead = tex + spin * 3, *behind = ahead - round * 3;
    for (i32 j = MAX(0, screen.top - y); j < MIN(size, screen.bottom - y); j++) {
        const u32 *m = place + j * size; const i16 *seam = seams + (j * strips + (left >> 4)) * 2; const uint16_t *l = light + j * size; const i16 *r = rim + j * 4;
        u32 *o = screen.image + (y + j) * screen.width + x;
        const i32 a = MAX(left, r[0]), b = MIN(right, r[1]);
        i32 i = a;
        const u8 *from = ahead;
        if (seam[0] + spin >= round) from = behind;
        else if (seam[1] + spin >= round) { // the end of the map's row falls inside the strip
            for (i32 k = a; k < b; k++) near[k - start] = m[k] - (m[k] / 3 % (round + 1) + spin >= round ? round * 3 : 0);
            m = near - start;
        }
        #define BALL(k) { \
            v128_t p = wasm_v128_load64_lane(AT(1, k), wasm_v128_load64_zero(AT(0, k)), 1), q = wasm_v128_load64_lane(AT(3, k), wasm_v128_load64_zero(AT(2, k)), 1); \
            v128_t c = wasm_i32x4_shuffle(p, q, 0, 2, 4, 6), d = wasm_i32x4_shuffle(wasm_u64x2_shr(p, 24), wasm_u64x2_shr(q, 24), 0, 2, 4, 6); /* this point of the map and the next one; the highest byte holds rubbish that solid will cover */ \
            /* red with blue, and green separately: blending and light without unpacking */ \
            v128_t rb = LERP(RB(c), RB(d), w), ga = LERP(GA(c), GA(d), w); \
            v128_t s = wasm_v128_load64_zero(l + i); s = wasm_i16x8_shuffle(s, s, 0, 0, 1, 1, 2, 2, 3, 3); \
            rb = wasm_u16x8_shr(wasm_i16x8_mul(rb, s), 8); ga = wasm_v128_andnot(wasm_i16x8_mul(ga, s), heldL); \
            v128_t v = wasm_v128_or(wasm_v128_or(rb, ga), solid); \
            if (alpha < 256 || i < r[2] || i + 4 > r[3]) { /* the edge of the circle */ \
                v128_t e = wasm_v128_load64_zero(cover + j * size + i); e = wasm_u16x8_shr(wasm_i16x8_mul(e, wasm_i16x8_splat(alpha - (alpha >> 8))), 8); e = wasm_i16x8_shuffle(e, e, 0, 0, 1, 1, 2, 2, 3, 3); \
                e = wasm_i16x8_add(e, wasm_u16x8_shr(e, 7)); /* 255 -> 256: full opacity */ \
                v128_t was = k == 4 ? wasm_v128_load(o + i) : load_part(o + i, k), g = wasm_i16x8_sub(top, e); \
                v = wasm_v128_or(wasm_v128_or(wasm_u16x8_shr(FADE(RB(v), RB(was)), 8), wasm_v128_andnot(FADE(GA(v), GA(was)), heldL)), solid); \
            } \
            if (k == 4) wasm_v128_store(o + i, v); else store_part(o + i, v, k); }
        #define AT(q, k) (from + m[i + ((q) < (k) ? (q) : 0)])
        #define FADE(p_, q_) wasm_i16x8_add(wasm_i16x8_mul(p_, e), wasm_i16x8_mul(q_, g))
        for (; i + 4 <= b; i += 4) BALL(4)
        if (i < b) { const i32 rest = b - i; BALL(rest) }
    }
}
/**
 * Strips of 16 pixels: with a tilted axis, neighbouring pixels of a row lie in different rows of the map, so a whole row of the sphere would push out
 * of the cache what the next one needs. In a narrow strip the same parts of the map serve many rows.
 */
void globe(const u8 *tex, const u32 *place, const i16 *seams, i32 round, const uint16_t *light, const uint16_t *cover, const i16 *rim, i32 size, i32 x, i32 y, i32 spin, i32 f, i32 alpha) {
    const Screen screen = *SCREEN;
    const i32 a = MAX(0, screen.left - x), b = MIN(size, screen.right - x);
    for (i32 k = a & ~15; k < b; k += 16) slice(screen, tex, place, seams, round, light, cover, rim, size, x, y, spin, f, alpha, MAX(a, k), MIN(b, k + 16));
}
/** The planet's map, twice as dense along both axes. Once per scene. out: (2h-1) rows of wide = 2w + 1 points, 3 bytes each (and one spare byte). */
void dense(const u32 *in, i32 w, i32 h, u8 *out) {
    const i32 wide = 2 * w + 1;
    #define MEAN(a, b) wasm_u8x16_avgr(wasm_v128_load32_zero(a), wasm_v128_load32_zero(b))
    for (i32 y = 0; y < 2 * h - 1; y++) for (i32 x = 0; x < wide; x++) {
        const i32 i = (x >> 1) % w, k = ((x + 1) >> 1) % w; const u32 *a = in + (y >> 1) * w, *b = in + ((y + 1) >> 1) * w;
        wasm_v128_store32_lane(out + (y * wide + x) * 3, wasm_u8x16_avgr(MEAN(a + i, b + k), MEAN(a + k, b + i)), 0);
    }
}

// ---------- relief: a picture with bumps, lit by a moving light ----------
/** Normals from a map of heights (0..1): in every row first w values of nx, then ny, then nz, each in 1/127. */
void normals(const float *height, i32 w, i32 h, float steep, int8_t *out, i32 from, i32 to) { // only rows from..to-1, the rest is their neighbourhood
    for (i32 y = from; y < to; y++, out += w * 3) for (i32 x = 0; x < w; x++) {
        const float *p = height + y * w;
        float l = p[MAX(x - 1, 0)], r = p[MIN(x + 1, w - 1)], u = height[MAX(y - 1, 0) * w + x], d = height[MIN(y + 1, h - 1) * w + x];
        float nx = (l - r) * steep, ny = (u - d) * steep, k = 127 / __builtin_sqrtf(nx * nx + ny * ny + 1);
        out[x] = (int8_t)__builtin_rintf(nx * k); out[w + x] = (int8_t)__builtin_rintf(ny * k); out[2 * w + x] = (int8_t)__builtin_rintf(k);
    }
}
// The light at a flat point: [diffuse + 2.2 of the gloss, the gloss alone], plus its direction and reach.
typedef struct { float lit, spec, ux, uy, uz, near; } Glow;
static inline Glow glow(float dx, float dy, float lz, float reach, float gloss) {
    float d2 = dx * dx + dy * dy, inv = 1 / __builtin_sqrtf(d2 + lz * lz), dot = lz * inv, near = 1 / (1 + d2 / (reach * reach));
    float sp = dot * dot; sp *= sp; sp *= sp; sp *= sp; sp *= near * gloss;
    return (Glow){ dot * near + sp * 2.2f, sp, dx * inv, dy * inv, dot, near };
}
/**
 * What has changed since the last frame: acc receives by how many levels of brightness at most each tile may have changed. shade: [brightness, tilt]
 * of a tile; brightness 0 = nothing here, tilt 0 = flat, 1..127 = the most tilted normal (1/127). nodes: the light in the corners of the tiles in the
 * previous frame.
 */
void sweep(const u8 *shade, Glow *nodes, i32 cols, i32 rows, float lx, float ly, float lz, const float *color, float gloss, float reach, float *acc, float limit, u8 *mask) {
    const float top = MAX(color[0], MAX(color[1], color[2]));
    for (i32 r = 0; r <= rows; r++) for (i32 c = 0; c <= cols; c++) { // the change in a corner replaces the previous light in the array while the tiles are being computed
        Glow *n = nodes + r * (cols + 1) + c, now = glow(c * TW - lx, r * TH - ly, lz, reach, gloss), *was = n + (rows + 1) * (cols + 1);
        *was = (Glow){ __builtin_fabsf(now.lit - n->lit), __builtin_fabsf(now.spec - n->spec), now.ux - n->ux, now.uy - n->uy, now.uz - n->uz, __builtin_fabsf(now.near - n->near) };
        *n = now;
    }
    const Glow *light = nodes, *moved = nodes + (rows + 1) * (cols + 1);
    for (i32 r = 0; r < rows; r++) for (i32 c = 0; c < cols; c++) {
        const i32 at = r * cols + c, k = shade[at * 2], tilt = shade[at * 2 + 1];
        if (!k) continue;
        const i32 corner[4] = { r * (cols + 1) + c, r * (cols + 1) + c + 1, (r + 1) * (cols + 1) + c, (r + 1) * (cols + 1) + c + 1 };
        float lit = 0, spec = 0, turned = 0, near = 0, dimmed = 0, high = -1;
        for (i32 q = 0; q < 4; q++) {
            const Glow *m = moved + corner[q], *l = light + corner[q];
            lit = MAX(lit, m->lit); spec = MAX(spec, m->spec); near = MAX(near, l->near); dimmed = MAX(dimmed, m->near); high = MAX(high, l->uz);
            turned = MAX(turned, m->ux * m->ux + m->uy * m->uy + m->uz * m->uz);
        }
        if (tilt) {
            // A bump: the diffuse light changes at most by as much as its direction has turned. The gloss shows only where some normal is able to
            // reflect the light upwards; the cosine of the angle it lacks, to the 16th power.
            const float turn_ = __builtin_sqrtf(turned), tz = __builtin_sqrtf(MAX(0.f, 1 - (tilt / 127.f) * (tilt / 127.f)));
            const float half = __builtin_sqrtf((1 + high) / 2), side = __builtin_sqrtf(MAX(0.f, (1 - high) / 2)); // half of the angle between the light and the vertical
            float miss = half >= tz ? 1 : tz * half + tilt / 127.f * side; // cos(half of the angle - the largest tilt)
            miss = MAX(0.f, 2 * miss * miss - 1); // a reflection turns twice as fast
            float peak = miss * miss; peak *= peak; peak *= peak; peak *= peak;
            lit = near * turn_ + dimmed + 2.2f * (spec = gloss * (near * MIN(1.f, 12 * turn_) * peak + dimmed * peak));
        }
        if ((acc[at] += (lit * k + spec * 26) * top) > limit) mask[at] = 1;
    }
}
/**
 * A map of the picture's 16×16 fields: [the brightest channel (0 = empty), the largest tilt; 0 = flat and full], and in full: whether nothing shows
 * through from under it. Once per scene.
 */
void survey(const u32 *src, const int8_t *normal, i32 w, i32 h, u8 *cells, u8 *full) {
    for (i32 y = 0; y < h; y += 16) for (i32 x = 0; x < w; x += 16) {
        i32 any = 0, bent = 0, solid = 1, top = 0;
        for (i32 j = y; j < MIN(h, y + 16); j++) for (i32 i = x; i < MIN(w, x + 16); i++) {
            u32 p = src[j * w + i]; const int8_t *n = normal + j * w * 3 + i; any |= p >> 24; if (p >> 24 != 255) solid = 0;
            bent = MAX(bent, n[0] * n[0] + n[w] * n[w]);
            top = MAX(top, (i32)MAX(p & 255, MAX(p >> 8 & 255, p >> 16 & 255)));
        }
        bent = MIN(127, (i32)__builtin_ceilf(__builtin_sqrtf(bent)));
        *cells++ = any ? MAX(1, top) : 0;
        *cells++ = solid && x + 16 <= w ? bent : MAX(1, bent);
        *full++ = solid;
    }
}
/**
 * The light at nodes every 8 pixels, for row y: [direction x, y, z, reach] in 1/32767, followed by the differences to the next node.
 */
static void beam(v128_t *out, i32 from, i32 to, i32 x0, float y, float lx, float ly, float lz, float reach) {
    #define F(v) wasm_f32x4_splat(v)
    const v128_t one = F(1), full = F(32767), LZ = F(lz), LZ2 = F(lz * lz), R = F(1 / (reach * reach)), DY = F(ly - y), dy2 = wasm_f32x4_mul(DY, DY), hop = wasm_f32x4_const(0, 8, 16, 24);
    for (i32 g = from & ~3; g <= to; g += 4) {
        const v128_t dx = wasm_f32x4_sub(F(lx - (x0 + g * 8)), hop), d2 = wasm_f32x4_add(wasm_f32x4_mul(dx, dx), dy2);
        const v128_t inv = wasm_f32x4_div(full, wasm_f32x4_sqrt(wasm_f32x4_add(d2, LZ2))), near = wasm_f32x4_div(full, wasm_f32x4_add(one, wasm_f32x4_mul(d2, R)));
        #define WHOLE(v) wasm_i32x4_trunc_sat_f32x4(v)
        const v128_t xy = wasm_i16x8_narrow_i32x4(WHOLE(wasm_f32x4_mul(dx, inv)), WHOLE(wasm_f32x4_mul(DY, inv))), zn = wasm_i16x8_narrow_i32x4(WHOLE(wasm_f32x4_mul(LZ, inv)), WHOLE(near));
        const v128_t xz = wasm_i16x8_shuffle(xy, zn, 0, 8, 1, 9, 2, 10, 3, 11), yn = wasm_i16x8_shuffle(xy, zn, 4, 12, 5, 13, 6, 14, 7, 15), a = wasm_i16x8_shuffle(xz, yn, 0, 8, 1, 9, 2, 10, 3, 11), b = wasm_i16x8_shuffle(xz, yn, 4, 12, 5, 13, 6, 14, 7, 15);
        wasm_v128_store64_lane(out + g, a, 0); wasm_v128_store64_lane(out + g + 1, a, 1); wasm_v128_store64_lane(out + g + 2, b, 0); wasm_v128_store64_lane(out + g + 3, b, 1);
    }
    for (i32 g = from; g < to; g++) { const v128_t v = wasm_v128_load64_zero(out + g); wasm_v128_store(out + g, wasm_i64x2_shuffle(v, wasm_i16x8_sub(wasm_v128_load64_zero(out + g + 1), v), 0, 2)); }
    #undef F
}
/**
 * lx, ly: the light in image pixels, lz: its height; color: the colour of the light. ray: a buffer of 2 × (w/8 + 10) vectors. The direction and the
 * reach of the light change gently, so we compute them every 8 pixels along both axes, with straight lines between them. The rest is eight pixels at
 * once on 16-bit numbers, without divisions and square roots.
 */
void relief(const u32 *src, const int8_t *normal, const u8 *cells, i32 w, i32 h, i32 x0, i32 y0, float lx, float ly, float lz, const float *color, float ambient, float gloss, float reach, i32 alpha, v128_t *ray) {
    const Screen screen = *SCREEN;
    const i32 span = (w + 15) >> 4, a = MAX(0, screen.left - x0), b = MIN(w, screen.right - x0), stride = (w >> 3) + 10;
    if (a >= b) return;
    #define S(v) wasm_i16x8_splat((i16)(v))
    #define Q(p, q) Q15(p, q)
    HELD
    const v128_t G = S(32767 * MIN(1.f, gloss)), zero = hold(S(0)), max = hold(S(255)), al = S(alpha << 7), ramp = hold(wasm_i16x8_const(0, 4096, 8192, 12288, 16384, 20480, 24576, 28672)), n258 = hold(S(258)), glint = hold(S(17000)), low = hold(wasm_i32x4_splat(255));
    const v128_t amb = S(ambient * 4096), dr = S(color[0] * 4096), dg = S(color[1] * 4096), db = S(color[2] * 4096), sr = S(color[0] * 9011), sg = S(color[1] * 9011), sb = S(color[2] * 9011), hr = S(color[0] * 416), hg = S(color[1] * 416), hb = S(color[2] * 416);
    v128_t *upper = ray, *lower = ray + stride; i32 node = -1; // the nodes above the row and below it
    for (i32 j = MAX(0, screen.top - y0); j < MIN(h, screen.bottom - y0); j++) {
        const u8 *cell = cells + (j >> 4) * span * 2;
        u32 *base = screen.image + (y0 + j) * screen.width + x0;
        const int8_t *nx = normal + j * w * 3, *ny = nx + w, *nz = ny + w;
        // Rounding with the Bayer pattern: a gentle light does not form bands, nor steps at the borders of tiles.
        const u8 *d = bayer + (j & 7) * 8; const v128_t grain = hold(wasm_i16x8_shr(wasm_u16x8_load8x8(d), 2));
        if (j >> 3 != node) {
            const i32 from = a >> 3, to = ((b - 1) >> 3) + 1, next = node >= 0;
            node = j >> 3;
            if (next) { v128_t *q = upper; upper = lower; lower = q; } else beam(upper, from, to, x0, y0 + node * 8, lx, ly, lz, reach);
            beam(lower, from, to, x0, y0 + node * 8 + 8, lx, ly, lz, reach);
        }
        const v128_t down = wasm_i16x8_splat((j & 7) << 12);
        for (i32 g = a >> 3; g << 3 < b; g++) {
            const i32 i = g << 3, room = MIN(8, w - i), bright = cell[(g >> 1) * 2], tilt = cell[(g >> 1) * 2 + 1];
            if (!bright) continue;
            const u32 *s = src + j * w + i;
            v128_t p0, p1;
            if (room == 8) { p0 = wasm_v128_load(s); p1 = wasm_v128_load(s + 4); }
            else { p0 = room >= 4 ? wasm_v128_load(s) : load_part(s, room); p1 = room > 4 ? load_part(s + 4, room - 4) : zero; } // the picture ends in the middle of a group of eight
            if (tilt && !wasm_v128_any_true(wasm_v128_or(p0, p1))) continue;
            const v128_t beams = LERP(wasm_v128_load(upper + g), wasm_v128_load(lower + g), down);
            #define EACH(v, i) wasm_i16x8_shuffle(v, v, i, i, i, i, i, i, i, i)
            #define RAMP(i) wasm_i16x8_add(EACH(beams, i), Q(EACH(beams, i + 4), ramp))
            const v128_t lz_ = RAMP(2), near = RAMP(3);
            v128_t dot = lz_, spec = lz_;
            if (tilt) {
                #define UNIT(p) wasm_i16x8_mul(wasm_i16x8_load8x8(p + i), n258)
                const v128_t z = UNIT(nz);
                dot = wasm_i16x8_max(zero, wasm_i16x8_add_sat(wasm_i16x8_add_sat(Q(UNIT(nx), RAMP(0)), Q(UNIT(ny), RAMP(1))), Q(z, lz_)));
                spec = wasm_i16x8_max(zero, wasm_i16x8_sub_sat(Q(dot, z), wasm_i16x8_shr(lz_, 1))); spec = wasm_i16x8_add_sat(spec, spec); // the reflected ray along the z axis; we double it at the end, because 2·x does not fit into 16 bits
            }
            const v128_t lit = Q(dot, near);
            #define RED wasm_i16x8_narrow_i32x4(wasm_v128_and(p0, low), wasm_v128_and(p1, low))
            #define GREEN wasm_i16x8_narrow_i32x4(wasm_v128_and(wasm_u32x4_shr(p0, 8), low), wasm_v128_and(wasm_u32x4_shr(p1, 8), low))
            #define BLUE wasm_i16x8_narrow_i32x4(wasm_v128_and(wasm_u32x4_shr(p0, 16), low), wasm_v128_and(wasm_u32x4_shr(p1, 16), low))
            // pixel << 7 times brightness (1 = 4096) gives pixel << 4; after adding the gloss we return to 8 bits
            #define DONE(v) wasm_i16x8_shr(wasm_i16x8_add_sat(v, grain), 4)
            v128_t r, gr, bl;
            if (wasm_v128_any_true(wasm_i16x8_gt(spec, glint))) { // the gloss: a sixteenth power, so outside a narrow band it is zero
                spec = Q(spec, spec); spec = Q(spec, spec); spec = Q(spec, spec); spec = Q(spec, spec); spec = Q(Q(spec, near), G);
                #define SHADE(px, d, s_, h) DONE(wasm_i16x8_add_sat(Q(wasm_i16x8_shl(px, 7), wasm_i16x8_add_sat(amb, wasm_i16x8_add_sat(Q(lit, d), Q(spec, s_)))), Q(spec, h)))
                r = SHADE(RED, dr, sr, hr); gr = SHADE(GREEN, dg, sg, hg); bl = SHADE(BLUE, db, sb, hb);
            } else {
                #define DULL(px, d) DONE(Q(wasm_i16x8_shl(px, 7), wasm_i16x8_add_sat(amb, Q(lit, d))))
                r = DULL(RED, dr); gr = DULL(GREEN, dg); bl = DULL(BLUE, db);
            }
            const v128_t cover = wasm_i16x8_narrow_i32x4(wasm_u32x4_shr(p0, 24), wasm_u32x4_shr(p1, 24));
            // a colour cannot exceed the opacity (premultiplied)
            const v128_t rg = wasm_v128_or(wasm_i16x8_min(r, cover), wasm_i16x8_shl(wasm_i16x8_min(gr, cover), 8)), ba = wasm_v128_or(wasm_i16x8_min(bl, cover), wasm_i16x8_shl(cover, 8));
            v128_t o0 = wasm_i16x8_shuffle(rg, ba, 0, 8, 1, 9, 2, 10, 3, 11), o1 = wasm_i16x8_shuffle(rg, ba, 4, 12, 5, 13, 6, 14, 7, 15);
            if (alpha < 256) { o0 = scale(o0, al); o1 = scale(o1, al); }
            u32 *o = base + i;
            const i32 from = a - i, to = MIN(room, b - i);
            if (tilt || alpha < 256) { // a full background needs no blending
                if (!wasm_i16x8_all_true(wasm_i16x8_eq(cover, max)) || alpha < 256) { if (to > 0 && from < 4) o0 = over(o0, wasm_v128_load(o)); if (to > 4) o1 = over(o1, wasm_v128_load(o + 4)); }
            }
            if (from <= 0 && to >= 8) { wasm_v128_store(o, o0); wasm_v128_store(o + 4, o1); }
            else { if (to > 0) store_some(o, o0, from, to); if (to > 4) store_some(o + 4, o1, from - 4, to - 4); }
        }
    }
    #undef S
    #undef Q
}

// ---------- the snowflake: a crystal that grows cell by cell ----------
/*
 * A simplified model of Gravner and Griffeath, in whole numbers, on a hexagonal grid. Vapour spreads: every cell becomes the mean of its six
 * neighbours and of itself counted twice, and ice throws it back. A cell beside ice gathers its vapour as mass. When there is enough of it, the cell
 * freezes, and with more ice around less is enough; otherwise a part of the mass melts back into vapour. Nothing here is random, and the rounding
 * takes turns, so the same step always gives the same crystal and the symmetry is exact.
 *
 * That is why one twelfth is enough: the cells 0 <= y <= x counted from the centre. The others are its turns and reflections. The colour of a cell is
 * computed when it freezes, when ice comes to its neighbours, and a few times while it cools down; after that nobody touches it.
 */
#define L(p) wasm_v128_load(p)
#define F(v) wasm_f32x4_splat(v)
#define SUM wasm_i16x8_add
#define EVERY(v) wasm_i16x8_splat((i16)(v))
#define ICE 8192   // the vapour never has more than 1023
#define LINE 544   // a row of the wedge; eight cells to spare on the left
#define CELLS (LINE * 260)
#define CELL(x, y) ((y) * LINE + 8 + (x))
#define MOST 24000 // the largest crystal has 22,389 cells of ice in its wedge
#define ARM 462    // and its arms have 460 cells
#define SPAN (2 * ARM + 2)
#define AGES 6
/** Everything a crystal needs. JS gives the place, see flake(), and never looks inside. */
typedef struct {
    u32 look[SPAN * SPAN];     // the colours of the whole crystal, 0 = no ice
    v128_t limit, melt;        // for 0, 1, 2, 3 and more neighbours of ice: the mass that freezes, and the part of it that melts
    i32 rho, steps, count;     // the vapour at the start; steps made; cells of ice in list
    i32 done, lit, tail[AGES]; // how much of the list has its colours, how much shines, and how much has passed each stage of cooling
    i32 reach[260];            // the last cell in every row where the vapour is no longer the same as at the start
    uint16_t wet[2][CELLS], mass[CELLS]; // vapour or ICE, in turns; the mass gathered beside ice, which stays when it freezes
    uint16_t born[CELLS], tall[CELLS];   // in which step the cell froze (0 = it has not); how high it stands
    u8 note[CELLS];
    i32 list[MOST], work[2][MOST];       // the ice in the order of freezing
} Flake;
i32 flake(void) { return sizeof(Flake); }
/** A single frozen cell in even vapour. t1, t2, t3: how much mass freezes beside one, two and three cells of ice; beside more it freezes at once. */
void plant(Flake *f, i32 rho, i32 t1, i32 t2, i32 t3, i32 mu) {
    __builtin_memset(f, 0, sizeof(Flake));
    f->limit = wasm_i16x8_make(32767, t1, t2, t3, 0, 0, 0, 0);
    f->melt = wasm_i16x8_make(32767, mu, mu, mu, mu, mu, mu, mu);
    f->rho = rho;
    for (i32 i = 0; i < CELLS; i++) f->wet[0][i] = f->wet[1][i] = rho;
    for (i32 y = 1; y < 260; y++) f->reach[y] = -1;
    f->wet[0][CELL(0, 0)] = ICE; f->mass[CELL(0, 0)] = t3;
}
/** One step of a row, eight cells at a time. up: the row above. */
static void step_row(const Flake *f, const uint16_t *p, const uint16_t *up, const uint16_t *end, uint16_t *out, uint16_t *mass, v128_t round) {
    for (; p < end; p += 8, up += 8, out += 8, mass += 8) {
        const v128_t here = L(p);
        // Ice counts as 8192, so the thirteenth bit upwards counts the neighbours that are ice. Seven of them would give 65536: we stop a little below.
        const v128_t sum = wasm_u16x8_add_sat(SUM(SUM(here, L(p + 1)), SUM(L(p + LINE - 1), L(p + LINE))), SUM(SUM(here, L(p - 1)), SUM(L(up), L(up + 1))));
        if (!wasm_v128_any_true(wasm_v128_and(sum, EVERY(0xE000)))) { wasm_v128_store(out, wasm_u16x8_shr(SUM(sum, round), 3)); continue; }
        const v128_t frozen = wasm_i16x8_eq(here, EVERY(ICE)), near = wasm_u16x8_shr(sum, 13), pick = SUM(wasm_i16x8_mul(near, EVERY(0x0202)), EVERY(0x0100));
        const v128_t vapour = wasm_u16x8_shr(SUM(SUM(wasm_v128_and(sum, EVERY(8191)), round), wasm_i16x8_mul(here, near)), 3);
        const v128_t all = SUM(L(mass), wasm_v128_andnot(vapour, frozen));
        const v128_t solid = wasm_v128_or(wasm_i16x8_ge(all, wasm_i8x16_swizzle(f->limit, pick)), frozen);
        const v128_t thaw = wasm_v128_andnot(Q15(all, wasm_i8x16_swizzle(f->melt, pick)), solid);
        wasm_v128_store(mass, wasm_i16x8_sub(all, thaw));
        wasm_v128_store(out, wasm_v128_bitselect(EVERY(ICE), thaw, solid));
    }
}
/** Grows up to the given step, a multiple of eight, and lists the new ice. Returns the number of its cells. */
i32 grow(Flake *f, i32 goal) {
    static const u8 rounds[8] = { 0, 4, 2, 6, 1, 5, 3, 7 };
    while (f->steps < goal) {
        for (i32 s = 0; s < 8; s++) {
            const uint16_t *a = f->wet[s & 1]; uint16_t *b = f->wet[~s & 1];
            for (i32 y = 0, above = -1, to = 0; y < 256 && to >= y - 1; y++) {
                const i32 was = f->reach[y];
                uint16_t *o = b + CELL(0, y);
                to = MAX(MAX(above, was), f->reach[y + 1]) + 1; above = was;
                if (to >= y) { // the row above the axis of an arm is a reflection of the one below it
                    step_row(f, a + CELL(y, y), a + (y ? CELL(y, y - 1) : CELL(-1, 1)), a + CELL(to, y) + 1, o + y, f->mass + CELL(y, y), EVERY(rounds[s]));
                    while (to > was && o[to] == f->rho) to--;
                    f->reach[y] = to;
                }
                // A reflection in the diagonal: two cells to the left of the wedge.
                if (y > 0) o[y - 1] = o[y - LINE];
                if (y > 1) o[y - 2] = o[y - 2 * LINE];
            }
        }
        f->steps += 8;
        for (i32 y = 0; f->reach[y] >= y; y++) for (i32 x = y; x <= f->reach[y]; x += 8) {
            const i32 c = CELL(x, y);
            u32 bits = wasm_i16x8_bitmask(wasm_v128_and(wasm_i16x8_eq(L(f->wet[0] + c), EVERY(ICE)), wasm_i16x8_eq(L(f->born + c), EVERY(0))));
            for (; bits; bits &= bits - 1) { const i32 q = c + __builtin_ctz(bits); f->born[q] = f->steps; f->list[f->count++] = q; }
        }
    }
    return f->count;
}
// The twelve images of the wedge: cell (x, y) lands in (x·a + y·b, x·c + y·d). On the image the rows lie √3/2 apart, each half a cell further right.
static const signed char twelve[12][4] = { { 1, 0, 0, 1 }, { 0, -1, 1, 1 }, { -1, -1, 1, 0 }, { -1, 0, 0, -1 }, { 0, 1, -1, -1 }, { 1, 1, -1, 0 }, { 0, 1, 1, 0 }, { -1, 0, 1, 1 }, { -1, -1, 0, 1 }, { 0, -1, -1, 0 }, { 1, 0, -1, -1 }, { 1, 1, 0, -1 } };
#define ROW_APART .8660254f
#define IMAGES(t, x, y, u, v) for (i32 t = 0, u, v; t < 12 && (u = (x) * twelve[t][0] + (y) * twelve[t][1], v = (x) * twelve[t][2] + (y) * twelve[t][3], 1); t++)
#define SPOT_OF(c) const i32 y = (c) / LINE, x = (c) % LINE - 8;
/** The six neighbours of a cell and the twelve one further, after the cell itself. A cell outside the wedge is found by its image inside. */
static const signed char around[19][2] = { { 0, 0 }, { 1, 0 }, { 0, 1 }, { -1, 1 }, { -1, 0 }, { 0, -1 }, { 1, -1 }, { 2, 0 }, { 1, 1 }, { 0, 2 }, { -1, 2 }, { -2, 2 }, { -2, 1 }, { -2, 0 }, { -1, -1 }, { 0, -2 }, { 1, -2 }, { 2, -2 }, { 2, -1 } };
static __attribute__((noinline)) i32 beside(i32 x, i32 y, i32 k) {
    x += around[k][0]; y += around[k][1];
    if (y < 0 || y > x) { // of the three coordinates that add up to zero the largest one goes, and the others tell the place
        const i32 a = x < 0 ? -x : x, b = y < 0 ? -y : y, c = x + y < 0 ? -x - y : x + y, low = MIN(a, MIN(b, c));
        x = MAX(a, MAX(b, c)) - low; y = low;
        if (y > x) { const i32 t = x; x = y; y = t; }
    }
    return CELL(x, y);
}
/** Fresh ice shines and cools down: at these ages, in steps, it has only so much of the light left. */
static const i32 ages[AGES] = { 48, 120, 220, 360, 540, 780 };
static const float heat[AGES + 1] = { .8f, .56f, .38f, .25f, .14f, .06f, 0 };
/**
 * Colours the cells that look different than in the previous call: new ice, its neighbours and whatever has just cooled. tones: shades colours, from
 * the oldest ice to the newest, within so many steps. stale: marks the 16×16 fields of the bitmap that they touch; there the crystal has its middle in
 * (cx, cy) and scale pixels per cell.
 */
void colour(Flake *f, i32 now, i32 total, const float *tones, i32 shades, float cx, float cy, float scale, u8 *stale, i32 across) {
    i32 *high = f->work[0], *paint = f->work[1], h = 0, n = 0;
    // The height depends on neighbours up to two cells away, and the light on the heights of the nearest.
    for (; f->done < f->count; f->done++) {
        SPOT_OF(f->list[f->done])
        for (i32 k = 0; k < 19; k++) { const i32 c = beside(x, y, k); if (f->born[c] && !(f->note[c] & 1)) { f->note[c] |= 1; high[h++] = c; } }
    }
    #define REPAINT(c) if (!(f->note[c] & 2)) { f->note[c] |= 2; paint[n++] = c; }
    for (i32 i = 0; i < h; i++) {
        const i32 c = high[i]; SPOT_OF(c)
        i32 ice = 0;
        for (i32 k = 1; k < 19; k++) if (f->born[beside(x, y, k)]) ice += k < 7 ? 2 : 1;
        // A bevel at the edge, and fine veins where more mass has gathered.
        f->tall[c] = 1000 + 5200 * ice / 24 + 2600 * MIN(1.f, MAX(0.f, (f->mass[c] - 1200) / 1125.f));
        for (i32 k = 0; k < 7; k++) { const i32 q = beside(x, y, k); if (f->born[q]) REPAINT(q) }
        f->note[c] &= ~1;
    }
    for (i32 k = 0; k < AGES; k++) for (; f->tail[k] < f->count && f->born[f->list[f->tail[k]]] + ages[k] <= now; f->tail[k]++) { const i32 c = f->list[f->tail[k]]; REPAINT(c) }
    float lean[12][4]; // how each image turns a slope
    for (i32 t = 0; t < 12; t++) {
        const signed char *m = twelve[t]; const float a = m[0] + .5f * m[2], c = ROW_APART * m[2];
        lean[t][0] = a; lean[t][1] = (m[1] + .5f * m[3] - .5f * a) / ROW_APART; lean[t][2] = c; lean[t][3] = (ROW_APART * m[3] - .5f * c) / ROW_APART;
    }
    const v128_t one = hold(F(1)), sky = hold(wasm_f32x4_const(.24f, .34f, .5f, 1)), key = hold(wasm_f32x4_const(.1936f, .2112f, .22f, 0)), rim = hold(wasm_f32x4_const(.187f, .165f, .5225f, 0));
    for (i32 i = 0; i < n; i++) {
        const i32 c = paint[i], born = f->born[c]; SPOT_OF(c)
        f->note[c] = 0;
        // Older ice stands higher, so every branch has a ridge along the line it grew from.
        #define RISE(k) ({ const i32 q = beside(x, y, k); f->born[q] ? f->tall[q] + (born - f->born[q]) * 5.5f : 0.f; })
        const float p = RISE(1) - RISE(4), q = RISE(2) - RISE(5), r = RISE(3) - RISE(6);
        const float dx = (p + (q - r) * .5f) / 3000, dy = (q + r) * (ROW_APART / 3000), flat = 1 / __builtin_sqrtf(1 + dx * dx + dy * dy);
        i32 stage = 0; while (stage < AGES && born + ages[stage] <= now) stage++;
        const float place = (float)born / total * (shades - 1); const i32 tone = MIN(shades - 2, (i32)place);
        const v128_t base = PLUS(wasm_v128_load(tones + tone * 4), MUL(LESS(wasm_v128_load(tones + tone * 4 + 4), wasm_v128_load(tones + tone * 4)), F(place - tone))), hot = F(heat[stage]);
        IMAGES(t, x, y, u, v) {
            const float nx = -(lean[t][0] * dx + lean[t][1] * dy) * flat, ny = -(lean[t][2] * dx + lean[t][3] * dy) * flat;
            // One light from the upper left, with a glint, and a violet one from the lower right.
            const float a = MAX(0.f, nx * -.507f + ny * -.6453f + flat * .5715f), b = MAX(0.f, nx * .7675f + ny * .5628f + flat * .307f);
            float g = a * a; g *= g; g *= g; g *= g;
            v128_t light = PLUS(PLUS(MUL(base, PLUS(sky, F(.95f * a))), MUL(key, F(a * a))), PLUS(MUL(rim, F(b * b)), F(.85f * g)));
            light = PLUS(light, MUL(LESS(one, light), hot));
            v128_t px = wasm_i32x4_trunc_sat_f32x4(PLUS(MUL(wasm_f32x4_max(F(0), wasm_f32x4_min(one, light)), F(255)), F(.5f)));
            px = wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(px, px), px);
            f->look[(ARM + v) * SPAN + ARM + u] = (u32)wasm_i32x4_extract_lane(px, 0) | 0xff000000;
            const float sx = cx + (u + v * .5f) * scale, sy = cy + v * ROW_APART * scale;
            // It reaches as far as its neighbours.
            for (i32 j = (i32)(sy - scale) >> 4; j <= (i32)(sy + scale) >> 4; j++) for (i32 k = (i32)(sx - scale) >> 4; k <= (i32)(sx + scale) >> 4; k++) stale[j * across + k] = 1;
        }
    }
}
/**
 * Paints the stale fields of the bitmap, a w × h one with a transparent margin of 1 px. fine × fine samples in every pixel, each a mix of the three
 * nearest cells, so the edges are smooth however small or large the cells are; with large ones crisp makes them about a pixel wide. mask: marks the
 * tiles of the image under them, when the bitmap stands at X, Y (1/256 of a pixel). Returns how many fields have something for the first time.
 */
i32 etch(const Flake *f, u32 *bitmap, i32 w, i32 h, float cx, float cy, float scale, i32 fine, float crisp, u8 *stale, u8 *held, u8 *mask, i32 cols, i32 rows, i32 X, i32 Y) {
    const i32 across = (w + 15) >> 4; i32 fresh = 0;
    const float step = 1 / scale, share = 1.f / (fine * fine * 256);
    const i32 hop = (i32)(step / fine * 65536);
    for (i32 k = 0; k < across * ((h + 15) >> 4); k++) if (stale[k]) {
        const i32 x0 = k % across * 16, y0 = k / across * 16;
        stale[k] = 0; fresh += !held[k]; held[k] = 1;
        for (i32 r = MAX(0, (Y >> 8) + y0) >> 4; r < rows && r <= ((Y >> 8) + y0 + 16) >> 4; r++) for (i32 c = MAX(0, (X >> 8) + x0) >> 6; c < cols && c <= ((X >> 8) + x0 + 16) >> 6; c++) mask[r * cols + c] = 1;
        for (i32 y = MAX(1, y0); y < MIN(h - 1, y0 + 16); y++) for (i32 x = MAX(1, x0); x < MIN(w - 1, x0 + 16); x++) {
            v128_t rg = wasm_i32x4_splat(0), ba = rg;
            for (i32 j = 0; j < fine; j++) {
                const float v = (y + (j + .5f) / fine - cy) * step / ROW_APART + ARM; const i32 line = (i32)v;
                if (v < 0 || line > SPAN - 2) continue;
                // Between four cells lie two triangles: the corners of one are (0,0) (1,0) (0,1), and of the other (1,1) (1,0) (0,1). The shares of the
                // cells, 16 bits each, go evenly to the right within a triangle.
                const uint64_t d = (uint64_t)((v - line) * 256), first = 256 - d | d << 32, second = (256 - d) << 16 | 256ull << 32 | (d - 256) << 48;
                i32 q = (i32)(((x + .5f / fine - cx) * step - (v - ARM) * .5f + ARM) * 65536);
                for (i32 i = 0; i < fine; i++, q += hop) {
                    if ((u32)(q >> 16) > SPAN - 2) continue;
                    const u32 *at = f->look + line * SPAN + (q >> 16);
                    const v128_t four = wasm_v128_load64_lane(at + SPAN, wasm_v128_load64_zero(at), 1);
                    if (!wasm_v128_any_true(four)) continue;
                    const uint64_t e = q >> 8 & 255; const v128_t shares = wasm_i64x2_splat(e + d < 256 ? first + e * 0xffff : second + e * 0xffff00000000ull);
                    const v128_t apart = wasm_i8x16_shuffle(four, four, 0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15);
                    rg = wasm_i32x4_add(rg, wasm_i32x4_dot_i16x8(wasm_u16x8_extend_low_u8x16(apart), shares));
                    ba = wasm_i32x4_add(ba, wasm_i32x4_dot_i16x8(wasm_u16x8_extend_high_u8x16(apart), shares));
                }
            }
            const v128_t sum = wasm_i32x4_add(wasm_i32x4_shuffle(rg, ba, 0, 2, 4, 6), wasm_i32x4_shuffle(rg, ba, 1, 3, 5, 7));
            u32 px = wasm_i32x4_extract_lane(sum, 3);
            if (px) {
                float k = share;
                if (crisp > 1) { const float alpha = px * share / 255; k *= MAX(0.f, MIN(1.f, (alpha - .5f) * crisp + .5f)) / alpha; }
                const v128_t c = wasm_i32x4_trunc_sat_f32x4(PLUS(MUL(wasm_f32x4_convert_i32x4(sum), F(k)), F(.5f)));
                px = wasm_i32x4_extract_lane(wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(c, c), c), 0);
            }
            bitmap[y * w + x] = px;
        }
    }
    return fresh;
}
/** The runs of the bitmap's rows (see map_runs) from the fields that have something. A row takes samples from the one above too, and a pixel from its left. */
void ribs(const u8 *held, i32 w, i32 h, i32 *first, Run *out) {
    const i32 across = (w + 15) >> 4; i32 n = 0;
    for (i32 y = 0; y < h; y++) {
        const u8 *a = held + (y >> 4) * across, *b = held + (MAX(0, y - 1) >> 4) * across;
        first[y] = n;
        for (i32 k = 0; k < across; k++) if (a[k] | b[k]) {
            const i32 from = MAX(1, k * 16);
            while (k < across && a[k] | b[k]) k++;
            out[n++] = (Run){ from, MIN(w, k * 16 + 1), 0, 0, 0 };
        }
    }
    first[h] = n;
}
/**
 * The light of the crystal on a coarse grid, w × h points: (cx, cy) is its middle and scale the points per cell. lamp gathers what every cell gives for
 * good (near), and out gets that together with what fresh ice adds until it cools down (far).
 */
void shine(Flake *f, i32 now, v128_t *lamp, v128_t *out, i32 w, i32 h, float cx, float cy, float scale, const v128_t *near, const v128_t *far) {
    for (i32 fresh = 0; fresh < 2; fresh++) {
        v128_t *to = fresh ? out : lamp;
        if (fresh) __builtin_memcpy(out, lamp, w * h * 16);
        for (i32 i = fresh ? f->tail[AGES - 1] : f->lit; i < f->count; i++) {
            const i32 c = f->list[i]; SPOT_OF(c)
            const v128_t light = fresh ? MUL(*far, F(MAX(0.f, 1 - (float)(now - f->born[c]) / ages[AGES - 1]))) : *near;
            IMAGES(t, x, y, u, v) {
                const float px = cx + (u + v * .5f) * scale, py = cy + v * ROW_APART * scale; const i32 a = (i32)px, b = (i32)py;
                v128_t *at = to + b * w + a;
                const v128_t right = MUL(light, F(px - a)), left = LESS(light, right), low = F(py - b);
                #define DROP(at, l, k) at = PLUS(at, MUL(l, k));
                DROP(at[0], left, LESS(F(1), low)) DROP(at[1], right, LESS(F(1), low)) DROP(at[w], left, low) DROP(at[w + 1], right, low)
            }
        }
    }
    f->lit = f->count;
}
/** Lays a grid of light, w × h points, on another one, W × H, moved by (x, y) points and dimmed. */
void drift(const v128_t *g, i32 w, i32 h, v128_t *out, i32 wide, i32 high, float x, float y, float light) {
    const i32 a = (i32)__builtin_floorf(x), b = (i32)__builtin_floorf(y);
    const float p = x - a, q = y - b, part[4] = { (1 - p) * (1 - q) * light, p * (1 - q) * light, (1 - p) * q * light, p * q * light };
    __builtin_memset(out, 0, wide * high * 16);
    for (i32 k = 0; k < 4; k++) for (i32 j = MAX(0, -b - (k >> 1)); j < MIN(h, high - b - (k >> 1)); j++) for (i32 i = MAX(0, -a - (k & 1)); i < MIN(w, wide - a - (k & 1)); i++) {
        v128_t *to = out + (j + b + (k >> 1)) * wide + i + a + (k & 1);
        *to = PLUS(*to, MUL(g[j * w + i], F(part[k])));
    }
}
#undef F
#undef L
#undef LINE
#undef MOST

// ---------- the fluid: Stam's stable solver on a small grid ----------
// field: a v128 per cell (dye rgb + spare); vel: vx, vy in two float arrays with a border
#define L(p) wasm_v128_load(p)
#define F(v) wasm_f32x4_splat(v)
#define MIX(a_, b_, w_) ({ const v128_t a__ = a_; PLUS(a__, MUL(LESS(b_, a__), w_)); })
/** Where the four neighbouring cells flowed in from: the number of the top left one of the four between which that place lies, and the fractions fx, fy. */
#define TRACE(x_, vx_, vy_) \
    const v128_t px = wasm_f32x4_pmin(farX, wasm_f32x4_pmax(edge, LESS(PLUS(F((float)(x_)), ladder), MUL(DT, vx_)))), py = wasm_f32x4_pmin(farY, wasm_f32x4_pmax(edge, LESS(Y, MUL(DT, vy_)))); \
    const v128_t wx = wasm_f32x4_floor(px), wy = wasm_f32x4_floor(py), fx = LESS(px, wx), fy = LESS(py, wy), from = wasm_i32x4_trunc_sat_f32x4(PLUS(MUL(wy, WIDE), wx));
#define TRACED const v128_t DT = F(dt), edge = hold(F(.5f)), farX = F(w - 1.5f), farY = F(h - 1.5f), WIDE = F((float)w), ladder = hold(wasm_f32x4_const(0, 1, 2, 3));
/**
 * Loops over four cells end with a group of four pushed against the edge: a few cells are computed twice, but from the same data. The pressure and
 * div lie in two halves of a row: first the even cells, then the odd ones. A checkerboard corrects the two in turns, and in this layout neighbours
 * lie in order, so they go four at a time instead of one by one. On a field narrower than 10 cells the fluid stands still.
 */
void fluid(float *vx, float *vy, float *tx, float *ty, float *press, float *div, v128_t *dye, v128_t *dye2, i32 w, i32 h, float dt, float keep, float swirl) {
    if (w < 10 || h < 4) { __builtin_memcpy(dye2, dye, w * h * 16); return; }
    TRACED
    const i32 half = (w + 1) >> 1;
    // vortices: they give the fluid back the small curls that a small grid loses
    for (i32 y = 1; y < h - 1; y++) for (i32 x = 1; x < w - 1; x += 4) {
        x = MIN(x, w - 5); const i32 i = y * w + x;
        wasm_v128_store(div + i, MUL(PLUS(LESS(L(vy + i + 1), L(vy + i - 1)), LESS(L(vx + i - w), L(vx + i + w))), edge));
    }
    const v128_t push = F(dt * swirl), tiny = hold(F(1e-4f));
    for (i32 y = 2; y < h - 2; y++) for (i32 x = 2; x < w - 2; x += 4) {
        const i32 i = y * w + x, room = w - 2 - x; const v128_t d = L(div + i);
        #define SIZE(p) wasm_f32x4_abs(L(p))
        const v128_t gx = LESS(SIZE(div + i + 1), SIZE(div + i - 1)), gy = LESS(SIZE(div + i + w), SIZE(div + i - w));
        const v128_t k = wasm_f32x4_div(MUL(push, d), PLUS(wasm_f32x4_sqrt(PLUS(MUL(gx, gx), MUL(gy, gy))), tiny));
        store_some((u32 *)(vx + i), PLUS(L(vx + i), MUL(gy, k)), 0, room); store_some((u32 *)(vy + i), LESS(L(vy + i), MUL(gx, k)), 0, room);
    }
    // both velocities flow from the same place, so we look for it once
    const v128_t lose = hold(F(.995f));
    for (i32 y = 1; y < h - 1; y++) { const v128_t Y = F((float)y); for (i32 x = 1; x < w - 1; x += 4) {
        x = MIN(x, w - 5); const i32 i = y * w + x;
        TRACE(x, L(vx + i), L(vy + i))
        #define PAIRS(n) wasm_v128_load64_lane(vy + (n), wasm_v128_load64_zero(vx + (n)), 1)
        #define LAND(k) ({ const i32 n = wasm_i32x4_extract_lane(from, k); MIX(PAIRS(n), PAIRS(n + w), ALL(fy, k)); })
        const v128_t a = LAND(0), b = LAND(1), c = LAND(2), d = LAND(3); // in each: [vx, vx from the right, vy, vy from the right]
        const v128_t x01 = wasm_i32x4_shuffle(a, b, 0, 4, 1, 5), x23 = wasm_i32x4_shuffle(c, d, 0, 4, 1, 5), y01 = wasm_i32x4_shuffle(a, b, 2, 6, 3, 7), y23 = wasm_i32x4_shuffle(c, d, 2, 6, 3, 7);
        wasm_v128_store(tx + i, MUL(MIX(wasm_i64x2_shuffle(x01, x23, 0, 2), wasm_i64x2_shuffle(x01, x23, 1, 3), fx), lose));
        wasm_v128_store(ty + i, MUL(MIX(wasm_i64x2_shuffle(y01, y23, 0, 2), wasm_i64x2_shuffle(y01, y23, 1, 3), fx), lose));
    } }
    const v128_t less = hold(F(-.5f));
    for (i32 y = 1; y < h - 1; y++) for (i32 k = 0; k < half; k += 4) {
        k = MIN(k, half - 4); const float *u = tx + y * w + 2 * k, *v = ty + y * w + 2 * k; float *out = div + y * w + k;
        #define FLOW(q) MUL(PLUS(LESS(L(u + (q) + 1), L(u + (q) - 1)), LESS(L(v + (q) + w), L(v + (q) - w))), less)
        const v128_t a = FLOW(0), b = FLOW(4);
        wasm_v128_store(out, wasm_i32x4_shuffle(a, b, 0, 2, 4, 6)); wasm_v128_store(out + half, wasm_i32x4_shuffle(a, b, 1, 3, 5, 7));
    }
    // The pressure from the previous frame is a good start, so a dozen or so passes are enough (a checkerboard, in place).
    const v128_t quarter = hold(F(.25f));
    for (i32 pass = 0; pass < 14; pass++) for (i32 y = 1; y < h - 1; y++) {
        const i32 even = (y + pass) & 1, end = (w - 1 + even) >> 1; // cells 2k (from k = 1) or 2k + 1 (from k = 0)
        float *me = press + y * w + (even ? 0 : half); const float *side = press + y * w + (even ? half - 1 : 0), *d = div + y * w + (even ? 0 : half);
        for (i32 k = even; k < end; k += 4) {
            k = MIN(k, end - 4);
            wasm_v128_store(me + k, MUL(PLUS(PLUS(PLUS(L(side + k), L(side + k + 1)), PLUS(L(me + k - w), L(me + k + w))), L(d + k)), quarter));
        }
    }
    for (i32 y = 1; y < h - 1; y++) {
        const float *e = press + y * w, *o = e + half; float *u = vx + y * w, *v = vy + y * w; const float *u0 = tx + y * w, *v0 = ty + y * w;
        for (i32 k = 0; k < w >> 1; k += 4) {
            k = MIN(k, (w >> 1) - 4);
            const v128_t ex = LESS(L(o + k), L(o + k - 1)), ox = LESS(L(e + k + 1), L(e + k)), ey = LESS(L(e + k + w), L(e + k - w)), oy = LESS(L(o + k + w), L(o + k - w));
            #define DRIVE(out, in, a, b) wasm_v128_store(out + 2 * k, LESS(L(in + 2 * k), MUL(wasm_i32x4_shuffle(a, b, 0, 4, 1, 5), edge))); wasm_v128_store(out + 2 * k + 4, LESS(L(in + 2 * k + 4), MUL(wasm_i32x4_shuffle(a, b, 2, 6, 3, 7), edge)));
            DRIVE(u, u0, ex, ox) DRIVE(v, v0, ey, oy)
        }
        u[0] = v[0] = u[w - 1] = v[w - 1] = 0; // at a wall the fluid stands still
        // After smooth, the result buffer still holds the blurred dye. The loop below overwrites only the interior.
        dye2[y * w] = dye2[y * w + w - 1] = F(0);
    }
    __builtin_memset(dye2, 0, w * 16);
    __builtin_memset(dye2 + (h - 1) * w, 0, w * 16);
    const v128_t KEEP_ = F(keep);
    for (i32 y = 1; y < h - 1; y++) { const v128_t Y = F((float)y); for (i32 x = 1; x < w - 1; x += 4) {
        x = MIN(x, w - 5); const i32 i = y * w + x;
        TRACE(x, L(vx + i), L(vy + i))
        #define DYE(k) { const v128_t *p = dye + wasm_i32x4_extract_lane(from, k), right = ALL(fx, k); dye2[i + (k)] = MUL(MIX(MIX(p[0], p[1], right), MIX(p[w], p[w + 1], right), ALL(fy, k)), KEEP_); }
        DYE(0) DYE(1) DYE(2) DYE(3)
    } }
}
#undef L
#undef F
/** Pours in dye and momentum around a point (in cells of the grid). */
void pour(float *vx, float *vy, v128_t *dye, i32 w, i32 h, float x, float y, float r, float dx, float dy, const float *color, float amount) {
    v128_t c = wasm_v128_load(color);
    for (i32 j = MAX(1, (i32)(y - 3 * r)); j < MIN(h - 1, (i32)(y + 3 * r)); j++) for (i32 i = MAX(1, (i32)(x - 3 * r)); i < MIN(w - 1, (i32)(x + 3 * r)); i++) {
        float d = ((i - x) * (i - x) + (j - y) * (j - y)) / (r * r), k = 1 / (1 + d); k = MAX(0.f, k * k - .01f);
        i32 n = j * w + i; vx[n] += dx * k; vy[n] += dy * k;
        dye[n] = wasm_f32x4_add(dye[n], wasm_f32x4_mul(c, wasm_f32x4_splat(k * amount)));
    }
}

// ---------- one shape turns into another (src/morph.js) ----------
/*
 * The bitmap of such a sprite is paint·coverage. The paint does not move, so in a frame only the coverage is computed, and only the pixels in which it
 * changed are written.
 *
 * The coverage is exact: every edge leaves in its row the change of the covered area (pile), and the running sum of a row is the coverage of its
 * pixels. Heights are whole numbers of 1/2048 px, so along a row everything adds up to the last bit and nothing is left behind the shape. Only blocks
 * of 8 pixels crossed by an edge hold anything (a bit for each in live). Between them the sum is constant, so a whole span is either left alone or
 * filled, and an interior of 600 pixels costs a few instructions.
 */
typedef uint64_t u64;
typedef int64_t i64;
#define TALL 2048
#define FAR 16000.f
enum { BUTT, ROUND, SQUARE, MITER = 0, BEVEL = 2 };
typedef struct { float at, count, closed, grow; } Strand; // a subpath: its curves; grow: not 0 when it grows from a point or shrinks to one, see grown() in morph.js
/** Laid out by JS, 4 bytes each. */
typedef struct {
    u32 *px; const u32 *ink; u8 *cover; u64 *map; i32 *first; Run *runs; u8 *fields; // ink 0: one colour; map: for every block whether it draws anything, and whether it is full
    i32 *pile; u64 *live; Run *spare; float *now; // working places, shared by all shapes; the first two are empty between frames
    i32 w, h, wide, words; u32 colour; i32 solid, folds, top, bottom; // wide: a row of pile and cover, words: of live; top, bottom: the rows that hold anything
    i32 stroke, join, cap; float half, miter, cos, sin, grow; // the step of an arc, and how much longer its radius is, so that the polygon has the area of the circle
} Shape;
/** Where to mark what changed: the fields of a map, 1 << side pixels wide and 16 high; x, y: where the bitmap lies on it; wide, high: 1 when it lies between pixels. */
typedef struct { u8 *map; i32 cols, rows, x, y, side, wide, high; } Grid;

// Block b of 64 is a bit from the top: V8 has no instruction for counting zeros from the bottom on ARM, it calls a function.
#define BIT(b) (1ull << 63 >> (b))
#define ONWARD(b) ((b) < 64 ? ~0ull >> (b) : 0) // the blocks b..63
#define ZEROS(v) ({ const u64 v_ = v; v_ ? __builtin_clzll(v_) : 64; })
static struct { i32 *pile; u64 *live; i32 wide, words, left, right, top, bottom; } bed;
/**
 * One row of an edge that reaches the next pixel at most: it runs from a to b (a <= b, in 1/65536 px) and takes d of the height of the row; rate: how
 * much of it per 1/65536 px, times 2^32. Without a single condition: whether it stays in its pixel is a coin toss, and a processor that guesses wrong
 * loses more time than all this takes.
 */
INLINE void step(i32 *p, u64 *m, i32 a, i32 b, i32 d, i64 rate) {
    const i32 u = a >> 16, v = b >> 16, w = ((u + 1) << 16) - a, past = d * (a + b - (u << 17)) >> 17; // past: what lies to the left of the edge, counted from pixel u
    const i32 part = (i32)((i64)((u64)rate * (u64)(i64)w) >> 32) * w >> 17, here = u == v ? d - past : part;
    p += u;
    p[0] += here; p[1] += 2 * (d - here) - past; p[2] += here + past - d;
    m[u >> 9] |= BIT(u >> 3 & 63); m[(v + 1) >> 9] |= BIT((v + 1) >> 3 & 63);
}
/** The same for any number of pixels. */
INLINE void stride(i32 *p, u64 *m, i32 a, i32 b, i32 d, i64 rate) {
    const i32 u = a >> 16, v = b >> 16, k = u >> 3, e = (v + 1) >> 3;
    if (u == v) { step(p, m, a, b, d, 0); return; }
    i64 far = rate * (((u + 1) << 16) - a);
    i32 sum = far >> 32, past = sum * ((a & 65535) + 65536) >> 17;
    p[u] += sum - past;
    for (i32 x = u + 1; x < v; x++) {
        far += rate << 16;
        const i32 all = far >> 32, here = all - sum, half = here >> 1;
        p[x] += past + here - half; past = half; sum = all;
    }
    const i32 here = d - sum, half = here * (b & 65535) >> 17;
    p[v] += past + here - half; p[v + 1] += half;
    if (k >> 6 == e >> 6) m[k >> 6] |= ONWARD(k & 63) & ~0ull << (63 - (e & 63)); // all of them at once
    else { m[k >> 6] |= ONWARD(k & 63); for (i32 i = k >> 6; ++i < e >> 6; ) m[i] = ~0ull; m[e >> 6] |= ~0ull << (63 - (e & 63)); }
}
/**
 * An edge between the left and the right side of the bitmap, from the top down (y0 < y1); way: 1, or -1 when the outline goes up. Rows that are not being
 * computed are skipped without cutting the edge: cut elsewhere, it would be rounded otherwise.
 */
static void climb(i32 x0, i32 y0, i32 x1, i32 y1, i32 way) {
    const i32 row = y0 >> 11, last = (y1 - 1) >> 11, first = MAX(row, bed.top), end = MIN(last, bed.bottom - 1), wide = bed.wide, words = bed.words, side = MAX(x0, x1) - MIN(x0, x1);
    i32 *p = bed.pile + first * wide; u64 *m = bed.live + first * words;
    const double tall = y1 - y0;
    const i64 rate = side ? (i64)(tall * way * 4294967296. / side) : 0, lean = (i64)((double)(x1 - x0) * (TALL * 65536.) / tall);
    const i32 part = TALL - (y0 & (TALL - 1)); // of the first row
    i32 d = MIN(part, y1 - y0), a = x0;
    i64 x = ((i64)x0 << 16) + (lean * part >> 11);
    if (first > row) { x += lean * (first - row - 1); a = x >> 16; x += lean; d = first < last ? TALL : y1 - last * TALL; }
    const i32 steep = side <= (y1 - y0) << 5; // it moves by a pixel in a row, or less
    for (i32 r = first; r <= end; r++) {
        const i32 b = r < last ? (i32)(x >> 16) : x1;
        if (steep) step(p, m, MIN(a, b), MAX(a, b), d * way, rate); else stride(p, m, MIN(a, b), MAX(a, b), d * way, rate);
        p += wide; m += words; a = b; x += lean;
        d = r + 1 < last ? TALL : y1 - last * TALL;
    }
}
/** Any edge. What sticks out on the left still covers the pixels to its right, so it goes along the edge of the bitmap; on the right too, so that a row ends with nothing. */
static void edge(i32 x0, i32 y0, i32 x1, i32 y1) {
    i32 way = 1;
    if (y0 > y1) { i32 t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; way = -1; }
    const i32 left = bed.left, right = bed.right;
    if (y0 == y1 || y1 <= bed.top * TALL || y0 >= bed.bottom * TALL) return;
    #define WITHIN(x) MAX(left, MIN(right, x))
    #define HEIGHT(x) (y0 + (i32)((i64)(y1 - y0) * ((x) - x0) / (x1 - x0)))
    const i32 a = WITHIN(x0), b = WITHIN(x1);
    if (a == x0 && b == x1) { climb(x0, y0, x1, y1, way); return; }
    const i32 from = a == x0 ? y0 : a == b ? y1 : HEIGHT(a), to = b == x1 || a == b ? y1 : HEIGHT(b); // the height of the part that lies inside
    if (from > y0) climb(a, y0, a, from, way);
    if (to > from) climb(a, from, b, to, way);
    if (y1 > to) climb(b, to, b, y1, way);
}
/** A place in pixels as whole numbers: x in 1/65536, y in 1/2048. */
INLINE v128_t place(v128_t p) { const v128_t far = wasm_f32x4_splat(FAR); return wasm_i32x4_trunc_sat_f32x4(MUL(wasm_f32x4_pmax(wasm_f32x4_neg(far), wasm_f32x4_pmin(far, p)), wasm_f32x4_const(65536, TALL, 65536, TALL))); }
#define LINE(p, q) edge(wasm_i32x4_extract_lane(p, 0), wasm_i32x4_extract_lane(p, 1), wasm_i32x4_extract_lane(q, 0), wasm_i32x4_extract_lane(q, 1))
/**
 * How many straight pieces a curve needs so that none lies further than SAG px from it: by the largest second difference (squared). A polygon with its
 * corners on the curve would lie inside it everywhere, that is, the shape would be thinner by two thirds of that. So the corners stand a little outside
 * and the areas agree. That shift is proportional to the second derivative, so it only changes the numbers of the polynomial.
 */
#define SAG .02f
#define PIECES(square) __builtin_sqrtf(.75f / SAG * __builtin_sqrtf(square))
static void outline(const float *p, i32 n) {
    const v128_t low = wasm_i32x4_make(bed.left, bed.top * TALL, bed.left, bed.top * TALL), top = wasm_i32x4_make(bed.right, bed.bottom * TALL, bed.right, bed.bottom * TALL);
    const v128_t start = place(wasm_v128_load64_splat(p)); v128_t was = start;
    for (; n--; p += 8) {
        const v128_t p0 = wasm_v128_load64_splat(p), p1 = wasm_v128_load64_splat(p + 2), p2 = wasm_v128_load64_splat(p + 4), p3 = wasm_v128_load64_splat(p + 6), end = place(p3);
        const v128_t a = PLUS(LESS(p0, PLUS(p1, p1)), p2), b = PLUS(LESS(p1, PLUS(p2, p2)), p3);
        const v128_t aa = MUL(a, a), bb = MUL(b, b), most = wasm_f32x4_pmax(PLUS(aa, ALL(aa, 1)), PLUS(bb, ALL(bb, 1)));
        i32 count = (i32)MIN(999.f, PIECES(wasm_f32x4_extract_lane(most, 0))) + 1;
        if (count > 1) { // a curve that lies entirely beyond one edge of the bitmap may as well be straight
            const v128_t q = place(p1), r = place(p2);
            const v128_t under = wasm_i32x4_lt(wasm_i32x4_max(wasm_i32x4_max(was, end), wasm_i32x4_max(q, r)), low), over = wasm_i32x4_gt(wasm_i32x4_min(wasm_i32x4_min(was, end), wasm_i32x4_min(q, r)), top);
            if (wasm_v128_any_true(wasm_v128_or(under, over))) count = 1;
        }
        const float step = 1.f / count;
        const v128_t bend = wasm_f32x4_splat(step * step * .5f), c3 = LESS(b, a), a3 = PLUS(PLUS(a, a), a), d = LESS(p1, p0);
        const v128_t c0 = LESS(p0, MUL(bend, a)), c1 = LESS(PLUS(PLUS(d, d), d), MUL(bend, c3));
        for (i32 i = 1; i < count; i++) {
            const v128_t t = wasm_f32x4_splat(i * step), q = place(PLUS(MUL(PLUS(MUL(PLUS(MUL(c3, t), a3), t), c1), t), c0));
            LINE(was, q); was = q;
        }
        LINE(was, end); was = end;
    }
    LINE(was, start);
}

#define SMALL static __attribute__((noinline, minsize)) // little time is spent here, and it would be long
// A stroke is an outline too: a line at half the width on the left (side 0) and one on the right (side 1), going the other way. The inside of a bend and
// the ends of curves are arranged so that every bit is wound the same way: a sum of 2 is then still full, and no place cancels out.
typedef struct { const float *p; float ax, ay, bx, by, first, last; i32 n; } Leg; // a curve: the directions at its ends, the lengths of its first and last piece, their number
static struct { i32 x[2], y[2], hx[2], hy[2], up[2], join, cap; float half, miter, cos, sin, grow; } pen;
SMALL void put(i32 side, float x, float y) {
    const i32 u = (i32)(MAX(-FAR, MIN(FAR, x)) * 65536), v = (i32)(MAX(-FAR, MIN(FAR, y)) * TALL);
    if (pen.up[side]) { pen.up[side] = 0; pen.hx[side] = u; pen.hy[side] = v; }
    else if (side) edge(u, v, pen.x[1], pen.y[1]); else edge(pen.x[0], pen.y[0], u, v);
    pen.x[side] = u; pen.y[side] = v;
}
#define ASIDE(side, x, y, dx, dy, k) put(side, (x) - (k) * (dy), (y) + (k) * (dx)) // k to the left of a line that goes in the direction (dx, dy)
/** What lies between two directions on a circle around (x, y), without its ends; way: 1 when it turns to the left. */
SMALL void arc(i32 side, float x, float y, float ax, float ay, float bx, float by, float way) {
    const float k = (side ? -pen.half : pen.half) * pen.grow, s = way * pen.sin;
    for (i32 i = 0; i < 400 && ax * bx + ay * by < pen.cos; i++) {
        const float t = ax * pen.cos - ay * s; ay = ax * s + ay * pen.cos; ax = t;
        ASIDE(side, x, y, ax, ay, k);
    }
}
/** The end of a line that goes in the direction (dx, dy), from its left side to its right side. */
SMALL void cap(float x, float y, float dx, float dy) {
    const float k = pen.half;
    ASIDE(0, x, y, dx, dy, k);
    if (pen.cap == ROUND) arc(0, x, y, dx, dy, -dx, -dy, -1);
    if (pen.cap == SQUARE) { ASIDE(0, x + k * dx, y + k * dy, dx, dy, k); ASIDE(0, x + k * dx, y + k * dy, dx, dy, -k); }
    ASIDE(0, x, y, dx, dy, -k);
}
/** From direction a to b at the point where two curves meet. room: how much of both may be cut on the inside. */
SMALL void bend(float x, float y, float ax, float ay, float bx, float by, float room) {
    const float dot = ax * bx + ay * by, cross = ax * by - ay * bx, k = pen.half, m = k / MAX(1e-6f, 1 + dot); // m: how far along both normals the two edges meet
    if (dot > .9998f) { ASIDE(0, x, y, ax + bx, ay + by, m); ASIDE(1, x, y, ax + bx, ay + by, -m); return; }
    const i32 in = cross < 0; const float o = in ? -k : k, n = in ? -m : m, size = __builtin_fabsf(cross);
    if (dot > -.999999f && m * size <= room) ASIDE(in, x, y, ax + bx, ay + by, n);
    // The line turns almost right back and its inner edges meet too far away, or never. So far as both ways lie on each other, one outline is enough.
    else if (dot < 0 && k * size <= room) { ASIDE(in, x - room * ax, y - room * ay, ax, ay, o); ASIDE(in, x + room * bx, y + room * by, bx, by, o); }
    else { ASIDE(in, x, y, ax, ay, o); put(in, x, y); ASIDE(in, x, y, bx, by, o); }
    ASIDE(!in, x, y, ax, ay, -o); // also under a mitre: the curves do not have to begin or end along its edges
    if (pen.join == MITER && (1 + dot) * pen.miter * pen.miter >= 2) ASIDE(!in, x, y, ax + bx, ay + by, -n);
    if (pen.join == ROUND) arc(!in, x, y, ax, ay, bx, by, in ? -1 : 1);
    ASIDE(!in, x, y, bx, by, -o);
}
/** Both edges of a curve, without its ends. */
SMALL void ribbon(const Leg *leg) {
    const float *p = leg->p, step = 1.f / leg->n, k = pen.half;
    const float ax = p[0] - 2 * p[2] + p[4], ay = p[1] - 2 * p[3] + p[5], cx = p[2] - 2 * p[4] + p[6] - ax, cy = p[3] - 2 * p[5] + p[7] - ay;
    float x = p[0], y = p[1], dx = leg->ax, dy = leg->ay;
    for (i32 i = 1; i <= leg->n; i++) {
        float nx = p[6], ny = p[7], ex = leg->bx, ey = leg->by;
        if (i < leg->n) {
            const float t = i * step;
            nx = ((cx * t + 3 * ax) * t + 3 * (p[2] - p[0])) * t + p[0]; ny = ((cy * t + 3 * ay) * t + 3 * (p[3] - p[1])) * t + p[1];
            ex = (cx * t + 2 * ax) * t + p[2] - p[0]; ey = (cy * t + 2 * ay) * t + p[3] - p[1];
            const float size = ex * ex + ey * ey;
            if (size > 1e-10f) { const float s = 1 / __builtin_sqrtf(size); ex *= s; ey *= s; } else { ex = -dx; ey = -dy; } // a cusp: here the line turns back
        }
        const float u = nx - x, v = ny - y, size = u * u + v * v, cross = dx * ey - dy * ex;
        const float far = __builtin_sqrtf(size); const i32 in = cross < 0; const float o = in ? -k : k;
        // On the inside of a bend tighter than half the width the edge would go backwards: this piece gets a whole rectangle of its own.
        if (size > 1e-12f && size + o * ((ex - dx) * v - (ey - dy) * u) <= 0) { put(in, x, y); ASIDE(in, x, y, u, v, o / far); ASIDE(in, nx, ny, u, v, o / far); put(in, nx, ny); }
        if (dx * ex + dy * ey < pen.cos) arc(!in, nx, ny, dx, dy, ex, ey, in ? -1 : 1); // also at the tip of a curve that comes back the same way
        if (i < leg->n) { const float more = k + k * cross * cross / 12, less = far * cross / 12; ASIDE(0, nx, ny, ex, ey, more - less); ASIDE(1, nx, ny, ex, ey, -more - less); } // corners a little outside, as in outline
        x = nx; y = ny; dx = ex; dy = ey;
    }
}
/** The direction from the point p to the first of the next three that lies elsewhere. The length says whether there is any. */
SMALL float aim(const float *p, i32 hop, float *x, float *y) {
    for (i32 i = 1; i < 4; i++) {
        const float dx = p[i * hop] - p[0], dy = p[i * hop + 1] - p[1], size = dx * dx + dy * dy;
        if (size > 1e-8f) { const float s = 1 / __builtin_sqrtf(size); *x = dx * s; *y = dy * s; return size; }
    }
    return 0;
}
SMALL void trace(const float *p, i32 n, i32 closed, Leg *legs) {
    i32 count = 0;
    const float *start = p, *end = p + 8 * n - 2;
    for (; n--; p += 8) {
        Leg *l = legs + count;
        if (!aim(p, 2, &l->ax, &l->ay)) continue;
        l->bx = -l->ax; l->by = -l->ay; aim(p + 6, -2, &l->bx, &l->by); l->bx = -l->bx; l->by = -l->by; l->p = p; // all points may lie too close to the end
        #define SQUARED(a, b) ({ const float a_ = a, b_ = b; a_ * a_ + b_ * b_; })
        const float a = SQUARED(p[0] - 2 * p[2] + p[4], p[1] - 2 * p[3] + p[5]), b = SQUARED(p[2] - 2 * p[4] + p[6], p[3] - 2 * p[5] + p[7]);
        // The outer edge of a bend is longer than its middle: the more it turns on the way, the more pieces.
        float turns = 0, way = 0, x = l->ax, y = l->ay;
        for (i32 i = 0; i < 6; i += 2) {
            const float u = p[i + 2] - p[i], v = p[i + 3] - p[i + 1], size = SQUARED(u, v);
            if (size < 1e-8f) continue;
            const float s = __builtin_sqrtf(size); turns += __builtin_sqrtf(SQUARED(u / s - x, v / s - y)); x = u / s; y = v / s; way += s;
        }
        l->n = (i32)MIN(999.f, PIECES(MAX(a, b)) * __builtin_sqrtf(1 + pen.half * turns / way)) + 1;
        l->first = l->last = way / l->n; // roughly; for a straight line exactly
        count++;
    }
    pen.up[0] = pen.up[1] = 1;
    #define ROOM(a, b) (MIN((a)->last, (b)->first) / 2)
    const Leg *first = legs, *last = legs + count - 1;
    if (!count) { ASIDE(1, start[0], start[1], 1, 0, -pen.half); cap(start[0], start[1], -1, 0); cap(start[0], start[1], 1, 0); ASIDE(1, start[0], start[1], 1, 0, -pen.half); return; } // a dot
    if (closed) bend(start[0], start[1], last->bx, last->by, first->ax, first->ay, ROOM(last, first));
    else { ASIDE(1, start[0], start[1], first->ax, first->ay, -pen.half); cap(start[0], start[1], -first->ax, -first->ay); }
    for (const Leg *l = first; l <= last; l++) {
        ribbon(l);
        if (l < last) bend(l->p[6], l->p[7], l->bx, l->by, l[1].ax, l[1].ay, ROOM(l, l + 1));
    }
    if (closed) { edge(pen.x[0], pen.y[0], pen.hx[0], pen.hy[0]); edge(pen.hx[1], pen.hy[1], pen.x[1], pen.y[1]); }
    else { cap(end[0], end[1], last->bx, last->by); ASIDE(1, end[0], end[1], last->bx, last->by, -pen.half); }
}

/** Marks the blocks of a row of fields in which something changed, and forgets them. */
static void mark(const Grid *g, u64 *hit, i32 words, i32 row) {
    u8 *out = row >= 0 && row < g->rows ? g->map + row * g->cols : 0;
    for (i32 k = 0; k < words; k++) {
        u64 h = hit[k]; hit[k] = 0;
        if (!out) continue;
        while (h) {
            const i32 a = ZEROS(h), b = a + ZEROS(~(h << a));
            const i32 from = (k * 512 + a * 8 + g->x) >> g->side, to = (k * 512 + b * 8 - 1 + g->wide + g->x) >> g->side;
            for (i32 c = MAX(0, from); c <= to && c < g->cols; c++) out[c] = 1;
            h &= ONWARD(b);
        }
    }
}
/** Eight pixels: paint·coverage. n: how many of them still belong to the row. */
INLINE void dye(u32 *out, const u32 *ink, v128_t cover, v128_t rb, v128_t ga, i32 n, const i32 plain, GIVEN) {
    const v128_t upper = hold(wasm_i16x8_shl(cover, 7)), lower = wasm_u16x8_shr(cover, 1), k = wasm_v128_or(upper, lower), l = wasm_i16x8_add(upper, lower); // 255 -> 32767, that is, the paint itself; twice the same, because V8 knows only a zip of two different vectors
    #define TINT(at, i, put_) { \
        const v128_t w = wasm_i16x8_shuffle(k, l, i, i + 8, i + 1, i + 9, i + 2, i + 10, i + 3, i + 11); \
        if (!plain) { const v128_t c = wasm_v128_load(ink + at); rb = RB(c); ga = GA(c); } \
        const v128_t v = JOIN(Q15(rb, w), Q15(ga, w)); put_; }
    if (n >= 8) { TINT(0, 0, wasm_v128_store(out, v)) TINT(4, 4, wasm_v128_store(out + 4, v)) }
    else { TINT(0, 0, store_some(out, v, 0, n)) TINT(4, 4, store_some(out + 4, v, 0, n - 4)) }
}
/** Rows from..to-1: turns the pile into coverage and brings the bitmap to it. limit: how many levels of 255 a pixel may differ by. */
static void sweep_(const Shape *s, i32 from, i32 to, i32 limit, const Grid *g) {
    HELD
    const i32 inner = s->w - 1, wide = s->wide, words = s->words, plain = !s->ink, folds = s->folds; // the last pixel is the margin: rounding may leave a unit there
    static u64 hit[32], above[32];
    const v128_t none = hold(wasm_i32x4_splat(0)), top = hold(wasm_i16x8_splat(TALL)), four = hold(wasm_i16x8_splat(4)), most = hold(wasm_i16x8_splat(limit)), twice = hold(wasm_i32x4_splat(2 * TALL - 1));
    const v128_t rb = RB(wasm_i32x4_splat(s->colour)), ga = GA(wasm_i32x4_splat(s->colour));
    #define LEVEL(v_) ({ v128_t v__ = v_; \
        v__ = folds ? wasm_i16x8_min(v__, wasm_i16x8_sub(wasm_i16x8_splat(2 * TALL), v__)) : wasm_u16x8_min(wasm_i16x8_abs(v__), top); \
        wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_sub(v__, wasm_u16x8_shr(v__, 8)), four), 3); }) // 2048 -> 255
    i32 row = (from + g->y) >> 4;
    for (i32 y = from; y < to + g->high; y++) {
        if ((y + g->y) >> 4 != row) { mark(g, hit, words, row); row = (y + g->y) >> 4; }
        if (g->high) for (i32 k = 0; k < words; k++) { hit[k] |= above[k]; above[k] = 0; } // between pixels a row also shows in the one below
        if (y == to) break;
        i32 *pile = s->pile + y * wide; u64 *live = s->live + y * words, *map = s->map + y * words * 2; u8 *cover = s->cover + y * wide; u32 *px = s->px + y * s->w; const u32 *ink = s->ink + y * s->w;
        v128_t sum = none;
        i32 level = 0; // of 255, after the last crossing
        for (i32 k = 0; k < words; k++, pile += 512, cover += 512, px += 512, ink += 512) {
            u64 left = live[k]; const u64 any = map[k * 2], full = map[k * 2 + 1];
            if (!(left | any) && !level) continue;
            live[k] = 0;
            u64 some = 0, whole = 0, fresh = 0;
            for (i32 at = 0; ; ) {
                const i32 next = ZEROS(left);
                if (next > at) { // no edge up to here: every pixel is covered the same
                    const u64 span = ONWARD(at) ^ ONWARD(next);
                    u64 bad = level ? level == 255 ? span & ~full : span : span & any;
                    if (level) { some |= span; if (level == 255) whole |= span; }
                    fresh |= bad;
                    const v128_t same = wasm_i16x8_splat(level);
                    while (bad) {
                        const i32 b = ZEROS(bad), x = b * 8; bad ^= BIT(b);
                        wasm_v128_store64_lane(cover + x, wasm_u8x16_narrow_i16x8(same, same), 0);
                        dye(px + x, ink + x, same, rb, ga, MAX(0, inner - k * 512 - x), plain, PASS);
                    }
                }
                if (next == 64) break;
                const i32 x = next * 8; const u64 bit = BIT(next);
                v128_t e = wasm_v128_load(pile + x), f = wasm_v128_load(pile + x + 4);
                wasm_v128_store(pile + x, none); wasm_v128_store(pile + x + 4, none);
                e = wasm_i32x4_add(e, wasm_i32x4_shuffle(none, e, 3, 4, 5, 6)); f = wasm_i32x4_add(f, wasm_i32x4_shuffle(none, f, 3, 4, 5, 6));
                e = wasm_i32x4_add(e, wasm_i32x4_shuffle(none, e, 2, 3, 4, 5)); f = wasm_i32x4_add(f, wasm_i32x4_shuffle(none, f, 2, 3, 4, 5));
                e = wasm_i32x4_add(e, sum); f = wasm_i32x4_add(f, wasm_i32x4_shuffle(e, e, 3, 3, 3, 3));
                sum = wasm_i32x4_shuffle(f, f, 3, 3, 3, 3);
                if (folds) { e = wasm_v128_and(e, twice); f = wasm_v128_and(f, twice); }
                const v128_t now = LEVEL(wasm_i16x8_narrow_i32x4(e, f)), was = wasm_u16x8_load8x8(cover + x);
                level = wasm_u16x8_extract_lane(now, 7);
                if (wasm_v128_any_true(wasm_i16x8_gt(wasm_i16x8_abs(wasm_i16x8_sub(now, was)), most))) {
                    wasm_v128_store64_lane(cover + x, wasm_u8x16_narrow_i16x8(now, now), 0);
                    dye(px + x, ink + x, now, rb, ga, MAX(0, inner - k * 512 - x), plain, PASS);
                    if (wasm_v128_any_true(now)) some |= bit;
                    if (wasm_i16x8_all_true(wasm_i16x8_eq(now, heldL))) whole |= bit;
                    fresh |= bit;
                } else { some |= any & bit; whole |= full & bit; }
                at = next + 1; left ^= bit;
            }
            map[k * 2] = some; map[k * 2 + 1] = whole;
            hit[k] |= fresh; if (g->high) above[k] = fresh;
        }
    }
    mark(g, hit, words, row);
}
/** The runs of rows from..to-1 for sprite(), as map_runs would make them, but from whole blocks. Those of the rows below move. */
static void retrace(const Shape *s, i32 from, i32 to) {
    enum { MOST = 24 };
    const i32 words = s->words, solid = s->solid, plain = solid && !s->ink; i32 *first = s->first; Run *out = s->spare;
    const i32 start = first[from], tail = first[to], last = first[s->h];
    for (i32 v = from; v < to; v++) {
        const u64 *a = s->map + v * words * 2, *b = v ? a - words * 2 : a; // a row between pixels also takes samples from the one above and from one pixel to the left
        Run *row = out; first[v] = start + (out - s->spare);
        #define RUN(a_, b_, full_) { const i32 a__ = MAX(out > row ? out[-1].to : 1, a_), b__ = MIN(s->w, b_); /* neighbours share a pixel, and it may be painted only once */ \
            if (a__ >= b__) {} \
            else if (out > row && out[-1].to == a__ && out[-1].solid == (full_)) out[-1].to = b__; \
            else if (out - row == MOST) { out[-1].to = s->w; out[-1].solid = out[-1].flat = 0; } \
            else *out++ = (Run){ a__, b__, full_, (full_) && plain, 0 }; }
        i32 inside = 0; // the block before this word was full
        for (i32 k = 0; k < words; k++) {
            u64 any = a[k * 2] | b[k * 2]; const u64 full = solid ? a[k * 2 + 1] & b[k * 2 + 1] : 0;
            if (inside && !(any >> 63)) RUN(k * 512, k * 512 + 1, 0)
            while (any) {
                const i32 i = ZEROS(any), whole = (full & BIT(i)) != 0, x = k * 512 + i * 8, e = i + ZEROS(~((whole ? full : any & ~full) << i)), z = k * 512 + e * 8;
                if (whole) { // the first pixel of a full part still has an unfinished one beside it
                    if (!(i ? (full & BIT(i - 1)) != 0 : inside)) { RUN(x, x + 1, 0) RUN(x + 1, z, 1) } else RUN(x, z, 1)
                    if (e < 64 && !(any & BIT(e))) RUN(z, z + 1, 0)
                } else RUN(x, z + 1, 0)
                any &= ONWARD(e);
            }
            inside = full & 1;
        }
        if (out - row == MOST && out[-1].to == s->w) out[-1].solid = out[-1].flat = 0;
    }
    const i32 shift = start + (out - s->spare) - tail;
    if (shift) { __builtin_memmove(s->runs + tail + shift, s->runs + tail, (last - tail) * sizeof(Run)); for (i32 v = to; v <= s->h; v++) first[v] += shift; }
    __builtin_memcpy(s->runs + start, s->spare, (out - s->spare) * sizeof(Run));
}
/**
 * The shape between from and to (u: 0..1, and a little beyond), where the bitmap shows it at was. whole: it shows something else, or not exactly.
 * mask: the tiles of the image, on which the sprite stands at x, y (1/256 of a pixel); 0: marks fields of 16×16 px of the bitmap in s->fields.
 */
void morph(Shape *s, const float *from, const float *to, const Strand *parts, i32 count, float u, float was, i32 whole, i32 limit, u8 *mask, i32 cols, i32 rows, i32 x, i32 y) {
    const v128_t k = wasm_f32x4_splat(u), l = wasm_f32x4_splat(was);
    v128_t low = wasm_f32x4_splat(1e9f), high = wasm_f32x4_neg(low), least = low, most = high; // of everything, and of the curves that moved
    const Strand *end = parts + count;
    const i32 n = count ? (i32)(end[-1].at + end[-1].count) : 0;
    for (i32 i = 0; i < n * 8; i += 8) {
        const v128_t a = wasm_v128_load(from + i), b = wasm_v128_load(from + i + 4), c = LESS(wasm_v128_load(to + i), a), d = LESS(wasm_v128_load(to + i + 4), b), p = PLUS(a, MUL(c, k)), q = PLUS(b, MUL(d, k));
        wasm_v128_store(s->now + i, p); wasm_v128_store(s->now + i + 4, q);
        const v128_t under = wasm_f32x4_pmin(p, q), over = wasm_f32x4_pmax(p, q);
        low = wasm_f32x4_pmin(low, under); high = wasm_f32x4_pmax(high, over);
        if (!wasm_v128_any_true(wasm_v128_or(c, d))) continue;
        const v128_t e = PLUS(a, MUL(c, l)), f = PLUS(b, MUL(d, l));
        least = wasm_f32x4_pmin(least, wasm_f32x4_pmin(under, wasm_f32x4_pmin(e, f))); most = wasm_f32x4_pmax(most, wasm_f32x4_pmax(over, wasm_f32x4_pmax(e, f)));
    }
    const float reach = s->stroke ? 1 + s->half * MAX(s->join == MITER ? s->miter : 1, 1.5f) : SAG; // how far beyond the points of its curves anything is drawn; the corners of a flattened curve stand a little outside
    #define EXTENT(v, way, more) ((i32)MAX(1.f, MIN(s->h - 1.f, way(wasm_f32x4_extract_lane(v, 1), wasm_f32x4_extract_lane(v, 3)) + (more))))
    const i32 a = EXTENT(low, MIN, -reach), b = EXTENT(high, MAX, reach + 1);
    i32 top = MIN(a, s->top), bottom = MAX(b, s->bottom);
    // Only the rows of the curves that moved. In a stroke the corner between two curves moves the ends of both edges, and with them the rounding of an edge that
    // otherwise stands still: a level of 255, which matters only in an exact image.
    if (!whole && (!s->stroke || limit)) { top = EXTENT(least, MIN, -reach); bottom = EXTENT(most, MAX, reach + 1); }
    s->top = a; s->bottom = b;
    if (top >= bottom) return;
    bed.pile = s->pile; bed.live = s->live; bed.wide = s->wide; bed.words = s->words;
    bed.left = 65536; bed.right = (s->w - 1) * 65536; bed.top = top; bed.bottom = bottom; // the bitmap has an empty margin of 1 px
    if (s->stroke) { pen.join = s->join; pen.cap = s->cap; pen.miter = s->miter; pen.cos = s->cos; pen.sin = s->sin; pen.grow = s->grow; }
    for (; parts < end; parts++) {
        const float *p = s->now + (i32)parts->at * 8, grow = parts->grow, grown = grow ? MIN(1.f, grow * (grow > 0 ? u : u - 1)) : 1; // how much of its width the stroke has
        if (grown <= 0) continue; // it is not there yet, or no longer
        pen.half = s->half * grown;
        if (!s->stroke) outline(p, parts->count); else if (pen.half > .001f) trace(p, parts->count, parts->closed, (Leg *)(s->now + n * 8));
    }
    const Grid g = mask ? (Grid){ mask, cols, rows, x >> 8, y >> 8, 6, (x & 255) > 0, (y & 255) > 0 } : (Grid){ s->fields, (s->w + 15) >> 4, (s->h + 15) >> 4, 0, 0, 4, 0, 0 };
    sweep_(s, top, bottom, limit, &g);
    if (s->runs) retrace(s, top, MIN(s->h, bottom + 1));
}

// ---------- the lens: a piece of clear glass that lies on the picture ----------
// The kernel of an add-on (src/ui/lens-paint.js): it gets its place in memory from JS, see addon in build.sh.
#undef L
#undef F
#undef EVERY
#define L(p) wasm_v128_load(p)
#define F(v) wasm_f32x4_splat(v)
#define EVERY(v) wasm_i16x8_splat((i16)(v))
#define ENTRIES 4 // of the profile per pixel
/**
 * The lens is a rounded rectangle; with corners as large as half of it, a circle or a pill. Everything about a pixel follows from two numbers: how
 * deep it lies inside the outline, and which way the nearest edge is. So there is no map of the lens: it may stand between pixels, grow and stretch
 * for free, and it keeps the same sharpness everywhere.
 * profile: what the glass does at a given depth, ENTRIES per pixel, starting from outer pixels outside the outline. Eight numbers: by how many 1/32
 * of a pixel it bends towards the middle, by how many 1/64 the colours part, the darkness, the gleam on the side of the light and on the opposite
 * one, the arc of light inside the rim (1/32768 each), and two spare ones.
 */
typedef struct {
    float x, y, wide, high, round; // the middle, half of the size and the radius of the corners
    float calm, flat;              // how deep the bent rim reaches, and by how much the middle shrinks the way to its centre (1 = flat glass)
    float lx, ly;                  // towards the light
    float sx, sy, soft, dark;      // the shadow: where it falls, how blurred and how dark it is
    float gx, gy, haze, glow;      // the light that the glass gathers behind it: likewise
    float outer; i32 count; const i16 *profile;
    const u32 *src; i32 row;       // what is seen through the glass: the layer below, or its blurred copy (see frost)
    float zoom, ox, oy, mx, my;    // from a pixel of the image to a pixel of src, and the last place where it may be read
    u32 lamp, tint;                // the colour of the light, and the colour the glass takes where it is dark
    i32 left, top, right, bottom;  // everything that the lens, its shadow and its light touch
    i32 grey;                      // 1 = the colours do not part (data-split="0"), the samples only smooth the rim
} Lens;
/** Four samples of src at any positions: U, V in pixels. Results in rb, ga as in RB and GA. */
#define SAMPLE(U, V, rb, ga) { \
    const v128_t u_ = wasm_i32x4_trunc_sat_f32x4(MUL(wasm_f32x4_pmax(zero, wasm_f32x4_pmin(U, MX)), k256)), v_ = wasm_i32x4_trunc_sat_f32x4(MUL(wasm_f32x4_pmax(zero, wasm_f32x4_pmin(V, MY)), k256)); \
    const v128_t at_ = wasm_i32x4_add(wasm_i32x4_mul(wasm_i32x4_shr(v_, 8), ROW), wasm_i32x4_shr(u_, 8)); \
    const u32 *p0 = src + wasm_i32x4_extract_lane(at_, 0), *p1 = src + wasm_i32x4_extract_lane(at_, 1), *p2 = src + wasm_i32x4_extract_lane(at_, 2), *p3 = src + wasm_i32x4_extract_lane(at_, 3); \
    v128_t p_ = TWO(p0, p1), q_ = TWO(p2, p3); const v128_t a0 = wasm_i32x4_shuffle(p_, q_, 0, 2, 4, 6), a1 = wasm_i32x4_shuffle(p_, q_, 1, 3, 5, 7); \
    p_ = TWO(p0 + row, p1 + row); q_ = TWO(p2 + row, p3 + row); const v128_t b0 = wasm_i32x4_shuffle(p_, q_, 0, 2, 4, 6), b1 = wasm_i32x4_shuffle(p_, q_, 1, 3, 5, 7); \
    const v128_t gu = SHARE(u_), gv = SHARE(v_); \
    rb = HALF(RB); ga = HALF(GA); }
#define SHARE(at) ({ const v128_t f_ = wasm_i32x4_shl(wasm_v128_and(at, i255), 7); wasm_v128_or(f_, wasm_i32x4_shl(f_, 16)); }) // the fraction of a pixel, for both halves of it
#define TWICE(v) ({ const v128_t w_ = v; wasm_v128_or(w_, wasm_i32x4_shl(w_, 16)); }) // four numbers 0..32767, each for both halves of a pixel
#define CLAMP(v, a, b) wasm_f32x4_pmax(a, wasm_f32x4_pmin(b, v))
/** Samples along the bend: how far each lies, in spreads, and how much of red and blue, green and opacity it gives (256 altogether). */
typedef struct { float at; u16 rb[2], ga[2]; } Taste;
static const Taste TASTES[] = {
    { -.6f, { 224, 32 }, { 128, 128 } }, { .6f, { 32, 224 }, { 128, 128 } }, // 2 samples, and 4
    { -1, { 136, 0 }, { 30, 64 } }, { -.34f, { 96, 24 }, { 98, 64 } }, { .34f, { 24, 96 }, { 98, 64 } }, { 1, { 0, 136 }, { 30, 64 } },
    { -.6f, { 128, 128 }, { 128, 128 } }, { .6f, { 128, 128 }, { 128, 128 } }, // the same for a lens that does not part the colours
    { -1, { 30, 30 }, { 30, 64 } }, { -.34f, { 98, 98 }, { 98, 64 } }, { .34f, { 98, 98 }, { 98, 64 } }, { 1, { 30, 30 }, { 30, 64 } },
};
/**
 * Beside the glass: its shadow, and in the shadow the light that has gone through the glass. Both are the lens itself moved away from the light and
 * blurred. bend_y, X and Y as in bevel. The results: dim and glow, 0..32767.
 */
#define BESIDE_ROW const float below_ = Y - g->sy, beyond_ = Y - g->gy, d1_ = MAX(0.f, (below_ < 0 ? -below_ : below_) - g->high + g->round), d2_ = MAX(0.f, (beyond_ < 0 ? -beyond_ : beyond_) - g->high + g->round); \
    const v128_t QS = F(d1_ * d1_), QG = F(d2_ * d2_), SX = F(g->sx), GX = F(g->gx), SOFT = F(g->soft + g->round), HAZE = F(g->haze + g->round), PENUMBRA = F(.5f / g->soft), DIFFUSE = F(.5f / g->haze), DARK = F(g->dark * 32767), GLOW = F(g->glow * 32767), three = hold(F(3));
#define SMOOTH(u) MUL(MUL(u, u), LESS(three, PLUS(u, u)))
#define BESIDE(X, dim, glow) { \
    const v128_t p_ = wasm_f32x4_pmax(zero, LESS(wasm_f32x4_abs(LESS(X, SX)), inner)), q_ = wasm_f32x4_pmax(zero, LESS(wasm_f32x4_abs(LESS(X, GX)), inner)); \
    const v128_t u_ = CLAMP(MUL(LESS(SOFT, wasm_f32x4_sqrt(PLUS(MUL(p_, p_), QS))), PENUMBRA), zero, one), w_ = CLAMP(MUL(LESS(HAZE, wasm_f32x4_sqrt(PLUS(MUL(q_, q_), QG))), DIFFUSE), zero, one); \
    dim = MUL(DARK, SMOOTH(u_)); const v128_t light_ = SMOOTH(w_); glow = MUL(GLOW, MUL(light_, light_)); }
#undef WHOLE
#define WHOLE(v) TWICE(wasm_i32x4_trunc_sat_f32x4(v))
static __attribute__((noinline)) void nearby(const Lens *g, i32 y, i32 from, i32 to) {
    from = MAX(from, 0); // a four that begins before the first column would read what lies in memory before the picture
    const i32 end = MIN(to, CR), start = from + (MAX(0, CL - from) & ~3);
    if (start >= end) return;
    HELD
    const v128_t zero = hold(F(0)), one = hold(F(1)), ladder = hold(wasm_i32x4_const(0, 1, 2, 3)), CX = F(.5f - g->x), inner = F(g->wide - g->round), lamp = wasm_i32x4_splat(g->lamp), lampRB = RB(lamp), lampGA = GA(lamp);
    const float Y = y + .5f - g->y;
    BESIDE_ROW
    const v128_t few = hold(F(8));
    const u32 *b = back + y * W + start; u32 *d = fb + y * W + start;
    for (i32 x = start; x < end; x += 4, b += 4, d += 4) {
        const v128_t X = PLUS(wasm_f32x4_convert_i32x4(wasm_i32x4_add(wasm_i32x4_splat(x), ladder)), CX);
        v128_t dim, glow; BESIDE(X, dim, glow)
        if (!wasm_v128_any_true(wasm_f32x4_gt(PLUS(dim, glow), few))) continue; // what has already been copied from below
        const v128_t k = wasm_v128_xor(WHOLE(dim), held7), l = WHOLE(glow), s = L(b), rb = Q15(RB(s), k), ga = Q15(GA(s), k);
        store_some(d, wasm_v128_or(JOIN(LERP(rb, lampRB, l), LERP(ga, lampGA, l)), wasm_i32x4_splat(0xff000000)), CL - x, end - x);
    }
}
/** The bent rim, from outer pixels outside the outline: pixels from..to-1 of row y. The fours start at from, however the image is cut. */
static __attribute__((noinline)) void bevel(const Lens *g, i32 y, i32 from, i32 to) {
    from = MAX(from, 0); // as in nearby
    const i32 end = MIN(to, CR), start = from + (MAX(0, CL - from) & ~3);
    if (start >= end) return;
    HELD
    const u32 *src = g->src; const i32 row = g->row;
    const v128_t zero = hold(F(0)), one = hold(F(1)), half = hold(F(.5f)), k256 = hold(F(256)), i255 = hold(wasm_i32x4_splat(255)), full = hold(F(32767)), ROW = wasm_i32x4_splat(row);
    const float Y = y + .5f - g->y, bend_y = Y < 0 ? -1 : 1, high = MAX(0.f, Y * bend_y - g->high + g->round);
    const v128_t inner = F(g->wide - g->round), ROUND = F(g->round), QY = F(high * bend_y), QY2 = F(high * high), CX = F(.5f - g->x);
    const v128_t OUTER = F(g->outer), PER = hold(F(ENTRIES)), LAST = F(g->count - 1.01f), profile = wasm_i32x4_splat((i32)g->profile), bends = hold(F(1 / 32.f)), parts = hold(F(1 / 64.f));
    const v128_t LX = F(g->lx), LY = F(g->ly), some = hold(F(.3f)), many = hold(F(1.5f)), almost = hold(F(1e-4f)), third = hold(F(.33f)), most = hold(F(.67f)), faint = hold(EVERY(63));
    const v128_t MX = F(g->mx), MY = F(g->my), ZOOM = F(-g->zoom), FLAT = F(g->flat * g->zoom), U0 = F(g->x * g->zoom + g->ox), V0 = F((g->y + Y * g->flat) * g->zoom + g->oy);
    const v128_t lamp = wasm_i32x4_splat(g->lamp), lampRB = RB(lamp), lampGA = GA(lamp), tint = wasm_i32x4_splat(~g->tint & 0xffffff), tintRB = wasm_i16x8_shl(RB(tint), 7), tintGA = wasm_i16x8_shl(GA(tint), 7), ladder = hold(wasm_i32x4_const(0, 1, 2, 3));
    BESIDE_ROW
    const u32 *b = back + y * W + start; u32 *d = fb + y * W + start;
    for (i32 x = start; x < end; x += 4, b += 4, d += 4) {
        const v128_t X = PLUS(wasm_f32x4_convert_i32x4(wasm_i32x4_add(wasm_i32x4_splat(x), ladder)), CX);
        const v128_t qx = wasm_f32x4_pmax(zero, LESS(wasm_f32x4_abs(X), inner)), far = wasm_f32x4_sqrt(PLUS(MUL(qx, qx), QY2)), depth = LESS(ROUND, far);
        const v128_t in = wasm_f32x4_gt(PLUS(depth, half), zero);
        v128_t rb = zero, ga = zero;
        // What the glass does here.
        const v128_t place = CLAMP(MUL(PLUS(depth, OUTER), PER), zero, LAST), entry = wasm_i32x4_trunc_sat_f32x4(place);
        const v128_t part = WHOLE(MUL(LESS(place, wasm_f32x4_convert_i32x4(entry)), full)), spot = wasm_i32x4_add(profile, wasm_i32x4_shl(entry, 4));
        #define ENTRY(k) ({ const v128_t *e = (const v128_t *)wasm_i32x4_extract_lane(spot, k); LERP(L(e), L(e + 1), wasm_i16x8_shuffle(part, part, 2 * k, 2 * k, 2 * k, 2 * k, 2 * k, 2 * k, 2 * k, 2 * k)); })
        const v128_t e0 = ENTRY(0), e1 = ENTRY(1), e2 = ENTRY(2), e3 = ENTRY(3);
        const v128_t h0 = wasm_i16x8_shuffle(e0, e1, 0, 8, 1, 9, 2, 10, 3, 11), h1 = wasm_i16x8_shuffle(e2, e3, 0, 8, 1, 9, 2, 10, 3, 11);
        const v128_t shape = wasm_i32x4_shuffle(h0, h1, 0, 4, 1, 5), light = wasm_i32x4_shuffle(h0, h1, 2, 6, 3, 7);
        const v128_t bend = MUL(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(shape)), bends), spread = MUL(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(shape)), parts);
        // The direction of the nearest edge.
        const v128_t inv = wasm_f32x4_div(one, wasm_f32x4_pmax(far, almost)), nx = wasm_v128_or(MUL(qx, inv), wasm_v128_and(X, hold(F(-0.f)))), ny = MUL(QY, inv);
        if (wasm_v128_any_true(in)) {
            const v128_t U = PLUS(U0, MUL(X, FLAT)), gx = MUL(nx, ZOOM), gy = MUL(ny, ZOOM), wide = wasm_v128_and(spread, in);
            // Where the glass bends strongly, neighbouring pixels see distant places, and the colours part. Several samples along the bend do both at
            // once: they blur what would otherwise flicker, and each takes its own share of the colours.
            if (!wasm_v128_any_true(wasm_f32x4_gt(wide, some))) SAMPLE(PLUS(U, MUL(gx, bend)), PLUS(V0, MUL(gy, bend)), rb, ga)
            else {
                rb = ga = EVERY(128);
                const i32 four = wasm_v128_any_true(wasm_f32x4_gt(wide, many)) * 2;
                for (const Taste *q = TASTES + g->grey * 6 + four, *last = q + 2 + four; q < last; q++) {
                    const v128_t s = PLUS(bend, MUL(spread, F(q->at))); v128_t rb_, ga_;
                    SAMPLE(PLUS(U, MUL(gx, s)), PLUS(V0, MUL(gy, s)), rb_, ga_)
                    rb = wasm_i16x8_add(rb, wasm_i16x8_mul(rb_, wasm_v128_load32_splat(q->rb))); ga = wasm_i16x8_add(ga, wasm_i16x8_mul(ga_, wasm_v128_load32_splat(q->ga)));
                }
                rb = wasm_u16x8_shr(rb, 8); ga = wasm_u16x8_shr(ga, 8);
            }
        }
        if (wasm_v128_any_true(wasm_f32x4_lt(depth, half))) { // the edge: a pixel partly covered by the glass
            v128_t dim, glow; BESIDE(X, dim, glow)
            const v128_t s = L(b), k = wasm_v128_xor(WHOLE(dim), held7), l = WHOLE(glow), cover = WHOLE(MUL(full, CLAMP(PLUS(depth, half), zero, one)));
            const v128_t rb0 = Q15(RB(s), k), ga0 = Q15(GA(s), k), rb1 = LERP(rb0, lampRB, l), ga1 = LERP(ga0, lampGA, l);
            rb = LERP(rb1, rb, cover); ga = LERP(ga1, ga, cover);
        }
        const v128_t rest = wasm_i32x4_shuffle(wasm_i16x8_shuffle(e0, e1, 4, 12, 5, 13, 6, 14, 7, 15), wasm_i16x8_shuffle(e2, e3, 4, 12, 5, 13, 6, 14, 7, 15), 0, 4, 1, 5);
        if (wasm_v128_any_true(wasm_i16x8_gt(wasm_v128_or(light, rest), faint))) { // deep inside there is neither light nor shadow
            const v128_t facing = MUL(half, PLUS(MUL(nx, LX), MUL(ny, LY))), a1 = PLUS(half, facing), a2 = LESS(half, facing), s1 = MUL(a1, a1), s2 = MUL(a2, a2); // 1 towards the light, 0 away from it, and the other way round
            // The inner shadow falls from the rim that stands between the light and the glass; a third of it goes all the way round.
            const v128_t murk = WHOLE(MUL(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(light)), PLUS(third, MUL(a1, most))));
            rb = Q15(rb, wasm_i16x8_sub(held7, Q15(murk, tintRB))); ga = Q15(ga, wasm_i16x8_sub(held7, Q15(murk, tintGA)));
            const v128_t n1 = MUL(s1, s1), n2 = MUL(s2, s2), f1 = MUL(n1, n1), f2 = MUL(n2, n2), low = wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(rest)), top = wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(rest));
            // The line of light along the rim runs far round; the arc inside it is short and thins out at both ends, more of it on the lit side.
            const v128_t line = PLUS(MUL(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(light)), n1), MUL(low, n2)), arc = MUL(top, PLUS(MUL(f1, f1), MUL(half, MUL(f2, f2))));
            const v128_t gleam = WHOLE(wasm_f32x4_pmin(full, PLUS(line, arc)));
            rb = LERP(rb, lampRB, gleam); ga = LERP(ga, lampGA, gleam);
        }
        store_some(d, wasm_v128_or(JOIN(rb, ga), wasm_i32x4_splat(0xff000000)), CL - x, end - x);
    }
}
/** The calm middle: the glass only enlarges a little, so all the pixels of a row lie on one row of the source. First that row, and then along it. */
static __attribute__((noinline)) void middle(const Lens *g, i32 y, i32 from, i32 to, u32 *line) {
    const i32 end = MIN(to, CR), start = from + (MAX(0, CL - from) & ~3);
    if (start >= end) return;
    HELD
    const i16 *last = g->profile + (g->count - 1) * 8;
    const float step = g->flat * g->zoom, u0 = (g->x + (.5f - g->x) * g->flat) * g->zoom + g->ox;
    const i32 V = (i32)(MAX(0.f, MIN(g->my, (g->y + (y + .5f - g->y) * g->flat) * g->zoom + g->oy)) * 256);
    #define ALONG(x) ((i32)(MAX(0.f, MIN(g->mx, u0 + (x) * step)) * 256))
    const i32 a = ALONG(start) >> 8, n = (ALONG(end + 3) >> 8) + 2 - a;
    const u32 *p = g->src + (V >> 8) * g->row + a;
    if (V & 255) {
        const v128_t gv = EVERY((V & 255) << 7);
        for (i32 i = 0; i < n; i += 4) { const v128_t s = L(p + i), t = L(p + i + g->row); wasm_v128_store(line + i, JOIN(LERP(RB(s), RB(t), gv), LERP(GA(s), GA(t), gv))); }
        p = line;
    }
    const v128_t zero = hold(F(0)), k256 = hold(F(256)), i255 = hold(wasm_i32x4_splat(255)), ladder = hold(wasm_i32x4_const(0, 1, 2, 3)), MX = F(g->mx), STEP = F(step), U0 = F(u0);
    const v128_t tint = wasm_i32x4_splat(~g->tint & 0xffffff), murk = EVERY(last[2]), keepRB = wasm_i16x8_sub(held7, Q15(murk, wasm_i16x8_shl(RB(tint), 7))), keepGA = wasm_i16x8_sub(held7, Q15(murk, wasm_i16x8_shl(GA(tint), 7)));
    p -= a; u32 *d = fb + y * W + start;
    for (i32 x = start; x < end; x += 4, d += 4) {
        const v128_t u = wasm_i32x4_trunc_sat_f32x4(MUL(CLAMP(PLUS(U0, MUL(wasm_f32x4_convert_i32x4(wasm_i32x4_add(wasm_i32x4_splat(x), ladder)), STEP)), zero, MX), k256)), at = wasm_i32x4_shr(u, 8), gu = SHARE(u);
        const v128_t s = TWO(p + wasm_i32x4_extract_lane(at, 0), p + wasm_i32x4_extract_lane(at, 1)), t = TWO(p + wasm_i32x4_extract_lane(at, 2), p + wasm_i32x4_extract_lane(at, 3)), a0 = wasm_i32x4_shuffle(s, t, 0, 2, 4, 6), a1 = wasm_i32x4_shuffle(s, t, 1, 3, 5, 7);
        v128_t rb = LERP(RB(a0), RB(a1), gu), ga = LERP(GA(a0), GA(a1), gu);
        if (last[2]) { rb = Q15(rb, keepRB); ga = Q15(ga, keepGA); }
        store_some(d, JOIN(rb, ga), CL - x, end - x);
    }
}
/** Half of the width of the lens, grown by more pixels on every side, on a row that lies up from its middle; 0 = it is not there. */
static float across(const Lens *g, float up, float more) {
    const float over = (up < 0 ? -up : up) - g->high + g->round, reach = g->round + more;
    return over > reach ? 0 : g->wide - g->round + (over > 0 ? __builtin_sqrtf(reach * reach - over * over) : reach);
}
/** line: room for a row of the source. */
void lens(const Lens *g, u32 *line) {
    for (i32 y = MAX(CT, g->top); y < MIN(CB, g->bottom); y++) {
        // From the outside to the middle, where every part costs less than the rim: the shadow with the light, the rim, the calm glass.
        const float Y = y + .5f - g->y, dim = g->dark > 0 ? across(g, Y - g->sy, g->soft) : 0, glow = g->glow > 0 ? across(g, Y - g->gy, g->haze) : 0;
        const float rim = across(g, Y, g->outer), calm = (Y < 0 ? -Y : Y) < g->high - g->calm ? across(g, Y, -g->calm) : 0;
        i32 left = g->right, right = g->left, a, b;
        if (dim > 0) { left = MIN(left, (i32)(g->x + g->sx - dim)); right = MAX(right, (i32)(g->x + g->sx + dim) + 1); }
        if (glow > 0) { left = MIN(left, (i32)(g->x + g->gx - glow)); right = MAX(right, (i32)(g->x + g->gx + glow) + 1); }
        if (left < g->left) left = g->left;
        if (right > g->right) right = g->right;
        if (rim <= 0) { nearby(g, y, left, right); continue; }
        a = (i32)(g->x - rim); b = (i32)(g->x + rim) + 1; // a corner may be cut off here only where the profile ends
        nearby(g, y, left, a);
        nearby(g, y, b, right);
        const i32 c = (i32)__builtin_ceilf(g->x - calm - .5f), d = (i32)__builtin_floorf(g->x + calm - .5f) + 1;
        if (calm <= 0 || c >= d) { bevel(g, y, a, b); continue; }
        bevel(g, y, a, c); middle(g, y, c, d, line); bevel(g, y, d, b);
    }
}
/**
 * Frosted glass: a blurred copy of the picture under it. Every point of out is the average of a size×size square of the image (1, 2, 4 or 8), on a
 * grid that stands still on the image, so nothing flickers while the glass travels; then so many 1-2-1 blurs along both axes. x, y: which square is
 * the first.
 */
void frost(u32 *out, i32 x, i32 y, i32 cols, i32 rows, i32 size, i32 times, u32 *line) {
    HELD
    const i32 bits = size == 1 ? 0 : size == 2 ? 2 : size == 4 ? 4 : 6; const v128_t round = EVERY(size * size / 2), two = EVERY(2);
    for (i32 r = 0; r < rows; r++) for (i32 c = 0; c < cols; c++) {
        v128_t rb = EVERY(0), ga = rb;
        for (i32 i = 0; i < size; i++) {
            const u32 *p = back + MAX(0, MIN(H - 1, (y + r) * size + i)) * W;
            const i32 from = (x + c) * size;
            if (size > 2 && from >= 0 && from + size <= W) { for (i32 k = 0; k < size; k += 4) { const v128_t s = L(p + from + k); rb = wasm_i16x8_add(rb, RB(s)); ga = wasm_i16x8_add(ga, GA(s)); } continue; }
            for (i32 k = 0; k < size; k++) { const v128_t s = wasm_v128_load32_zero(p + MAX(0, MIN(W - 1, from + k))); rb = wasm_i16x8_add(rb, RB(s)); ga = wasm_i16x8_add(ga, GA(s)); }
        }
        #define FOLD(v) { v = wasm_i16x8_add(v, wasm_i32x4_shuffle(v, v, 2, 3, 0, 1)); v = wasm_i16x8_add(v, wasm_i32x4_shuffle(v, v, 1, 0, 3, 2)); v = wasm_u16x8_shr(wasm_i16x8_add(v, round), bits); }
        FOLD(rb) FOLD(ga)
        wasm_v128_store32_lane(out + r * cols + c, JOIN(rb, ga), 0);
    }
    #define SOFTEN(p, q, r) JOIN(wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_add(RB(p), RB(r)), wasm_i16x8_add(wasm_i16x8_shl(RB(q), 1), two)), 2), wasm_u16x8_shr(wasm_i16x8_add(wasm_i16x8_add(GA(p), GA(r)), wasm_i16x8_add(wasm_i16x8_shl(GA(q), 1), two)), 2))
    for (; times > 0; times--) {
        for (i32 r = 0; r < rows; r++) {
            u32 *p = out + r * cols;
            __builtin_memcpy(line + 1, p, cols * 4); line[0] = p[0]; line[cols + 1] = p[cols - 1];
            for (i32 c = 0; c < cols; c += 4) { const v128_t s = SOFTEN(L(line + c), L(line + c + 1), L(line + c + 2)); if (cols - c >= 4) wasm_v128_store(p + c, s); else store_part(p + c, s, cols - c); }
        }
        __builtin_memcpy(line, out, cols * 4); // the row above, as it was
        for (i32 r = 0; r < rows; r++) {
            u32 *p = out + r * cols; const u32 *next = r + 1 < rows ? p + cols : p;
            for (i32 c = 0; c < cols; c += 4) { const v128_t was = L(p + c), s = SOFTEN(L(line + c), was, L(next + c)); if (cols - c >= 4) { wasm_v128_store(p + c, s); wasm_v128_store(line + c, was); } else { store_part(p + c, s, cols - c); store_part(line + c, was, cols - c); } }
        }
    }
}
