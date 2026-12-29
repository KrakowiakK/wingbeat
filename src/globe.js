// A rotating planet.
export const KERNEL = '\0asm\0\0\0`\r\0`\0envmemory\0\0Aglobe\0\0dense\0\nÌá{{~#\0AÀ\0k!\r@A\0(  k"A\0 A\0J"Aðÿÿÿq" A\0(( k"  H"N\r\0 A\0(, 	k"  H! \0 \nAlj" Al"k!  A\0($ 	k"\0A\0 \0A\0J"l"\0At"j!  j!  \0Atj!A\0("\0A\0(" 	 jlAt At"jj! At! At! At! Aj!  Aj!! \0 j!" AjAu!# Atý!$  Avký!%ý\0\0\0\0\0\0\0\0!&ý\0\0\0ÿ\0\0\0ÿ\0\0\0ÿ\0\0\0ÿ!\x27ýÿ\0ÿ\0ÿ\0ÿ\0ÿ\0ÿ\0ÿ\0ÿ\0!( (ýM!) AH!*@ Aj!+@  N\r\0  +  +H!,    K"-Av!. \r -AðÿÿÿqAtk!/ \rA\0 -AtA@qkj!0 !1 !2 !3 !4 !5@ ,  5Atj"6." , H!7 - 6.\0" - J"8!  5 l"9Atj!:@@ \n  5 #l .jAtj".\0j H\r\0 ! ! \n .j H\r\0 ! /!:  7N\r\0      H"   H"   H -  8"k! 4 At"j! 0 j!@  (\0"\0A\0  \0An !p \nj Ik6\0 Aj! Aj! Aj"\r\0 ! /!:@ Aj" 7J\r\0 -  8"At!8 1 At"j!\0 2 j!; :! 3!@   8j"Aj(\0j  (\0jý]\0\0ýW\0\0"<AýÍ  Aj(\0j  Aj(\0jý]\0\0ýW\0\0"=AýÍý\r\0	\n">Aý < =ý\r\0	\n"<Aý"=ý $ý =ý \0ý]\0\0"= =ý\r\0\0"=ý )ýN ( >ýN ( <ýN"<ý $ý <ý =ýAýýP \x27ýP!< Aj!@@ *\r\0  6.H\r\0  6.L\r & % ;ý]\0\0ýAý"= =ý\r\0\0"=Aý =ý"=ý">  8jý\0\0\0"?Aýý = <Aýýý )ýN > ? (ýNý = < (ýNýýAýýP \x27ýP!<  8j <ý\0\0 Aj! \0Aj!\0 ;Aj!; Aj! Aj!@ ! @ 7L\r\0 Aj!@ 7 L\r\0 " 5 	j lAtj!  : At"8j"\0AA\0 7 k"AJj(\0j  \0(\0j)\0\0"AýýW\0\0"<AýÍ  \0AA\0 AJj(\0jý]\0\0 Aý"=AýÍý\r\0	\n">Aý < =ý\r\0	\n"<Aý"=ý $ý =ý  9At"j At"\0jý]\0\0"= =ý\r\0\0"=ý )ýN ( >ýN ( <ýN"<ý $ý <ý =ýAýýP \x27ýP!<@@ *\r\0  6.H\r\0  6.L\r %  j \0jý]\0\0ýAý"= =ý\r\0\0"=Aý =ý!=  8j!@@ AG\r\0 ý\0\0\0!> ý\\\0\0!> AH\r\0  >ýV\0!> AF\r\0  >ýV\0!> >Aý & =ý"?ý = <Aýýý )ýN ? > (ýNý = < (ýNýýAýýP \x27ýP!<  8j!@ AG\r\0  <ý\0\0  <ýZ\0\0\0 AH\r\0  <ýZ\0 AF\r\0  <ýZ\0 1 j!1 2 j!2 3 j!3 4 j!4 5Aj"5 G\r\0  Aj!  +! + H\r\0æ	@ AH\r\0A\0! A\0H\r\0 AtAj"A AJ! AlAj! At"A\0 A\0JAj!@ \0 Av lAtj! \0 Aj"Av lAtj!	A\0! !\n@ \n  Av pAt"jý\\\0\0 	 Aj"Av pAt"jý\\\0\0ý{  jý\\\0\0 	 jý\\\0\0ý{ý{ýZ\0\0\0 \nAj!\n  G\r\0  j!  G\r\0';
export const LOOSE = [995,64,446,80];

