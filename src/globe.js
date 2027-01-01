// A rotating planet.
export const KERNEL = '{z{{{zcynüüüüüüüüüüüüü{wüüüü{ylzx\ru	y{zxxy{zuszüz:ûëxptjyv{{v\r{zq¯kymudüu\0iüw\0züzýX{:»{Zny;:{Sy[[sYm:{[m:{1`Yl:|||t\nYm[t:{SyS[sYk[t[k3`Yj-n{[t:{SyO[rYi[t[i3`Zh[{[q:xYg[x:xYfZe[w[t:{SyW[rY{:{[{:{1`YdY{:zYiZc[v[iZb[z[{:yZa:{SykY{:{SycY`[r[d:y[s:yYsZ_[t:zZ^[`:yZ][t:yZ\\[m:kZ[[x:zZZ[{[sZY[t:l:wZX[p:t~kZW[o[o:s~kZV~o{z{z{z{z{z{z{z{zZU~o{{{|{{{|{{{|{{{|ZT~o|{|{|{|{|{|{|{|{ZS[S~.ZR[o:ûy3ZQx;[m:kZPy;[d[h-n{[j[P[j[P3`ZO[l[m[l[m0`YN:wZM[n[N:|||t\n:yZL[n:{[N:y:;\nZK[cZJ[bZI[_ZH[aZG[dZFx;[O[u[F:xYEMzyYo[O[o3`ZD[N[EMz{Yi[N[i1YC`Zs[z[F[tYB:yZAy;y;[q[y[F[X[M:yYpMz{[x3n{[eZmozp[gZm[q[pMzy[x3n{[gZm[LZA[s[D-n{[t[[[t[[3`Ym[k[m[k3`Ym[o[m[o3`[N[i[C`YmZp[G[m:yYoZm[K[oZox;[o[mSy{Y{:{[f[{:x\r[Z[q[x2`Ey{[m:wZm[o:wZo[p:üYpn{p[gZm[LZApy;[s:wYp[D1n{[N[i[C`Yp:yZC[J[p:zYsZ{[I[sZ@[AZi[HZox;[m[i[CYs:wSy{[m[sSy{~{{~${{zY?:c~®z[m[s:oSy{[m[s:sSy{~{{~${{zY>:c~®z~n{zyxsrqpkjihcba`Y=:s~îz[?[>~n{zyxsrqpkjihcba`Y?:s~îzY>~êz[W~ùz[>~íz[{~{{Y>[>~n{z{zyxyxwvwvututY>~æz[R~-[S[=~-[S[?~-Y?~êz[W~ùz[?~íz[>~æz:s~îz~+[T~+Z?[p:wZsy;y;[Qn{[p[EMzw3n{[s[EMzu/nzp[U[V[@~{{~æz:s~îzY>[>~n{z{zyxyxwvwvututY>:t~îz[>~ízY>~êzY=[o[C~{{{Y<:s~îz~æz[>[?:s~îz~æz~íz[R~-[=[<[S~-~æz[>[?[S~-~æz~íz:s~îz~+[T~+Z?p[o[C[?~p{{[i:kZi[{:sZ{[@:sZ@[o:kZo[p:sZ;[sZp[;[D/n{p[s:wZppy;[D[s/n{[Y[F[r[`:yZi[m[A[s:yYCY{:w:{[D[sYo:z1`Sy{[m[{Sy{R{{Y:~i~${{zY?:c~®z[m[{:s:{[o:y1`Sy{~{{[:~]zY>:c~®z~n{zyxsrqpkjihcba`Y=:s~îz[?[>~n{zyxsrqpkjihcba`Y?:s~îzY>~êz[W~ùz[>~íz[w[B:zYm[s:zY{~{{Y>[>~n{z{zyxyxwvwvututY>~æz[R~-[S[=~-[S[?~-Y?~êz[W~ùz[?~íz[>~æz:s~îz~+[T~+Z?y;y;[Qn{[s[EMzw3n{[p[EMzu/nzp[V[v[m[{~{{~æz:s~îzY>[>~n{z{zyxyxwvwvututY>:t~îz[>~ízZ>[i[CZmy;y;[o:w4n{[m~{{{Z=ozp[m~{{Z=[o:y3n{[m[=~%{wzZ=[o:y5n{[m[=~%{syZ=p[=:s~îz[U[>~êzY<~æz[>[?:s~îz~æz~íz[R~-[<[=[S~-~æz[>[?[S~-~æz~íz:s~îz~+[T~+Z?p[i[CZmy;[o:w4n{[m[?~p{{ozp[m[?~!{{{[o:y3n{[m[?~!{wz[o:y5n{[m[?~!{syp[J[^ZJ[I[^ZI[H[]ZH[G[\\ZG[F:zYF[h4n{pp[[:kZ[[PZm[P[j3n{pppzzrüy;[y:z3n{:{Zw[z:{3n{[y:z:üYy:z[y:z1`Zv[z:u:xZu[z:zYy:{[y:{1`:zZtx;[{[w:z[z:yZs[{[w:zYw:z[z:yZr:{Zy[xZqx;[q[s[y:z[z:yYp~{{[r[y:zYy:z[z:yYo~{{~\0[s[o~{{[r[p~{{~\0~\0~!{{{[q:xZq[t[y4n{p[x[uZx[w[v4n{ppp';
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