export function createEffects(the) {
    const { K, memory, alloc, brief, release, clamp, W, H, TW, TH, cols, tiles, NUDGE, covering, fill, light_, move } = the;
    return {
        globe(p, n, stage) {
            const size = Math.round((p.area[2] - p.area[0]) / 2) * 2;
            const [tw, th] = [p.map.width, p.map.height];
            const wide = tw * 2 + 1;
            const tex = alloc(wide * (2 * th - 1) * 3);
            brief(() => { // the map at normal density is needed only for a moment
                const once = alloc(tw * th * 4);
                new Uint8Array(memory.buffer, once, tw * th * 4).set(p.map.data);
                K.premultiply(once, tw * th);
                K.dense(once, tw, th, tex);
            });
            const strips = Math.ceil(size / 16);
            const seams = alloc(size * strips * 4); // the smallest and the largest column of the map in every 16 pixels of a row
            const seam = new Int16Array(memory.buffer, seams, size * strips * 2).map((_, i) => (i % 2 ? -1 : 32767));
            const [spot, glow, blend, rim] = [alloc(size * size * 4), alloc(size * size * 2), alloc(size * size * 2), alloc(size * 8)];
            const m = { spot: new Uint32Array(memory.buffer, spot, size * size), glow: new Uint16Array(memory.buffer, glow, size * size), blend: new Uint16Array(memory.buffer, blend, size * size), rim: new Int16Array(memory.buffer, rim, size * 4) };
            const lean = (p.angle || 0) * Math.PI / 180;
            const sun = p.sun || [-.55, -.45, .7];
            const long = Math.hypot(...sun);
            for (let j = 0; j < size; j += 1) {
                const edge = [size, 0, size, 0];
                for (let i = 0; i < size; i += 1) {
                    const [x, y] = [(i + .5) / size * 2 - 1, (j + .5) / size * 2 - 1];
                    const r = Math.hypot(x, y);
                    const k = j * size + i;
                    const full = clamp((1 - r) * size / 2 + .5, 0, 1);
                    if (!full) continue;
                    for (const q of full === 1 ? [0, 2] : [0]) { edge[q] = Math.min(edge[q], i); edge[q + 1] = i + 1; }
                    const z = Math.sqrt(Math.max(0, 1 - r * r));
                    const [u, v] = [x * Math.cos(lean) + y * Math.sin(lean), y * Math.cos(lean) - x * Math.sin(lean)];
                    const lit = clamp((x * sun[0] + y * sun[1] + z * sun[2]) / long * 1.15 + .12, 0, 1);
                    // The visible half is always half of the circumference, from -¼ to ¼; the kernel adds the rotation.
                    const column = clamp(Math.round((Math.atan2(u, z) / (2 * Math.PI) + .25) * tw * 2), 0, tw);
                    m.spot[k] = (Math.round((Math.asin(clamp(v, -1, 1)) / Math.PI + .5) * (th - 1) * 2) * wide + column) * 3;
                    const q = (j * strips + (i >> 4)) * 2;
                    seam[q] = Math.min(seam[q], column); seam[q + 1] = Math.max(seam[q + 1], column);
                    m.glow[k] = 256 * (.05 + .95 * lit ** .85);
                    m.blend[k] = 256 * full;
                }
                m.rim.set(edge, j * 4);
            }
            new Int16Array(memory.buffer, seams, seam.length).set(seam);
            release(p.map.data);
            p.map = null;
            const drawn = { spin: -1, x: NaN, y: NaN, alpha: 0 };
            const map = alloc(tiles);
            const cover = covering(map);
            const self = {
                box: [0, 0, 0, 0],
                mark(t, dt, force) {
                    const shift = move(n, p);
                    const [spin, x, y, alpha] = [-t / p.every, Math.round(p.area[0] + shift[0]), Math.round(p.area[1] + shift[1]), Math.round(light_(n) * 256)];
                    if (!force && x === drawn.x && y === drawn.y && alpha === drawn.alpha && Math.abs(spin - drawn.spin) * Math.PI * size < NUDGE * the.ease) return;
                    if (self.box[2] && (x !== drawn.x || y !== drawn.y)) disc(self.box);
                    if (x !== drawn.x || y !== drawn.y || alpha !== drawn.alpha) {
                        const [cx, cy, r] = [x + size / 2, y + size / 2, size / 2 - 2];
                        const far = (a, b, c) => Math.max(Math.abs(a - c), Math.abs(b - c)) ** 2;
                        const list = cover.list;
                        for (let i = 0; i < tiles; i += 1) { const [a, b] = [i % cols * TW, Math.floor(i / cols) * TH]; list[i] = alpha === 256 && far(a, Math.min(W, a + TW), cx) + far(b, Math.min(H, b + TH), cy) < r * r ? 1 : 0; }
                    }
                    Object.assign(drawn, { spin, x, y, alpha });
                    disc(self.box = [x, y, x + size, y + size]);
                },
                map,
                cover,
                draw() {
                    if (!drawn.alpha) return;
                    const turn = ((drawn.spin - .25) % 1 + 1) % 1 * tw * 2;
                    K.globe(tex, spot, seams, tw * 2, glow, blend, rim, size, drawn.x, drawn.y, Math.floor(turn), Math.floor(turn % 1 * 256), drawn.alpha);
                },
            };
            const disc = ([x, y, x1]) => { // only the tiles under the circle, without the corners
                const r = (x1 - x) / 2;
                for (let k = Math.floor(y / TH) * TH; k < y + 2 * r; k += TH) {
                    const near = clamp(y + r, k, k + TH) - y - r;
                    const half = Math.sqrt(Math.max(0, r * r - near * near)) + 1;
                    fill(stage, [x + r - half, k, x + r + half, k + TH]);
                }
            };
            return [self];
        },
    };
}
