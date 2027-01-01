/*
 * The pixel painter: scenes on an opaque background are composed by our own WebAssembly SIMD code, not by the browser's canvas.
 *
 * Without a graphics card a canvas pays dearly for every pixel pasted at a fractional position. Here the image is a plain array in memory: we compute
 * it ourselves and hand it to the browser ready. That is why effects a canvas cannot do (water reflecting the scene, an aurora, a fluid, tens of
 * thousands of specks) cost as much as a few sprites.
 *
 * The rule: compute once, use many times, and paint only when the difference can be seen at all.
 *   - the screen is divided into 64×16 tiles, and only those in which something moved are painted, and only in the visible part;
 *   - a movement smaller than a fraction of a pixel and a colour change below one level of 255 wait until they add up;
 *   - whatever lies under water or under a swarm has a layer of its own, so it need not be composed anew every frame.
 *
 * painter.js loads this file, in a worker, so nothing may be imported here. The kernel (kernel/kernel.c) paints the sprites here, and whatever
 * computes the effects lies together with them in separate files and arrives only when needed.
 */
export const KERNEL = '{z{{{zp{{wüüüü{yüü{vüüüüüzüsüüüüüüüü{püüüüüüüüüüü{oüüüüüüüþþþüü{küüüüüüüþþþþþþüüü{xüüü{wüüüüzüyüüz\0ylzx\ru	y{zxef{zz{yxwvwwuztzsssszrqutzüz:ÛCptÑzhu	{zw{yt		{xp	{ws	\r{vu	{uv{tu{st\r{ru	{qw{pu\r{ow\r{nu{mw{lv\n{kv	{jw{is\r	{hsz{q fo{:ûS:{:[p{p{:{[yEyc:{[yEyóS:{[xEy_:{[xEyïS:{[{Eyk:{:{Ey[:{:{EyW:{:{EyëS:{:{EyçS:{[yEyS:{[{EyûS:{[yEyãS:{[zEyg:{[xEyO:{[zEy÷S:{[xEyßSp	{:{[{:{[{:{1`Y{Ey[:{[{EyçS:{[z:{[z:{1`Y{EyW:{[{EyëS:{:{SyóSY{[y[{[y3`Y{EyS:{[{EyãS:{:{SyïSY{[x[{[x3`Y{EyO:{[{EyßSpåzzuüy;:{SyãSY{:{SyçSYz/n{:{SyßSYy:{SyëSYx/n{[x:{SyóSYw:y[z:yZv[y[xZx[w:yZy[{[z:yZz:{Sy÷SZ{:{SyûSZwx;y;[z6n{[w[v[{[v[zq{{p[v[yZv[x:üYxn{pppÝzzyüy;[z6n{x;y;y;[{Sy{Yy:cYx6n{[x:|z5nz[y:ûûû\n[y:|z\n[x:|{:||x\n:|z\r	[y:s:|z\n[x:|{:||x\n:|z\r:s	[y:k:|z\n[x:|{:||x\n:|z\r:k	Zxp[{[xEy{p[{:wZ{[z:üYzn{pppØszhüy;y;[y:z-n{:{Zvozp[z:z3Zu:{Zv:{Ztx;y;[w6n{[x[t:y[vEy{py;[un{[t:yZs:{Zrx;y;[t[{[r:wYqMzq/n{[t[qMzm-n{[qMzs:zYp[qMzoYo-n{[s[qSywYn[qSy{Ym:ÿZl:{[oZk:{[n:yZjx;[m[p:yYqZn[l[qZqy;x;[qSy{Yi[q:wYhSy{Yg	[q[jYq:wSy{Yf	[qSy{Yq	nz[n:wZn[hZq[p:zYp[o3n{oxpp[pZey;y;y;y;y;y;[i[g\n[f\n[q\n:ûûû2n{[pZey;[p[o-n{[pZex;[i[q\n[nSy{Yi\n[n[jSy{Yq\n:ûûû2nz[n:wZn[e:zYe[o3n{p[oZep[e[p:p1nzp:{Zq[e[o-nx:{Zi:{[eZh[l[e:yZn:{Zgx;y;y;[nYqSy{Yf[q:wYnSy{Ye	[q[jYq:wSy{Yd	[qSy{Yq	n{[i:zZq:{Zg[i:s-nw[qZiozp:{Ziy;[f[e\n[d\n[q\n:ûûû,n{:{Zgozp[g:d-nw[g:zZgp[k[h:üYh4n{p[oZe[iZqoxp[e[p/nx[pZfx;[e[p:zYq[e[q1`Zg[l[p:yZq[pZhy;x;[q:wYiSy{Yn[qSy{4nz[n[q[jYq:wSy{4nz[n[qSy{4nz[iZq[g[h:zYh4n{p[gZhpy;y;[h[p:k3n{y;[p[f/n{y;[w6n{[w[v:xYq[r@zu[q:z@zw[q[p@zy[q[f@z{p[v:zZvpy;[w6n{[w[v:xYq[r@zu[q:úy@zw[q[h@zy[q[p@z{p[v:zZv[hZf[hZpozp[h:zZppy;[p[e3Yqn{[f[e-n{y;[w6n{[w[v:xYn[r@zu[n:z@zw[n[e@zy[n[f@z{p[v:zZvp[qn{owpp:z[hZeozp:{Zq:{[g[hZepy;[w6n{[w[v:xYn[r@zu[n:{@zw[n[e[q@zy[n[p@z{p[v:zZvp[eYp[o3n{pp[r:zYr[z4n{pp[t:zYt[y4n{ppy;[w6n{[x[y:y[vEy{p[vpèerx\0qüy\0qüz\0xüz\0züv\0~oxxxxttttppppllllZs~o|ü|ü|ü|ü|ü|ü|ü|üZr~o|{|{|{|{|{|{|{|{Zqy;:{SyëSYp[v:sYo:zYn[p[n1`Ym:{SyßSYp[o[zYz[p[z3`Yl-n{:{SyóSYk:yZj:{SyûSYi[k[m:yZh[v:|z\nYg:t~kZf[u:t~kZe:{SyãSZd:{SyçSZc[u:ûy4Zbx;[m[oZa[wZvy;[t6n{[t[a:yYvSy{Yz[w[v:ÿSy{[z[g:sZvpy;[y[a:yYzSy{Yp[z:wSy{Yz-n{[v:sZ`[x[z:xZ_[g:{4[v:|z\nY^:{4\nZ][^[g	Z\\[x[p:xZn[i[k[m:yZ[[^:t~kZZx;y;[d[`[nMzyYv[d[v3`YY[c[`[nMz{Yv[c[v1`Yp/n{[p[`[{[nMzu:wYvSywYX[a:y[vSy{ZW[[[p:yYzZvy;[bn{[nN{v:|z\n6n{[WSy{ZWy;[Y[pYz:w3n{[W~jZVx;[v[V~p{{[v:kZv[zYp:ÿZz[p:t0n{pp[z6nz[v[WE{{[z:y3nz[v[WE{w[z:y5nz[v[WE{sozpy;[bn{[nN{w:|z\n6n{[Y[pZzy;[\\n{[z:yYz6ny[v[W[zq{{oyp[z:z3nz[W:ÿYY[X:yZX[h[p:yZU:{Zvx;[X[vZp[Y[vYW:w~{{{YT:s~îzZV[T[q~-ZTy;y;y;[^n{[g6ny[p:w~{{{YS[q~-ZR[S:s~îzZSozp[W~{{{YR:s~îz[V~êz[Z~ùz[V~ízZV[R[q~-[T~êz[Z~ùz[T~ízZT[g6nz[p~{{{YR:s~îz[p:w~{{{YQ:s~îzYS~êz[Z~ùz[S~ízZS[R[q~-[Q[q~-YR~êz[Z~ùz[R~ízZRp[S[V~êz[f~ùz[V~ízZV[R[T~êz[f~ùz[T~ízZTp[U[vZp[T[V:s~ðz~+ZVy;[z:x0n{[p[V~!{{{[z:z5nx[p:w[V~!{{z[z:y5nx[p:s[V~!{{yoxp[p[V~p{{[v:kZv[z:w1Zp[z:ÿZz[pn{oypp[Y[pZv[X:yZXy;[]6n{[v:z3nz[W:ÿYY[XZX[h[p:yZU:{Zzy;x;y;[Y[zYp~{{{YV[p:w~{{{YT~+[X[zYp:w~{{{YR~+[p~{{{YS~+~(6n{[U[zZp[R:s~îzYQ[V:s~îz[T:s~îzYP~êz[Z~ùz[P~ízYP~êz[S:s~îz[Q~êz[Z~ùz~íz[f~ùz[P~ízYQ[e~ùz[Q[u:ûy3YW`:s~ðz[R[q~-YR[V[q~-[T[q~-YV~êz[Z~ùz[V~ízYV~êz[S[q~-[R~êz[Z~ùz~íz[f~ùz[V~ízYV[e~ùz[V[W`~+ZV[v:w2ny[p[V[p~{{{YT:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~~p{{p[z:kZz[v:w1Zp[v:ÿZv[pn{oxpp[p~{{ZTy;[v:z5Yzn{[p:w[T~%{{zZT[v:y5n{[p:s[T~%{{yZTp[p[V[T:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~YV~!{{{[znz[p:w[V~!{{z[v:y5nz[p:s[V~!{{yozpy;[^6n{[v:z3nz[Y[p:wZpy;x;[p:ÿZvy;[W:ÿYY~{{{YV[W~{{{YT~+~(6n{[h[zZW[V:s~îz[T:s~îzYR~êz[Z~ùz[R~ízYR[e~ùz[R[u:ûy3YX`:s~ðz[V[q~-[T[q~-YV~êz[Z~ùz[V~ízYV[e~ùz[V[X`~+ZV[v:w2ny[W[V[W~{{{YT:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~~p{{p[Y:gZW[z:kZz[vZp[v:w1n{oxpp[W~{{ZTy;[p:v5Yvn{[W:w[T~%{{zZT[p:u5n{[W:s[T~%{{yZTp[W[V[T:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~YV~!{{{[vnz[W:w[V~!{{z[p:u5nz[W:s[V~!{{yozpy;[g6n{[v:z3nz[W[XZX[h[zZU:{Zzy;x;y;[X[z~{{{YV[W[z~{{{YT~+~(6n{[U[zZp[V:s~îz[T:s~îzYR~êz[f~ùz[R~ízYR[e~ùz[R[u:ûy3YY`:s~ðz[V[q~-[T[q~-YV~êz[f~ùz[V~ízYV[e~ùz[V[Y`~+ZV[v:w2ny[p[V[p~{{{YT:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~~p{{p[z:kZz[v:w1Zp[v:ÿZv[pn{oxpp[p~{{ZTy;[v:z5Yzn{[p:w[T~%{{zZT[v:y5n{[p:s[T~%{{yZTp[p[V[T:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~YV~!{{{[znz[p:w[V~!{{z[v:y5nz[p:s[V~!{{yozp[v:z3n{[Y[p:wZp[h[zZX:{Zvy;x;[p:ÿZzy;[W[v~{{{YV~(6n{y;[u:|z1n{[V:s~îz[e~ùz:s~ðz[V[q~-[e~ùz~+ZVp[X[vZY[z:w2ny[Y[V[Y~{{{YT:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~~p{{p[v:kZv[zZp[z:w1n{oypp[Y~{{ZTy;[p:v5Yvn{[Y:w[T~%{{zZT[p:u5n{[Y:s[T~%{{yZTp[Y[V[T:s~îz[r[V[s~m:z~îz~,YR~ùz:s~ðz[T[q~-[R~ùz~+~YV~!{{{[vn{[Y:w[V~!{{z[p:u5n{[Y:s[V~!{{yp[n:sYn[_2n{pp[h[jZh[m:zYm[l4n{pppûxzrüy;[r:{[r:{1`Yp[s[q[s[q3`Yo-n{[w:|z\nZn[w:sYm[yZl[u[t[pZux;y;[p:wYq[m[q[m1`Yk[p:zYp:wYq[l[q[l3`Yj-n{x;[k[mZq[xZsy;[v6n{[v[q:ySy{Ys[x[v[q:z[q:z1`:y:ÿSy{[s[n:sZspy;[{[q:yYqSy{Yr[q:wSy{Yq-n{[s:sZi[z[q:xZh[z[r:xZyx;y;[i[yMzyYs:z3n{[i[yMz{Yq:{[q:{1`:uYq[t-n{[q[s:ü:uYw0n{x;[u[q:zA{{[q:zYs[t,nz[q[w2Zr[sZq[rn{pp[y:sYy[h2n{pp[k:zYk[j3n{pp[u[tZu[p[o4n{ppp¯xzpüy;[t:z3n{[x:sZs[w:sYr[yZq:{SyóSZp:{SyïSZo:{Znx;[o[n:wYm:kYw[o[w3`Zly;[u6n{[v[m[r1[l[q/\n[up{py;[vN{{6n{[o[m/n{x;:{Zxy;[{[m[r:yYwSy{Yy[w:wSy{Yw-n{[z[w:xZk[z[y:xZy:{Zxx;y;[yN{w6n{:{[s[yMz{Yw:<:u[w:{3`Zj[y:sZyy;x;[yYw[k,nz[w:wN{{6nz[w:sZy[wLz{[w:Lz{5n{pp[w:Zy[s[w:Mz{Yi:z3n{y;[x[u[j[u[j3`Yw-n{x;[v[x:{A{{[w[x:zYx4n{p[wZxp[x[i:u[u[i[p3`Yw[x[w1`Zxp[y:sYy[k2n{ppy;[x[u-n{x;[v[x:{A{{[u[x:zYx4n{pp[m:zYm[l3n{pp[v[uZv[n:zYn[t4n{ppp¿sqx\0vüy\0püy\0züz\0uüt\0yü~oxxxxttttppppllllZs~o|ü|ü|ü|ü|ü|ü|ü|üZr~o|{|{|{|{|{|{|{|{Zqy;:{SyçS[x:sYpYo:z[o:z1`Yn[z:{SyãS[pYo[z[o3`Ym-n{[x:|z\nYl~kZk:ûy[l~kZj:{SyûS[p:y[n:yYzZi[y:yZh[v:kZg:{SyóSYf:yZe[f:wZd[y[n:y[{:ÿZc[y[z:ÿ[{:ÿZb:{SyëSZa:{SyßSZ`x;y;[`[u[n:yYzSy{Yx[w[z:ÿSy{[x[l:sYp:sYz[yYx[`[x3`Y_[a[z:zYx[a[x1`Yo/n{[p:|z\nYx~kZ^:ûy[x~kZ][v[t[n:zMz{:sY\\~kZ[[c[o:yYZ[z:yYzZx[b[zZp[e[oZY[_:ýZX[_[oZ{[f[Z:sZW[f[Z:wZV[f[Z:oZU[\\[g	~jZT[iZzx;y;[x~{{{YS[x:w~{{{YR~+[p:w~{{{YQ~+[p~{{{YP~+~(6n{[S:s~îzZO[S[q~-ZS[R:s~îzZN[R[q~-ZRy;[l6n{[P:s~îz[k~æz[O[j~æz~íz:s~îzZO[k[P[q~-~æz[j[S~æz~íz:s~îzZS[Q:s~îz[k~æz[N[j~æz~íz:s~îzZN[k[Q[q~-~æz[j[R~æz~íz:s~îzZRp[O[^~æz[N[]~æz~íz:s~îz[T~æzZO[^[S~æz[][R~æz~íz:s~îz[[~æz:s~îzZR[z[YYM~{{ZS:{ZZy;y;[{:y3YL6n{:{Z\\ozp[z[V[S~%{{zZSy;[X[o4n{:{Z\\ozp[z[W[S~%{{yZS:zZ\\[{:w2n{[z[U[S~%{{xZS:zZZ:zZ\\p[M[O~o{|{|{|{|{|{|{|{|~-[R~+YR[S:s~îz[r[R[s~m:z~îz~,YR~ùz:s~ðz[S[q~-[R~ùz~+~YS~!{{{y;[Ln{[z[V[S~!{{zpy;[\\6n{[z[W[S~!{{yp[Z6n{[z[U[S~!{{xp[x:kZx[p:kZp[z[dZz[{:ÿZ{[o:wYo[_3n{pp[c[hZc[b[hZb[i:wZi[n:zYn[m4n{pppØyxyüzþyüy;[u[v/n{[u[vZo8{{û<[ræZr[w[v:zZu[y[v:yYwZv[x[wZw:{Zy:üZnx;y;[n[uLz{Yx5n{8{{{<[t[xÈYmè[rç[m[sè[rç8{{û<éå8{{û<åYm8{{û8ç8{{{<é[m8{{{{`zZy[xZnp[{[vSy{Yx:k[z:y[x:||x\nYl:y[wSy{Yk:|út\n[y:s:|út\n[k:s:|út\n[y:û}ø\n	Ey{[q[x:g[p[l:w:zA{{[u:yZu[v:wZv[w:wZw[o:üYon{pppÊvzeü[y:yYw:zZv[z:yYu:zZty;[w:{3n{[u:{3n{[z:üZs[y:üZr[z:yZq[z:wZp:{Zox;[o:yYn:wYm[r[m[r3`Zl[x[o[tZk:üZj[{Zi:{Zhx;:zZmy;[y[n/n{[h:yYg:wYm[s[m[s3`Zf:{Ze[iZd[nZcx;[dZm[jZby;[z[g/n{x;[mSy{[e	Ze[m:wZm[b:zYb[f3n{pp[d[qZd[c[l3Zm[c:zZc[mn{p[e6Zmp[k[h:{[mA{{[i:kZi[j:wZj[h[u5Zm[h:zZh[m6n{p[{[pZ{[o[w5Zm[o:zZo[m6n{ppy;[v[tYm:z3n{[m:üZh:zZmx;[x:ü:z[m:z\nYl`YjZq[x[j[tZg[hZd:{Zcx;[c[d[l`Ye[e[tYf[tZb:}zZmy;[f:{3n{[f[w1n{[b[jYz:{3n{[z[u1n{[q[eN{{Ym:}z[m:}z2`Zmp[f[jYf:ü1[f[w/\nZfy;[u:ü3n{[f6n{[b:z3n{[m[g[e:üN{{Yz[m[z2`Zmpy;[f[b:ü1[b[u/\n\n:z4n{[m[g[eN{{Yz[m[z2`Zmpy;[f[b:ý1[b[u3\n\n:z4n{[m[g[e:zN{{Yb[m[b2`Zmp[x[eYb[m:z[bN{{Yb[m[b2`A{{[c:zZc[d:üYd:ü4n{p:{Zm[ln{pppØXgwüyþyüx\0yüz\0xüyþz\0züz\0züv\0yþuüxþyüy\0züu\x008{|ü3[t8{{û4ç{Yk[k:\\Yj[jYj[s8{{û4ç{Yi[i:\\Yh[hYh[j[h0`ÈæYg8{|ü3[g[j[h.`[i`Zf~o{{{{{{{{{{{{{{{{[i~_z[i:zYe~_y[i:xYd~_xZc~o{{{{{{{{{{{{{{{{Yb[i~ay[i~ax[e~aw[e~av[d~au[d~atZa[b[k~ay[k~ax[k:zY`~aw[`~av[k:xY_~au[_~atZ^[u:{SyßSY][u[]3`Zj[w:{SyëSYh[w[h1`Z\\[z:y:zZ[[yÉ8Í4ú¼éZZ[zÉ8Í4ú¼éZY[n:t~kZX[i:yYW~kZV[k:yYU~kZT~o|{{{|{{{|{{{|{{{ZS~oxxxxttttppppllllZR~o|ü|ü|ü|ü|ü|ü|ü|üZQ~o|{|{|{|{|{|{|{|{ZPy;y;[m6n{[\\[j-nz8{{û<[sæZO8{{û<[tæZN[z:xZM[y:üZL[z:üZK[n:|z1ZJ[n:ûy3ZIx;[v:{SyãSYH:wYw[v[w3`ÉZg[x:{SyçSYm:ÿYw[x[w1`ÉZG[r[\\ÉYFç[péZEy;y;y;[t8¾DõF6n{[Y[Eè[Nç[gåZg[Eï[Nç[GäZGozpy;[t8¾DõÆ6n{[Eï[Nç[gåZg[Y[Eè[Nç[GäZGozp[E8{{{{nz[E[Ynzp[q[Fç[oéZFy;y;[s8¾DõF6n{[g[Z[Fè[OçåZg[G[Fï[OçäZGozpy;[s8¾DõÆ6n{[g[Fï[OçåZg[G[Z[Fè[OçäZGozp[F8{{{{nz[F[Znzp[G[gn{[Gî{YD[i[F8{{û4çwÔYwZy[D[k[E8{{û4çwÔYjZn:{SyûS:{SyóS[\\:y[D:yZhy;y;[D[gî{YC-n{[k[C[jZj[i[C[wZwx;y;[n[y	:{3n{[n:k[K-n{[y:k[L3nyp[y[iZy[n[kZn[h:wZh[C[D:zYD4n{p[CZDozpy;[D[C-n{[n[k[D:ü[CYjZw[y[i[jZjx;y;[w[j	:{3n{[w:k[K-n{[j:k[L3nyp[w[kZw[j[iZj[D[C:üYC3n{p[nZj[yZw[DZCozp[nZj[yZwpy;y;[m[D1n{[DZmozp[m[DYn[i[wZw[n[k[jZj[h[n:yZhpy;[m:x[C[H[C[H3`YH-n{[j~k[^~ízZB[w~k[a~ízZAx;[w:kZn[w[d:kZyy;y;[j[_:kYC[j:kYD:x4n{[y[n:z1n{[n[y:z1n{[{[n[y[n[y3`Y@[z:y[D:yYD~{{wZ?[D~{{{Zb[D[z:yYC~{{wZ>[C~{{{Z=y;[n[y4n{[>Z<[=Z;oyp[D[MYn~{{w[>[w~j[c~Íz:k~Ïz[@~j~@Y:~)Z<[n~{{{[=[:~)Z;[>[?[:~)Z?[=[b[:~)Zbozp[{[w[i:k[z:y[j[k:k:yY@[{[n[z:y[D:yYD~{{~${{zYb[{[y[z:y[C:yYy[{[w[e:k[z:y[j[`:k:yYC~{{~${{zY<~nwvutonmlgfed_^]\\Z?[b[<~n{zyxsrqpkjihcba`Zb[@[z:yYn[D[n~{{~${{zY;[y[n[C[n~{{~${{zY>~nwvutonmlgfed_^]\\Z<[;[>~n{zyxsrqpkjihcba`Z;py;y;y;[b[;~*[b[<~*~+[b[?~*~+~(n{y;[b~(n{[l6ny[f[l[w:i[[[j:iN{{:üÉç{:þ:ÿ\nYy:s3ny[y[mZn[y[iYm[wZw[y[kYD[jZj[h[y:yZh[m~k[A~ízZA[D~k[B~ízZBoxpy;y;y;[Jn{[b:s~îz[X~ùz:s~ðz[b[P~-[X~ùz~+Zbozp[b:c~Îz[S~D~Øznzp[b[h~{{{Y?:s~îz[Q[b[R~m:z~îz~,Y<~ùz:s~ðz[?[P~-[<~ùz~+~Zbp[h[b~p{{ozp[h[<:s~îz[?:s~îzY=~êz[A:z~îzY>~ùz[=~íz[;:s~îz[b:s~îzY=~êz[>~ùz[=~ízY=~êz[B:z~îzY:~ùz[=~ízY=[X~ùz[=[I`:s~ðz[<[P~-[?[P~-Y?~êz[>~ùz[?~íz[;[P~-[b[P~-Yb~êz[>~ùz[b~ízYb~êz[:~ùz[b~ízYb[X~ùz[b[I`~+Yb[h~{{{Y?:s~îz[Q[b[R~m:z~îz~,Yb~ùz:s~ðz[?[P~-[b~ùz~+~~p{{p[mZnp[A[V~ízZA[B[T~ízZB[w[WZw[j[UZj[h:kZh[n:wZm[n:t[H3n{pp[H[m/n{[H[mZnx;[h[{[w:k[z:y[j:k:yYy[z:y~y{{[y~y{{Yb~êz[w:}|x\n:z~k~ùz[b~ízYb[b~nsrqponmlsrqponml[b~êz[j:}|x\n:z~k~ùz[b~ízYb[X~ùz[b[I`Yb[b~Yb[h~{{Y?:s~îz[Q[b[R~m:z~îz~,Yb~ùz:s~ðz[?[P~-[b~ùz~+~~!{{{[w[iZw[j[kZj[h:wZh[n:üYnn{p:{SyßSZ]p[\\:zY\\[u[][u[]3`3n{oypp[\\[j-n{8{{û<[sæZO8{{û<[tæZN[z:xZM[y:üZL[z:üZK[n:ûy3ZIx;[v:{SyãSYH:wYw[v[w3`ÉZg[x:{SyçSYm:ÿYw[x[w1`ÉZG[r[\\ÉYFç[péZEy;y;y;[t8¾DõF6n{[Y[Eè[Nç[gåZg[Eï[Nç[GäZGozpy;[t8¾DõÆ6n{[Eï[Nç[gåZg[Y[Eè[Nç[GäZGozp[E8{{{{nz[E[Ynzp[q[Fç[oéZFy;y;[s8¾DõF6n{[g[Z[Fè[OçåZg[G[Fï[OçäZGozpy;[s8¾DõÆ6n{[g[Fï[OçåZg[G[Z[Fè[OçäZGozp[F8{{{{nz[F[Znzp[G[gn{[Gî{YD[i[F8{{û4çwÔYwZy[D[k[E8{{û4çwÔYjZn:{SyûS:{SyóS[\\:y[D:yZhy;y;[D[gî{YC-n{[k[C[jZj[i[C[wZwx;y;[n[y	:{3n{[n:k[K-n{[y:k[L3nyp[y[iZy[n[kZn[h:wZh[C[D:zYD4n{p[CZDozpy;[D[C-n{[n[k[D:ü[CYjZw[y[i[jZjx;y;[w[j	:{3n{[w:k[K-n{[j:k[L3nyp[w[kZw[j[iZj[D[C:üYC3n{p[nZj[yZw[DZCozp[nZj[yZwpy;y;[m[D1n{[DZmozp[m[DYn[i[wZw[n[k[jZj[h[n:yZhpy;[m:x[C[H[C[H3`YH-n{[j~k[^~ízZB[w~k[a~ízZAx;[w:kZn[w[d:kZyy;y;[j[_:kYC[j:kYD:x4n{[y[n:z1n{[n[y:z1n{[{[n[y[n[y3`Y@[z:y[D:yYD~{{wZb[D~{{{Z?[D[z:yYC~{{wZ>[C~{{{Z=y;[n[y4n{[>Z<[=Z;oyp[D[MYn~{{w[>[w~j[c~Íz:k~Ïz[@~j~@Y:~)Z<[n~{{{[=[:~)Z;[>[b[:~)Zb[=[?[:~)Z?ozp[{[w[i:k[z:y[j[k:k:yY@[{[n[z:y[D:yYD~{{~${{zY?[{[y[z:y[C:yYy[{[w[e:k[z:y[j[`:k:yYC~{{~${{zY<~nwvutonmlgfed_^]\\Zb[?[<~n{zyxsrqpkjihcba`Z?[@[z:yYn[D[n~{{~${{zY;[y[n[C[n~{{~${{zY>~nwvutonmlgfed_^]\\Z<[;[>~n{zyxsrqpkjihcba`Z;py;y;y;[;[<~+[b~+[?~+~(n{[l6nz[f[l[w:i[[[j:iN{{:üÉç{:þ:ÿ\nYy:s3nz[y[mZn[y[iYm[wZw[y[kYD[jZj[h[y:yZh[m~k[A~ízZA[D~k[B~ízZBoyp[h[<:s~îz[b:s~îzY=~êz[A:z~îzY>~ùz[=~íz[;:s~îz[?:s~îzY=~êz[>~ùz[=~ízY=~êz[B:z~îzY:~ùz[=~ízY=[X~ùz[=[I`:s~ðz[<[P~-[b[P~-Yb~êz[>~ùz[b~íz[;[P~-[?[P~-Yb~êz[>~ùz[b~ízYb~êz[:~ùz[b~ízYb[X~ùz[b[I`~+Yb[h~{{{Y?:s~îz[Q[b[R~m:z~îz~,Yb~ùz:s~ðz[?[P~-[b~ùz~+~~p{{p[mZnp[A[V~ízZA[B[T~ízZB[w[WZw[j[UZj[h:kZh[n:wZm[n:t[H3n{pp[H[m/n{[H[mZnx;[h[{[w:k[z:y[j:k:yYy[z:y~y{{[y~y{{Yb~êz[w:}|x\n:z~k~ùz[b~ízYb[b~nsrqponmlsrqponml[b~êz[j:}|x\n:z~k~ùz[b~ízYb[X~ùz[b[I`Yb[b~Yb[h~{{Y?:s~îz[Q[b[R~m:z~îz~,Yb~ùz:s~ðz[?[P~-[b~ùz~+~~!{{{[w[iZw[j[kZj[h:wZh[n:üYnn{p:{SyßSZ]p[\\:zY\\[u[][u[]3`3n{pppéwxy\0qüw\0~o{{{{zzzzyyyyxxxxZw~o|{|{|{|{|{|{|{|{Zvy;:{SyëSYu:{SyßSYt-n{:{SyãSZsx;y;:{SyçSYr[s-n{[u:u:»t\nZq[{[u:w[y:yZpx;[s[rYo:<	:zYt[s[t3`Zry;[p[o:u:ySy{Yn:z5n{:{SyûS:{SyóS[uYm:y[o:yZt[r[oZl[m[o:y[zZmy;[xn{y;[l:yYl6n{[m[t[lq{{p:{SyãSZsozpy;[nn{[l:yYl6nz[t[m[lq{{ozp[l:z3n{[n[q[o:<\nZox;[t~{{{Yk:s~îz[m~{{{Yj:s~îzYi~êz[o~{{[w~m:z~îzYh~ùz[i~íz:s~ðz[k[v~-[j[v~-Yk~êz[h~ùz[k~íz~+Zky;[l:x0n{[t[k~!{{{[l:z5ny[t:w[k~!{{z[l:y5ny[t:s[k~!{{yoyp[t[k~p{{[o:wZo[m:kZm[t:kZt[l:ÿYln{pp[r[s3n{p:{SyßSZtp[u:zYu[t3n{pppC{y;[y:z3n{x;y;[{N{{6n{[z:{Ey{p[{:zZ{[z:wZz[y:üYyn{ppp>zyüy;[y:z3n{:{Zxx;[{[xYw[w~{{{[z[x~{{{~,~p{{[x:kYx[y3n{ppp$zxüy;[y:z3n{:{Zxx;[{[xYw[z[xYv~{{{[w~{{{~+~p{{[v~o{{{{{{{{{{{{{{{{~p{{[x:kYx[y3n{ppp>zyüy;[y:z3n{:{Zxx;[{[xYw[z[x~{{{[w~{{{~+~p{{[x:kYx[y3n{ppp=zzüy;[x:z3n{:{Zwx;[y[w[z[w~{{{[{[w~{{{~-~p{{[w:kYw[x3n{ppp±ywwüz\0wüx\0X{:kYwW{[x:yZv[z:üZu[y:z[y:z1`:üZt~o{{{{{{{{{{{{{{{{Zs:{Zrxüy;y;[r[t5n{[r:zZr:zZq[{Zy[uZxx;[q[z-ny[y[vZp[y:wZoy;y;[x:w3n{[o~{{{Zn[p~{{{Zm[y~{{{Zlozp[y[xkgZl[o[xkgZn[p[xkgZmp[s[l[n~[n[l~~+[l[m~[m[l~~+~~Zs[y:kZy[q:wZq[x:ÿZxo{pp[w[s~pw{:{Zx:{Zyx;y;[y:k4n{[w:kW{[xlp[x[w[yN{{Yq[x[q0`Zx[y:zZyo{pp[{[vZ{o{ppFzz\0[{~{{Zyy;[z:y3n{[{[y~%{wzZy[z:y5n{[{[y~%{syZyp[yp';
/** The gaps between the kernel's instructions that have a faster counterpart of the same length; embed.py writes them in. */
export const LOOSE = [2764,23,51,29,20,19,283,27,8,12,46,26,8,12,53,16,124,16,145,12,38,12,53,16,124,16,147,12,38,12,53,16,124,16,128,16,56,16,117,16,1855,16,3000,16,59,16,51,29,22,12,32,27,15,12,42,16,151,47,12,46,16,1475,29,22,12,32,27,15,12,42,16,151,47,12,46,16,432,32];

/**
 * On Intel and AMD a rounding multiplication costs six instructions in WebAssembly, because the result has to be the same everywhere, also in a case
 * the kernel never triggers. Relaxed SIMD has the same instruction without the correction, so we swap two bytes at a time in place. A browser that
 * does not know it (Safari, older Firefoxes) rejects such a module and gets the original.
 */
const kernel = ({ KERNEL, LOOSE }) => {
    const strict = Uint8Array.from(KERNEL, c => 123 - c.charCodeAt(0)); // why so: quote in kernel/embed.py
    const loose = strict.slice();
    LOOSE.reduce((from, step) => { loose.set([loose[from + step] === 0x82 ? 0x91 : 0x81, 2], from + step); return from + step; }, 0);
    return WebAssembly.validate(loose) ? loose : strict;
};
const compiled = new Map();
/** The kernel from the given file, compiled once; for a file with ALONE for every scene anew. */
export const compile = (file) => { if (file.ALONE || !compiled.has(file.KERNEL)) compiled.set(file.KERNEL, WebAssembly.compile(kernel(file))); return compiled.get(file.KERNEL); };

// We give large arrays back at once instead of waiting for the browser to clean up: at 5K that is hundreds of megabytes.
const { min, max, abs, round, ceil, floor } = Math;
const release = (...lists) => { for (const a of lists) if (a?.buffer.byteLength) a.buffer.transfer?.(0); };
const clamp = (v, a, b) => max(a, min(b, v));

/**
 * Hands the finished pixels to the browser. A plain canvas is the cheapest way without a card, and in Firefox. In Chrome with a card, putImageData on
 * a large canvas clogs the card's thread (5K: 765 ms/s, scrolling drops to 35 frames), while the same pixels sent as a WebGL texture take 150 ms/s. A
 * worker can have only a few WebGL contexts, so a single shared one composes the frames of all scenes and passes them to their canvases without
 * copying (transferToImageBitmap).
 */
// At every putImageData Safari copies the whole array it was given: eighty small places per frame on a dense screen made it 20 frames per second.
const WEBKIT = /AppleWebKit(?!.*Chrome)/.test(navigator.userAgent);
// From this share of the image on, Chrome takes the whole of it more cheaply than many places (measured at densities 1 and 2). Firefox gains nothing
// from it.
const WHOLE = /Chrome/.test(navigator.userAgent) ? .6 : Infinity;
let shared = null;
function openCard() {
    if (shared) return shared;
    const canvas = new OffscreenCanvas(1, 1);
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    const shader = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, `#version 300 es\n${code}`); gl.compileShader(s); return s; };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float; uniform highp sampler2D t; out vec4 o;
        void main() { ivec2 p = ivec2(gl_FragCoord.xy); o = vec4(texelFetch(t, ivec2(p.x, textureSize(t, 0).y - 1 - p.y), 0).rgb, 1); }`));
    gl.linkProgram(program);
    gl.useProgram(program);
    shared = { canvas, gl, lost: new Set() };
    canvas.addEventListener('webglcontextlost', () => { const all = [...shared.lost]; shared = null; for (const tell of all) tell(); });
    return shared;
}
export function createScreen(canvas, card, lost) {
    const link = card && openCard();
    if (!link) {
        const ctx = canvas.getContext('2d', { alpha: false });
        let ready = null;
        const strips = new Map();
        return {
            // The cost of a call, in pixels (Chrome about 5000, Firefox 400). Safari gets whole strips.
            call: 2048, strips: WEBKIT, whole: WHOLE,
            put(bytes, W, H, rects) {
                if (this.fresh) { canvas.width = 1; canvas.width = W; rects = [[0, 0, W, H]]; } // new buffers, see rolling in painter.js
                if (ready?.data !== bytes) { ready = new ImageData(bytes, W, H); strips.clear(); }
                for (const [x0, y0, x1, y1] of rects) {
                    if (!WEBKIT) { ctx.putImageData(ready, 0, 0, x0, y0, x1 - x0, y1 - y0); continue; }
                    // Only the rows of this rectangle; the same ones will be useful in the next frames.
                    const key = y0 * H + y1;
                    if (!strips.has(key)) strips.set(key, new ImageData(bytes.subarray(y0 * W * 4, y1 * W * 4), W, y1 - y0));
                    ctx.putImageData(strips.get(key), 0, y0, x0, 0, x1 - x0, y1 - y0);
                }
            },
            rest(small) { Object.assign(canvas, { width: small.width, height: small.height }); ctx.drawImage(small, 0, 0); },
            free() {},
        };
    }
    const { gl, canvas: desk } = link;
    const ctx = canvas.getContext('bitmaprenderer', { alpha: false });
    let texture = null;
    let size = '';
    link.lost.add(lost);
    return {
        // On a card every call is separate work for its process.
        call: 32768,
        put(bytes, W, H, rects) {
            if (gl.isContextLost()) return; // the event is about to arrive and the scene will be rebuilt without the card
            if (size !== `${W},${H}`) {
                size = `${W},${H}`;
                gl.deleteTexture(texture);
                gl.bindTexture(gl.TEXTURE_2D, texture = gl.createTexture());
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
                gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
                rects = [[0, 0, W, H]];
            }
            if (desk.width !== W || desk.height !== H) Object.assign(desk, { width: W, height: H });
            gl.viewport(0, 0, W, H);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
            const from = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length);
            for (const [x0, y0, x1, y1] of rects) gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, from, (y0 * W + x0) * 4);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            ctx.transferFromImageBitmap(desk.transferToImageBitmap());
        },
        rest(small) { gl.deleteTexture(texture); size = ''; ctx.transferFromImageBitmap(small.transferToImageBitmap()); },
        free() { link.lost.delete(lost); gl.deleteTexture(texture); },
    };
}

export async function createPixels(data) {
    const memory = new WebAssembly.Memory({ initial: 4 });
    const { w: W, h: H, pieces, nodes, view, dots } = data;

    let top = 73728; // below: the constants and stacks of our own kernels, see kernel/build.sh
    const alloc = (bytes) => {
        const at = top;
        // A whole 8K screen takes less. Whoever wants more, by mistake or not, or less than nothing, gets an ordinary canvas and the plain shape instead
        // of the effect.
        if (!(bytes >= 0 && top + bytes < 2 ** 30)) throw RangeError('no memory of such a size');
        top += ceil(bytes / 16) * 16 + 64; // spare room for reading a vector past the end
        const missing = top - memory.buffer.byteLength;
        if (missing > 0) memory.grow(ceil(missing / 65536));
        return at;
    };
    /** The kernel of an add-on has no fixed place: ROOM bytes of the scene's memory hold its constants and, above them, its stack. */
    const start = async (file) => {
        if (!file.KERNEL) return;
        const { ROOM = 0 } = file;
        const base = alloc(ROOM);
        return (await WebAssembly.instantiate(await compile(file), { env: { memory, __memory_base: base, __table_base: 0, __stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, base + ROOM) } })).exports;
    };
    // All kernels see the same image and the clip set by target and clip.
    const files = data.files || [];
    const [K, ...more] = await Promise.all([{ KERNEL, LOOSE }, ...files].map(start));
    const every = Object.assign({}, K, ...more); // the functions of all kernels
    const { target, clip } = K;
    const floats = (list) => { const at = alloc(list.length * 4); new Float32Array(memory.buffer, at, list.length).set(list); return at; };
    /** Data needed only for a moment: its place will be taken by the next, which count on zeroed memory. */
    const brief = (work) => { const from = top; work(); new Uint8Array(memory.buffer, from, top - from).fill(0); top = from; };

    // ---------- tiles ----------
    const [TW, TH] = [64, 16];
    const [cols, rows] = [ceil(W / TW), ceil(H / TH)];
    const tiles = cols * rows;
    const NUDGE = .1 * max(1, dots); // a sharp edge has to move by this many pixels; a soft blob may move by more
    let ease = 1; // 0 = a frame for a screenshot: both thresholds vanish and everything is computed exactly

    const floating = (p) => ['particles', 'burst'].includes(nodes[p.node]?.kind);
    /** Whether neither this motion nor any above it ever rotates or scales. */
    function steady(i) {
        for (; i >= 0; i = nodes[i].parent) {
            const n = nodes[i];
            if (n.move) return false; // the page's own motion, even if named like a built-in one
            const rigid = (n.keys || []).every(k => !k.turn && (k.s ?? 1) === 1 && (k.sx ?? 1) === 1 && (k.sy ?? 1) === 1);
            if (!(/^(when|float|glow|frames)$/.test(n.kind) || (/^(follow|path|keys|cue|scroll)$/.test(n.kind) && !n.turn && rigid))) return false;
        }
        return true;
    }
    /**
     * Light and shade (mix-blend-mode). A sprite is laid on as colour + background·(1 - opacity), so changing its opacity is enough: added light
     * covers nothing, screen covers as much as its darkest channel has, and multiply as much as that channel lacks to white. The rest of the colour
     * depends on the background, hence sky: its average colour.
     */
    function mingle(px, how, sky) {
        for (let i = 0; i < px.length; i += 1) if (px[i]) {
            const [r, g, b] = [px[i] & 255, px[i] >>> 8 & 255, px[i] >>> 16 & 255];
            const low = how === 'plus-lighter' ? 0 : min(r, g, b);
            const [x, y, z] = [(r - low) * sky[0], (g - low) * sky[1], (b - low) * sky[2]];
            px[i] = how === 'multiply' ? x | y << 8 | z << 16 | (px[i] >>> 24) - low << 24 : r - x | g - y << 8 | b - z << 16 | low << 24;
        }
    }
    /** The average colour of the background (0..1) under a drawn sprite. */
    function beneath(p) {
        const m = p.frame ? data.mul(view, p.frame) : view;
        const sum = [0, 0, 0];
        for (let i = 0; i < 256; i += 1) {
            const [x, y] = [p.x + (i % 16 + .5) / 16 * p.w, p.y + ((i >> 4) + .5) / 16 * p.h];
            const at = clamp(floor(m[1] * x + m[3] * y + m[5]), 0, H - 1) * W + clamp(floor(m[0] * x + m[2] * y + m[4]), 0, W - 1);
            for (let c = 0; c < 3; c += 1) sum[c] += data.back.data[at * 4 + c] / 65280;
        }
        return sum;
    }
    const around = (list) => list.reduce((a, q) => [min(a[0], q[0]), min(a[1], q[1]), max(a[2], q[2]), max(a[3], q[3])]);
    /**
     * Writes an island into the kernel's table: where the whole sprite would start, the width of a row, and the island's rectangle together with its
     * margin.
     */
    const land = (table, k, at, wide, x0, y0, x1, y1) => {
        new Uint32Array(memory.buffer, table + k * 16, 2).set([at - (y0 * wide + x0) * 4, wide]);
        new Int16Array(memory.buffer, table + k * 16 + 8, 4).set([x0, y0, x1, y1]);
    };
    /**
     * The rectangles in which a sprite has something: one, tightened to the drawing, or, when allowed (many), separate islands. A starry sky at 5K is
     * 99% emptiness, that is, over twenty megabytes of zeros for one sprite.
     */
    function islands(px, w, h, many) {
        const B = 32;
        const [gw, gh] = [ceil(w / B), ceil(h / B)];
        const full = new Uint8Array(gw * gh);
        for (let y = 0; y < h; y += 1) for (let c = 0; c < gw; c += 1) {
            const k = (y >> 5) * gw + c;
            for (let i = y * w + c * B, end = y * w + min(w, (c + 1) * B); i < end && !full[k]; i += 1) if (px[i]) full[k] = 1;
        }
        // Cells that touch along a side or at a corner are one island.
        const boxes = [];
        const stack = [];
        for (let k = 0; k < full.length; k += 1) {
            if (full[k] !== 1) continue;
            const b = [gw, gh, 0, 0];
            full[k] = 2;
            stack.push(k);
            while (stack.length) {
                const q = stack.pop();
                const [c, r] = [q % gw, floor(q / gw)];
                b[0] = min(b[0], c); b[1] = min(b[1], r); b[2] = max(b[2], c + 1); b[3] = max(b[3], r + 1);
                for (let j = max(0, r - 1); j < min(gh, r + 2); j += 1) for (let i = max(0, c - 1); i < min(gw, c + 2); i += 1) if (full[j * gw + i] === 1) { full[j * gw + i] = 2; stack.push(j * gw + i); }
            }
            boxes.push(b);
        }
        if (!boxes.length) return [[0, 0, 1, 1]];
        const whole = around(boxes);
        // Overlapping rectangles are merged: every pixel has to belong to one island.
        for (let i = 0; many && i < boxes.length; i += 1) for (let j = 0; j < boxes.length; j += 1) {
            const [a, b] = [boxes[i], boxes[j]];
            if (i === j || a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3]) continue;
            boxes[i] = around([a, b]);
            boxes.splice(j, 1);
            if (j < i) i -= 1;
            j = -1;
        }
        const area = (q) => (q[2] - q[0]) * (q[3] - q[1]);
        const pick = many && boxes.reduce((s, q) => s + area(q), 0) < .8 * area(whole) ? boxes : [whole];
        return pick.map(([a, b, c, d]) => [a * B, b * B, min(w, c * B), min(h, d * B)]);
    }

    /**
     * The opacity of a window in a row of one tile; returns the smallest and the largest. A separate function, because in a loop over the whole
     * window the browser takes long to speed it up.
     */
    function sift(art, at, wide, from, to, soft, out, k) {
        let [low, high] = [255, 0];
        for (let u = from; u < to; u += 1, k += 1) {
            const a = u >= 0 && u < wide ? soft[art[at + u * 4]] : 0;
            out[k] = a;
            if (a < low) low = a;
            if (a > high) high = a;
        }
        return low | high << 8;
    }
    const none = []; // the windows of whatever has none
    /**
     * A window (clip-path, mask, opacity of a group that stands still) as a list of tiles: 0 = nothing shows in it, 1 = everything shows, otherwise
     * the address of the opacity of its 64×16 pixels. Only these last ones cost anything. seen, full: the same, together with the windows it lies in;
     * rows: what shows in each row of tiles.
     */
    const kept = []; // for every level of nesting, a band of the image from before the group was painted
    for (const o of data.panes || []) {
        const art = o.sw && data.sheet.getImageData(o.sx, o.sy, o.sw, o.sh).data;
        const [left, top_] = [round(o.x * view[0] + view[4]), round(o.y * view[3] + view[5])];
        const [state, one, plain, soft] = [new Uint32Array(tiles), new Uint8Array(TW * TH), new Map([[0, 0], [255, 1]]), Uint8Array.from({ length: 256 }, (_, a) => round(o.alpha * a))];
        let faint = 0; // a whole tile is translucent, so not just the smooth edge of something sharp
        for (let i = 0; i < tiles; i += 1) {
            const [x0, y0] = [i % cols * TW, floor(i / cols) * TH];
            // Entirely outside the drawing of the window.
            if (art && (x0 + TW <= left || y0 + TH <= top_ || x0 >= left + o.sw || y0 >= top_ + o.sh)) continue;
            let [low, high] = art ? [255, 0] : [soft[255], soft[255]];
            if (art) for (let y = y0; y < min(H, y0 + TH); y += 1) {
                const v = y - top_;
                const line = sift(art, v * o.sw * 4 + 3, v >= 0 && v < o.sh ? o.sw : 0, x0 - left, min(W, x0 + TW) - left, soft, one, (y - y0) * TW);
                low = min(low, line & 255);
                high = max(high, line >> 8);
            }
            if (low && high < 255) faint = 1;
            if (low < high || !plain.has(low)) { // tiles with a single opacity share the same pattern
                state[i] = alloc(TW * TH);
                if (low === high) { one.fill(low); plain.set(low, state[i]); }
                new Uint8Array(memory.buffer, state[i], TW * TH).set(one);
            } else state[i] = plain.get(low);
        }
        Object.assign(o, { tiles: alloc(tiles * 4), seen: alloc(tiles), full: alloc(tiles), rows: [], faint }); // faint: 1 = nothing lies in it yet, 2 = something does
        new Uint32Array(memory.buffer, o.tiles, tiles).set(state);
        const up = o.chain.at(-2);
        const [seen, full, above, whole] = [o.seen, o.full, up?.seen, up?.full].map(at => at && new Uint8Array(memory.buffer, at, tiles));
        state.forEach((v, i) => { seen[i] = v && (!up || above[i]) ? 1 : 0; full[i] = v === 1 && (!up || whole[i]) ? 1 : 0; });
        for (let r = 0; r < rows; r += 1) { const line = seen.subarray(r * cols, (r + 1) * cols); o.rows.push([max(0, line.indexOf(1)) * TW, min(W, (line.lastIndexOf(1) + 1) * TW)]); }
        kept[o.chain.length - 1] ??= alloc(W * TH * 4);
    }

    const pixelsOf = p => new Uint32Array(memory.buffer, p.at, p.bw * p.bh);
    /** Copies a rectangle of the bitmap px of sprite p into its rotated copy. */
    const turn = ({ tall, bw, bh }, px, l, u, r, d) => { const to = new Uint32Array(memory.buffer, tall, bw * bh); for (let y = u; y < min(bh, d); y += 1) for (let x = l; x < min(bw, r); x += 1) to[x * bh + y] = px[y * bw + x]; };
    /**
     * A rectangle of the bitmap art (its row has wide pixels) in the kernel's memory, with a transparent 1 px margin: sampling does not leave the
     * bitmap, and the edges stay smooth.
     */
    const keep = (p, art, wide, [l, u, r, d]) => {
        const bw = r - l + 2;
        const at = alloc(bw * (d - u + 2) * 4);
        const px = new Uint32Array(memory.buffer, at, bw * (d - u + 2));
        for (let y = u; y < d; y += 1) px.set(art.subarray(y * wide + l, y * wide + r), (y - u + 1) * bw + 1);
        K.premultiply(at, px.length);
        if (p.blend) mingle(px, p.blend, p.blend === 'plus-lighter' ? [0, 0, 0] : beneath(p));
        return at;
    };
    const leaps = (at, w, h) => { const map = alloc(((w >> 2) + 1) * ((h >> 2) + 1)); K.gaps(at, w, h, map); return map; };
    if (data.sheet) { // a canvas with the drawn pieces; we read one at a time, so the raw pixels of the whole never lie in memory at once
        for (const p of pieces) {
            if (p.fx) continue;
            const from = top;
            const { data: raw, width: wide, height: high } = data.sheet.getImageData(p.sx, p.sy, p.sw, p.sh);
            const art = new Uint32Array(raw.buffer);
            // A sprite that is always upright is painted in row segments, so the islands with the drawing are enough for it, without the emptiness
            // between them.
            const still = p.still = p.wave < 0 && !p.frame && !floating(p) && steady(p.node);
            const lands = p.wave >= 0 || floating(p) ? [[0, 0, wide, high]] : islands(art, wide, high, still && !p.draw && !p.morph);
            const [x0, y0, x1, y1] = around(lands);
            const [kx, ky] = [p.w / wide, p.h / high];
            Object.assign(p, { sw: x1 - x0, sh: y1 - y0, x: p.x + x0 * kx, y: p.y + y0 * ky, w: (x1 - x0) * kx, h: (y1 - y0) * ky });
            const [w, h] = [p.sw + 2, p.sh + 2];
            Object.assign(p, { bw: w, bh: h, count: lands.length, parts: alloc(lands.length * 16), first: alloc((h + 1) * 4) });
            let sharp = 1;
            lands.sort((a, b) => a[0] - b[0]).forEach((spot, k) => {
                const [l, u, r, d] = spot;
                const [bw, bh] = [r - l + 2, d - u + 2];
                const at = keep(p, art, wide, spot);
                // An edge cut off by the frame is off screen, so it does not make a soft glow sharp.
                const [a, b, c, e] = p.cut ? [+!l, +!u, +(r === wide), +(d === high)] : [0, 0, 0, 0];
                sharp = max(sharp, K.contrast(at + (b * bw + a) * 4, bw - a - c, bh - b - e, bw));
                land(p.parts, k, at, bw, l - x0, u - y0, r - x0 + 2, d - y0 + 2);
                p.at = at; // when there is a single island, it is the whole sprite
            });
            release(raw);
            // A blurred glow shifted by half a pixel looks the same, a sharp edge does not.
            p.slack = p.morph ? NUDGE : clamp(1.2 * max(1, dots) / sharp, NUDGE, 1);
            p.runs = alloc(K.map_runs(p.parts, p.count, h, 0, 0) * 8);
            K.map_runs(p.parts, p.count, h, p.first, p.runs);
            if (!still && p.wave < 0) p.gaps = leaps(p.at, w, h); // a rotated sprite jumps over the emptiness
            if (p.fine && p.slack > NUDGE) p.fine = null; // a soft blob looks the same when rotated from either bitmap, and glows are often the largest
            if (p.fine) { // the same cut-out, only twice as dense
                const [sw, sh] = [2 * p.sw, 2 * p.sh];
                const { data: dense } = data.sheet.getImageData(p.fine.sx + 2 * x0, p.fine.sy + 2 * y0, sw, sh);
                const at = keep(p, new Uint32Array(dense.buffer), sw, [0, 0, sw, sh]);
                release(dense);
                p.fine = { at, bw: sw + 2, bh: sh + 2, sw, sh, x: p.x, y: p.y, w: p.w, h: p.h, gaps: leaps(at, sw + 2, sh + 2) };
            }
            p.reach = extent(p, w, h);
            const runs = new Int16Array(memory.buffer, p.runs, new Int32Array(memory.buffer, p.first, h + 1)[h] * 4); // [from, to, full + 256 · uniform, island]
            let [all, plain, longest] = [1, 0, 0];
            for (let i = 0; i < runs.length; i += 4) { const long = runs[i + 1] - runs[i]; all += long; if (runs[i + 2] > 255) plain += long; if (runs[i + 2]) longest = max(longest, long); }
            p.broad = w > 2 * TW && h > 2 * TH && longest >= TW;
            p.flat = plain / all > .15 ? 1 : 0;
            if (p.draw || p.morph) { // drawn bit by bit or changing its shape: until all of it shows, no row segment is full and it covers nothing
                p.broad &&= p.morph;
                p.whole = p.runs;
                const own = p.morph && p.wave < 0 && p.flip < 0; // a shape gives its own row segments, exact ones
                if (!own) {
                    const bare = runs.map((v, i) => (i % 4 === 2 ? 0 : v));
                    p.partial = alloc(bare.length * 2);
                    new Int16Array(memory.buffer, p.partial, bare.length).set(bare);
                }
                p.veil = data[p.morph ? 'reshape' : 'unfold'](pixelsOf(p), w, h, p.morph || p.draw, [p.x - kx, p.y - ky, kx, ky, NUDGE], { K: every, memory, alloc, at: p.at, runs: own });
                if (own) { p.first = p.veil.first; p.partial = p.veil.runs; }
            }
            if (p.wave >= 0) Object.assign(p, { shift: alloc(max(w, h) * 4), light: alloc(w * 2) });
            if (p.wave >= 0 && data.upright(nodes[p.wave])) { // waves in columns: the bitmap lies rotated, so that every column is contiguous in memory
                const flat = pixelsOf(p).slice();
                p.tall = p.veil ? alloc(w * h * 4) : p.at;
                turn(p, flat, 0, 0, w, h);
            }
            if (p.wave >= 0 && !steady(nodes[p.wave].parent)) { // there is a rotation or scale above the wave: it is first bent on a separate bitmap, and then that one is rotated
                const side = data.upright(nodes[p.wave]);
                const pad = ceil(data.crest(nodes[p.wave]) * view[side ? 3 : 0]) + 1;
                const [px, py] = side ? [0, pad] : [pad, 0];
                const [bw, bh] = [w + 2 * px, h + 2 * py];
                p.bent = { at: alloc(bw * bh * 4), bw, bh, sw: bw - 2, sh: bh - 2, px, py, x: p.x - px / view[0], y: p.y - py / view[3], w: p.w + 2 * px / view[0], h: p.h + 2 * py / view[3] };
            }
            p.bytes = top - from;
        }
        data.sheet.canvas.width = 0;
        data.sheet = null;
    }

    /**
     * Specks come in one of twelve sizes, constant for their whole life. We draw each size once, and then all the specks only shift: several times
     * cheaper than scaling the bitmap down for each of them in every frame.
     */
    const sized = (p, s) => {
        if (s > .999) return p;
        const key = round(s * 1000);
        const sizes = p.sizes ||= new Map();
        let q = sizes.get(key);
        if (!q) {
            const [w, h] = [ceil((p.bw - 2) * s) + 2, ceil((p.bh - 2) * s) + 2];
            q = { at: alloc(w * h * 4), bw: w, bh: h, parts: alloc(16), first: alloc((h + 1) * 4) };
            land(q.parts, 0, q.at, w, 0, 0, w, h);
            target(q.at, q.at, w, h);
            K.affine(p.at, p.bw, p.bh, 0, 0, w, h, 1 / s, 0, 0, 1 / s, p.bw / 2 - w / 2 / s + .5 / s - .5, p.bh / 2 - h / 2 / s + .5 / s - .5, 256, 0, 0);
            q.runs = alloc(K.map_runs(q.parts, 1, h, 0, 0) * 8);
            K.map_runs(q.parts, 1, h, q.first, q.runs);
            q.reach = extent(q, w, h);
            sizes.set(key, q);
        }
        return q;
    };

    // The outermost pixels of the sprite in every eight rows: [left, right].
    function extent(p, w, h) {
        const first = new Int32Array(memory.buffer, p.first, h + 1);
        const runs = new Int16Array(memory.buffer, p.runs, first[h] * 4);
        const out = new Int32Array(ceil(h / 8) * 2).map((_, i) => (i % 2 ? 0 : w));
        for (let v = 0; v < h; v += 1) for (let i = first[v]; i < first[v + 1]; i += 1) {
            const k = (v >> 3) * 2;
            out[k] = min(out[k], runs[i * 4]);
            out[k + 1] = max(out[k + 1], runs[i * 4 + 1]);
        }
        return out;
    }

    const pointer = { x: -1e6, y: -1e6, vx: 0, vy: 0, inside: false };
    const box = (p) => [clamp(round(p.area[0]), 0, W), clamp(round(p.area[1]), 0, H), clamp(round(p.area[2]), 0, W), clamp(round(p.area[3]), 0, H)];

    // ---------- a frame ----------
    const upright = (m) => abs(m[1]) < 1e-5 && abs(m[2]) < 1e-5 && abs(m[0] - 1) < 1e-5 && abs(m[3] - 1) < 1e-5;
    /** A list of tiles in the kernel's memory. The memory may still grow, so the view is created at first use. */
    const covering = (at) => ({ get list() { const v = new Uint8Array(memory.buffer, at, tiles); if (settled) Object.defineProperty(this, 'list', { value: v }); return v; } });
    let settled = false;
    const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const mul = data.mul;
    const fill = (stage, [x0, y0, x1, y1]) => {
        const [a, b] = [max(0, floor(x0 / TW)), min(cols, ceil(x1 / TW))];
        if (a < b) for (let r = max(0, floor(y0 / TH)); r < min(rows, ceil(y1 / TH)); r += 1) stage.flags.fill(1, r * cols + a, r * cols + b);
    };

    /** Waving: the shift of every row or column, zero at the pinned edge. */
    function waver(n, p) {
        const { knot, swell, crease } = data;
        const side = data.upright(n);
        const count = side ? p.bw : p.bh;
        const fine = 256 * view[side ? 3 : 0];
        // A wave is smooth: we compute it at about 64 points, with straight lines between them. Whatever does not depend on time, only once.
        const hop = max(1, floor(count / (64 * max(1, n.waves ?? 1))));
        const knots = Array.from({ length: ceil((count - 1) / hop) + 1 }, (_, k) => knot(n, side ? p.x + p.w * (k * hop - .5) / p.sw : p.y + p.h * (k * hop - .5) / p.sh)); // the middle of the column; column zero is the empty margin
        const [next, lamp] = [new Int32Array(count + hop), new Int16Array(count + hop)];
        let views = null;
        return {
            side, count, next,
            get drawn() { return (views ||= [new Int32Array(memory.buffer, p.shift, count), side ? new Int16Array(memory.buffer, p.light, count) : null])[0]; },
            compute() {
                const o = 2 * Math.PI * n.now / n.every;
                let [v0, l0] = [0, 0];
                for (let k = 0; k < knots.length; k += 1) {
                    const v = swell(knots[k], o) * fine * n.force;
                    const l = side ? crease(knots[k], o) : 0;
                    if (k) for (let i = 0; i < hop; i += 1) { next[(k - 1) * hop + i] = v0 + (v - v0) * i / hop; if (side) lamp[(k - 1) * hop + i] = l0 + (l - l0) * i / hop; }
                    [v0, l0] = [v, l];
                }
                next[(knots.length - 1) * hop] = v0;
                lamp[(knots.length - 1) * hop] = l0;
            },
            /** Copies the computed rows a..b into the kernel. */
            keep(a, b) { this.drawn.set(next.subarray(a, b), a); if (side) views[1].set(lamp.subarray(a, b), a); },
            /**
             * How far (in 1/256 of a pixel) they differ from what is on the image. A 6% change of the shade counts as much as a pixel: the shade also
             * travels along a wave that hardly bends.
             */
            off(a, b) { const d = this.drawn; let most = 0; for (let i = a; i < b; i += min(3, hop)) most = max(most, abs(next[i] - d[i]), side ? 16 * abs(lamp[i] - views[1][i]) : 0); return most; },
        };
    }

    /**
     * A sprite as a block. grain: which speck, when this is the pattern of a spark. when: for an orbit, whether this incarnation is behind the planet
     * or in front of it.
     */
    function figure(p, stage, grain, when) {
        const n = nodes[p.node];
        let art = p; // the bitmap: its own, or a ready speck of the right size
        let free = p.bent || p; // what gets rotated: the bent wave or the sprite itself
        const wave = p.wave >= 0 ? waver(nodes[p.wave], p) : null;
        const [left, right] = [new Int32Array(rows).fill(W), new Int32Array(rows)];
        const box = [W, H, 0, 0]; // where it is on the image
        const now = { m: null, alpha: 0, flat: true, X: 0, Y: 0 };
        let on = false;
        // An upright sprite marks only the tiles in which it really draws something; a rotated or vertically bent one marks whole row segments.
        const plain = () => now.flat && !wave?.side;
        const touch = (a, b) => K.touch(art.first, art.runs, art.bh, now.X, now.Y, wave ? p.shift : 0, stage.mask, cols, rows, a, b);
        const mark = (r) => { for (let c = floor(left[r] / TW); c * TW < right[r]; c += 1) stage.flags[r * cols + c] = 1; };
        const wipe = () => {
            const [a, b] = [floor(box[1] / TH), ceil(box[3] / TH)];
            const whole = !plain();
            if (!whole) touch(a, b);
            for (let r = a; r < b; r += 1) { if (whole) mark(r); left[r] = W; right[r] = 0; }
            box[0] = W; box[1] = H; box[2] = box[3] = 0;
        };
        const put = (r, a, b) => {
            left[r] = max(0, a); right[r] = min(W, b);
            if (left[r] >= right[r]) { left[r] = W; right[r] = 0; return; }
            box[0] = min(box[0], left[r]); box[2] = max(box[2], right[r]); box[1] = min(box[1], r * TH); box[3] = max(box[3], min(H, (r + 1) * TH));
            if (!plain()) mark(r);
        };
        const lines = (y0, y1) => [max(0, floor(y0 / TH)), min(rows, ceil(y1 / TH))];
        // The rows of the sprite that fall into tile row r.
        const slice = (r) => [max(0, r * TH - (now.Y >> 8)), min(art.bh, (r + 1) * TH - (now.Y >> 8))];
        // A waving row lies between its own shift and the shift of the row above it, so a tile row also depends on that one higher up.
        const above = (r) => { const [i, j] = slice(r); return [max(0, i - 1), j]; };
        const lay = (r) => { // a row of tiles under a sprite without rotation
            const [a, b] = slice(r);
            let [x0, x1] = [art.bw, 0];
            for (let k = a >> 3; k <= (b - 1) >> 3; k += 1) { x0 = min(x0, art.reach[k * 2]); x1 = max(x1, art.reach[k * 2 + 1]); }
            let [low, high] = [0, 0];
            if (wave) { const d = wave.drawn; low = 1e9; high = -1e9; for (let i = above(r)[0]; i < b; i += 1) { low = min(low, d[i]); high = max(high, d[i]); } }
            if (x0 < x1) put(r, (now.X + low >> 8) + x0, (now.X + high >> 8) + x1 + 1); else put(r, W, 0);
        };
        const corners = (m, { x, y, w, h } = free) => [apply(m, x, y), apply(m, x + w, y), apply(m, x + w, y + h), apply(m, x, y + h)];
        /** Marks the tiles under a 16×16 cell of the bitmap in which more of the line has been drawn. Enlarged, it reaches half a pixel into its neighbours. */
        const patch = ([u, v]) => {
            const [kx, ky] = [p.w / p.sw, p.h / p.sh];
            const q = corners(now.m, { x: p.x + (u - 1.5) * kx, y: p.y + (v - 1.5) * ky, w: 17 * kx, h: 17 * ky });
            const [xs, ys] = [q.map(c => c[0]), q.map(c => c[1])];
            fill(stage, [min(...xs) - 1, min(...ys) - 1, max(...xs) + 1, max(...ys) + 1]);
        };
        // A large, opaque sprite covers what lies under it: it knows the tiles under which nothing needs painting. For a shape that changes in every
        // frame that costs more than it gives, unless there is an effect below.
        const map = grain === undefined && !wave && p.broad && (!p.morph || stage.items.some(item => item.fx)) ? alloc(tiles) : 0;
        const cover = map && covering(map);
        const shade = () => { if (now.flat && now.alpha === 256) K.shadow(p.first, p.runs, p.bh, now.X, now.Y, map, cols, rows); };
        const slack = () => p.slack * ease;
        const bend = () => { // bends the wave on a bitmap of its own
            const { at, bw, bh, px, py } = free;
            wave.keep(0, wave.count);
            new Uint8Array(memory.buffer, at, bw * bh * 4).fill(0);
            target(at, at, bw, bh);
            if (wave.side) K.columns(p.tall, p.bw, p.bh, 0, py * 256, 256, p.shift, p.light); else K.sprite(p.parts, p.bh, p.first, p.runs, px * 256, 0, 256, p.shift);
            target(stage.at, stage.under, W, H);
        };

        return {
            piece: p,
            box,
            map,
            cover,
            mark(t, _, force) {
                if (n && !n.moved) return; // the group has not stirred, so the sprite is where it was
                let m = n ? mul(view, n.matrix) : view;
                if (p.frame) m = mul(m, p.frame);
                let light = n ? n.alpha : 1;
                let size = 0;
                if (grain !== undefined) {
                    const q = data.particle(n, grain, n.now);
                    m = mul(m, data.pose({ x: q.x, y: q.y, turn: q.turn, sx: q.s * (q.long || 1), sy: q.s }, [p.x + p.w / 2, p.y + p.h / 2]));
                    light *= q.alpha;
                    if (upright(n.matrix) && !q.long && !n.turn) size = q.s;
                }
                const alpha = round(256 * clamp(light, 0, 1));
                if (!alpha || (when && (when === 'behind') !== nodes[p.flip].hidden)) { if (on) { wipe(); if (map) cover.list.fill(0); } on = false; return; }
                const next = size ? sized(p, size) : art;
                // An opacity changed by less than 2 of 256 is at most two levels of brightness on the brightest pixel.
                const stays = on && !force && art === next && abs(alpha - now.alpha) < max(1, 2 * ease) && (alpha < 256 || now.alpha === 256) && data.near(p, m, now.m, slack());
                if (on && !stays) wipe(); // now, because a new shape has other row segments
                const fresh = p.veil ? p.veil.show(nodes[p.veil.node].pose, !ease, stays && now.flat && !wave ? [stage.mask, cols, rows, now.X, now.Y] : undefined) : [];
                if (p.veil) p.runs = p.veil.full ? p.whole : p.partial;
                if (p.tall) for (const [x, y] of fresh) turn(p, pixelsOf(p), x, y, x + 16, y + 16);
                if (wave) wave.compute();
                const same = stays && !(wave && fresh.length);
                if (same && (!wave || wave.off(0, wave.count) < slack() * 256)) {
                    fresh.forEach(patch);
                    if (map && p.morph) { cover.list.fill(0); shade(); } // another shape covers other tiles
                    return;
                }
                if (same && now.flat && !wave.side) { // stands in place and waves: only the rows that have visibly bent
                    const [a, b] = lines(now.Y >> 8, (now.Y >> 8) + art.bh); // all of them: a wave can push into the frame a row that was not there
                    const bent = [];
                    for (let r = a; r < b; r += 1) { const [i, j] = above(r); if (wave.off(i, j) >= slack() * 256) { bent.push(r); touch(r, r + 1); } }
                    for (const r of bent) wave.keep(...(r > a ? slice : above)(r)); // the row above belongs to the neighbour, and above the first one to nobody
                    for (const r of bent) { lay(r); touch(r, r + 1); }
                    return;
                }
                if (on) wipe();
                on = true;
                art = next;
                Object.assign(now, { m, alpha });
                if (map) cover.list.fill(0);
                now.flat = !!size || p.still || (wave && !p.bent) || (abs(m[1]) < 1e-5 && abs(m[2]) < 1e-5 && abs(m[0] - view[0]) < 1e-5 && abs(m[3] - view[3]) < 1e-5);
                if (now.flat) {
                    const [cx, cy] = apply(m, p.x + p.w / 2, p.y + p.h / 2);
                    const [x, y] = art === p ? [cx - p.w / 2 * view[0], cy - p.h / 2 * view[3]] : [cx - art.bw / 2 + 1, cy - art.bh / 2 + 1];
                    [now.X, now.Y] = [round((x - 1) * 256), round((y - 1) * 256)];
                    if (wave) wave.keep(0, wave.count);
                    if (wave?.side) {
                        let most = 0;
                        for (const v of wave.drawn) most = max(most, abs(v));
                        const [a, b] = lines(y - 2 - most / 256, y + p.bh + 1 + most / 256);
                        for (let r = a; r < b; r += 1) put(r, now.X >> 8, (now.X >> 8) + p.bw + 1);
                    } else { const [a, b] = lines(now.Y >> 8, (now.Y >> 8) + art.bh); for (let r = a; r < b; r += 1) lay(r); touch(a, b); }
                    if (map) shade();
                    return;
                }
                if (!wave) free = data.bitmap(p, m, view);
                // Rotated: in every row of tiles only what its quadrilateral really crosses.
                const q = corners(m);
                const ys = q.map(c => c[1]);
                const [a, b] = lines(min(...ys) - 1, max(...ys) + 1);
                for (let r = a; r < b; r += 1) {
                    const [top_, bottom] = [r * TH - 1, (r + 1) * TH + 1];
                    let [x0, x1] = [Infinity, -Infinity];
                    for (let i = 0; i < 4; i += 1) {
                        const [[ax, ay], [bx, by]] = [q[i], q[(i + 1) % 4]];
                        if (max(ay, by) < top_ || min(ay, by) > bottom) continue;
                        const at = (y) => ax + (bx - ax) * clamp((y - ay) / (by - ay), 0, 1);
                        for (const x of abs(by - ay) < 1e-6 ? [ax, bx] : [at(top_), at(bottom)]) { x0 = min(x0, x); x1 = max(x1, x); }
                    }
                    put(r, floor(x0) - 1, ceil(x1) + 1);
                }
                const i = data.invert(m);
                const [sx, sy] = [free.sw / free.w, free.sh / free.h];
                const [c0, c1, c2, c3] = [i[0] * sx, i[1] * sy, i[2] * sx, i[3] * sy];
                now.args = [c0, c1, c2, c3, c0 * .5 + c2 * .5 + (i[4] - free.x) * sx + .5, c1 * .5 + c3 * .5 + (i[5] - free.y) * sy + .5];
                now.bounds = [max(0, floor(min(...q.map(c => c[0]))) - 1), max(0, floor(min(...ys)) - 1), min(W, ceil(max(...q.map(c => c[0]))) + 1), min(H, ceil(max(...ys)) + 1)];
                if (wave) bend();
            },
            draw() {
                if (!on) return;
                if (!now.flat) K.affine(free.at, free.bw, free.bh, ...now.bounds, ...now.args, now.alpha, p.flat, free.gaps);
                else if (wave?.side) K.columns(p.tall, p.bw, p.bh, now.X, now.Y, now.alpha, p.shift, p.light);
                else K.sprite(art.parts, art.bh, art.first, art.runs, now.X, now.Y, now.alpha, wave ? p.shift : 0);
            },
        };
    }

    // ---------- layers ----------
    // An effect that reads what lies under it (reads: water, a lens) starts a new layer, so it never reads itself. The rest fits into one.
    const stages = [];
    const open = (extra) => { const s = { items: [], ...extra }; stages.push(s); return s; };
    let stage = open();
    // A block behind a window marks its changes on a separate list (veil): only the tiles seen through that window get from there onto the shared
    // one.
    const veil = kept.length && alloc(tiles);
    let veiled = null;
    const seat = (p) => (p.glass ? Object.create(stage, { mask: { value: veil }, flags: { get: () => veiled } }) : stage);
    const add = (p, item) => { item.glass = p.glass; stage.items.push(item); };
    const effects = {};
    if (files.length) {
        const the = {
            K: every, clip, memory, alloc, floats, brief, release, clamp, W, H, TW, TH, cols, rows, tiles, dots, NUDGE, pointer, covering, fill, gather,
            hash: data.hash, get ease() { return ease; },
            f32: (at, n) => new Float32Array(memory.buffer, at, n),
            LEVEL: .8, // this many levels of brightness (of 255) have to add up in a tile before it is repainted
            light_: (n) => (n ? n.alpha : 1),
            /** The tiles that a rectangle covers entirely. */
            seal: (cover, [x0, y0, x1, y1]) => cover.list.forEach((_, i, a) => { const [x, y] = [i % cols * TW, floor(i / cols) * TH]; a[i] = x >= x0 && y >= y0 && min(W, x + TW) <= x1 && min(H, y + TH) <= y1 ? 1 : 0; }),
            // An effect does not rotate with its parent, but it travels with it.
            move: (n, p) => {
                if (!n) return [0, 0];
                const m = n.matrix;
                const [cx, cy] = p.middle;
                const [x, y] = apply(m, cx, cy);
                return [(x - cx) * view[0], (y - cy) * view[3]];
            },
        };
        for (const file of files) Object.assign(effects, file.createEffects?.(the));
    }
    const flips = pieces.filter(q => q.flip >= 0);
    pieces.forEach((p, i) => {
        const make = effects[p.fx];
        // The layer of an effect that reads ends the one below it together with its windows, so a translucent group would be laid down in two parts
        // and show through itself. Water has always been painted like that ("What not to combine" in the guide).
        for (const o of p.glass || none) { if (o.faint > 1 && make?.reads && !make.hides) throw RangeError(`${p.fx} over something in the same translucent group (opacity, mask)`); o.faint &&= 2; }
        for (const q of flips) if (q.anchor === i) add(q, { ...figure(q, seat(q), undefined, 'behind'), rear: true });
        if (!p.fx) {
            const n = nodes[p.node];
            if (n?.kind === 'particles' || n?.kind === 'burst') {
                if (n.kind === 'particles' && !n.turn) for (let k = 0; k < 12; k += 1) sized(p, .45 + .05 * k); // now, because memory may not grow during a frame
                for (let k = 0; k < n.count; k += 1) add(p, figure(p, seat(p), k));
            }
            else add(p, figure(p, seat(p), undefined, p.flip >= 0 && p.anchor >= 0 ? 'front' : ''));
            return;
        }
        // A swarm flies out beyond its shape, so it paints on a larger field.
        if (p.fx === 'swarm') { const m = min(p.area[2] - p.area[0], p.area[3] - p.area[1]) * .3; p.area = [p.area[0] - m, p.area[1] - m, p.area[2] + m, p.area[3] + m]; p.grown = m; }
        p.box = box(p);
        if (make.reads && stage.items.length) { if (make.hides && p.node < 0 && !p.glass) stage.hidden = p.box; stage = open(); }
        const last = i === pieces.length - 1;
        const from = top;
        const made = make(p, nodes[p.node], seat(p));
        p.bytes = top - from;
        for (const item of made) { item.piece = p; item.delay = p.delay || 0; item.fx ??= true; item.rides = p.node >= 0 && /^(globe|relief|snowflake)$/.test(p.fx); }
        if (p.fx === 'swarm') { add(p, made[0]); stage.dots = made[1]; if (p.glass) Object.assign(made[1], { glass: p.glass, kept: alloc(W * H * 4) }); if (!last) stage = open(); } else for (const item of made) add(p, item);
    });
    let back = 0;
    stages.forEach((s, i) => {
        // Under water that spans the full width down to the bottom of the scene, nobody paints or reads anything: the layer ends at its edge.
        const [x0, y0, x1, y1] = s.hidden || [];
        const tall = x0 === 0 && x1 === W && y1 === H ? clamp(ceil(y0 / TH) * TH, TH, H) : H; // at least one row, because the reflection is taken from it
        if (!i) { const seen = data.back.data.subarray(0, W * (s.items[0]?.reads ? H : tall) * 4); back = alloc(seen.length); new Uint8Array(memory.buffer, back).set(seen); } // glass that reaches over the edge of water shows the background from further down
        s.under = i ? stages[i - 1].at : back;
        if (i < stages.length - 1) s.at = alloc(W * tall * 4);
        [s.mask, s.clean, s.wait, s.rubbed] = [alloc(tiles), alloc(tiles), alloc(tiles), alloc(tiles)]; // changed in this frame, painted, waiting
    });
    for (const { items } of stages) if (items.length > 1) for (const item of items) item.field?.stash();
    release(data.back.data);
    data.back = null;
    // The tiles the screen has not received yet.
    const owed = alloc(tiles);
    // The image comes last of all: until now this place held data needed only for building, and the kernel's memory never shrinks.
    const image = stages.at(-1).at = alloc(W * H * 4);
    settled = true;
    if (veil) veiled = new Uint8Array(memory.buffer, veil, tiles);
    const debt = new Uint8Array(memory.buffer, owed, tiles);
    for (const s of stages) {
        [s.flags, s.done, s.todo] = [s.mask, s.clean, s.wait].map(at => new Uint8Array(memory.buffer, at, tiles));
        s.stirred = s.flags; // what has changed under the block that is being marked, also when it marks its own changes on another list
        s.solid = s.items.map((item, k) => (item.map ? k : -1)).filter(k => k >= 0).reverse();
        s.lines = Array.from({ length: rows }, () => []);
        s.items.forEach((item, i) => { item.order = i; item.field?.stagger(); });
    }
    const ready = new Uint8ClampedArray(memory.buffer, image, W * H * 4);

    /** The marked tiles in rows a..b as rectangles. A gap of one tile is cheaper to paint over than to start a new rectangle. */
    function gather(flags, done, a, b, screen) {
        const spare = screen?.call || 0, strips = screen?.strips;
        const rects = [];
        let [row, near] = [0, []];
        for (let i = flags.indexOf(1, a * cols), end; i >= 0 && i < b * cols; i = flags.indexOf(1, end)) {
            const r = floor(i / cols);
            if (r > row) { near = near.filter(q => q[3] >= r * TH); row = r; }
            const to = (r + 1) * cols;
            end = i;
            do { flags[end] = 0; done[end] = 1; end += 1; } while (end < to && (flags[end] || flags[end + 1] && end + 1 < to));
            const x0 = (i % cols) * TW, y0 = r * TH, x1 = min(W, (end - r * cols) * TW), y1 = min(H, y0 + TH);
            // Safari copies a strip of width W. Neighbouring strips together cost the same, overlapping ones cost less.
            const q = strips ? near[0] : near.find(p => (max(p[2], x1) - min(p[0], x0)) * (y1 - p[1]) <= (p[2] - p[0]) * (p[3] - p[1]) + (x1 - x0) * (y1 - y0) + spare);
            if (q) { q[0] = min(q[0], x0); q[2] = max(q[2], x1); q[3] = y1; } else { rects.push([x0, y0, x1, y1]); near.push(rects.at(-1)); }
        }
        return rects;
    }

    /**
     * Bands of one row of tiles: the background, fields and sprites of a band meet while it is still in the CPU cache. With each, the number of the
     * block to start painting from: whatever is entirely covered by water or a planet is not computed at all (-1 = from the background).
     */
    function bands(rects, s) {
        const out = [];
        for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < y1; y += TH) {
            const end = min(y1, y + TH);
            if (!s.solid.length) { out.push([[x0, y, x1, end], -1]); continue; }
            let last = null;
            for (let x = x0; x < x1; x += TW) {
                const [to, tile] = [min(x1, x + TW), y / TH * cols + x / TW];
                const base = s.solid.find(k => s.items[k].cover.list[tile]) ?? -1;
                if (last && last[1] === base) last[0][2] = to; else out.push(last = [[x, y, to, end], base]);
            }
        }
        return out;
    }

    /**
     * From windows a to windows b (lists starting from the widest): closes those that have ended, opens the next ones and clips the painting of band
     * q to what is seen through them.
     */
    function look(a, b, q) {
        const [x0, y0, x1, y1] = q;
        const pane = (o, i, mix) => {
            const [from, to] = o.rows[y0 / TH];
            const left = max(x0, from);
            clip(left, y0, max(left, min(x1, to)), y1);
            if (mix !== undefined) K.pane(o.tiles, kept[i] - y0 * W * 4, cols, mix);
        };
        let n = 0;
        while (n < a.length && a[n] === b[n]) n += 1;
        for (let i = a.length - 1; i >= n; i -= 1) pane(a[i], i, 1);
        if (n < b.length) for (; n < b.length; n += 1) pane(b[n], n, 0); else if (n) pane(b[n - 1]); else clip(...q);
    }

    return {
        size: () => memory.buffer.byteLength,
        point(x, y) { pointer.to = [x, y]; },
        /**
         * A frame. exact: repaint everything exactly (screenshots, tests); from, to: the visible rows of the image; half: on overloaded hardware
         * effects are computed every other frame, in turns, and sprites in every frame.
         */
        paint(screen, t, dt, { exact = false, from = 0, to = H, half = false } = {}) {
            if (pointer.to) {
                const [x, y] = pointer.to;
                pointer.inside = x >= 0 && y >= 0 && x < W && y < H;
                [pointer.vx, pointer.vy] = pointer.x > -1e5 ? [x - pointer.x, y - pointer.y] : [0, 0];
                [pointer.x, pointer.y] = [x, y];
            }
            const force = exact || !this.shown;
            this.shown = true;
            ease = exact ? 0 : 1;
            let need = force ? [0, rows] : [clamp(floor(from / TH), 0, rows), clamp(ceil(to / TH), 0, rows)];
            const seen = need;
            // Water on the screen also needs what it reflects, even when that has already left the window.
            for (let i = stages.length - 1; i >= 0; i -= 1) {
                stages[i].need = need;
                const [from, to] = need;
                if (from < to) for (const item of stages[i].items) {
                    const more = item.reads?.(from * TH, to * TH);
                    if (more) need = [min(need[0], clamp(floor(more[0] / TH), 0, rows)), max(need[1], clamp(ceil(more[1] / TH), 0, rows))];
                }
            }
            let below = null;
            for (const s of stages) {
                const { flags, done, todo, need: [a, b] } = s;
                target(s.at, s.under, W, H);
                if (below) K.merge(s.mask, below, tiles);
                done.fill(0);
                if (s.dots) { s.dots.mark(t + s.dots.delay, dt); new Uint8Array(memory.buffer, s.rubbed, tiles).fill(0); s.dots.rub(s.rubbed); }
                for (const item of s.dots ? [...s.items, s.dots] : s.items) item.gone = item.piece.gone && !force; // a hidden effect computes and paints nothing
                for (const [i, item] of s.items.entries()) {
                    if (item.gone) continue;
                    if (item.map) K.hush(s.mask, item.map, tiles); // whatever changed underneath is covered
                    // An effect outside the window is not computed at all; when it returns, all of it is repainted.
                    if (item.fx && !item.rides && !force && (item.box[3] <= a * TH || item.box[1] >= b * TH) && item.box[2]) { if (item.away) item.away(); else fill(s, item.box); }
                    else if (half && item.fx && !force && (item.beat = (item.beat ?? i) + 1) % 2) item.owed = (item.owed || 0) + dt;
                    else { item.mark(t + (item.delay || 0), dt + (item.owed || 0), force); item.owed = 0; }
                    if (item.glass) {
                        const { seen, full } = item.glass.at(-1);
                        K.both(veil, seen, veil, tiles);
                        K.queue(s.mask, veil, tiles);
                        if (item.map) K.both(item.map, full, item.map, tiles); // it covers only where the window does not clip it
                    }
                }
                K.queue(s.wait, s.mask, tiles);
                if (force) todo.fill(1);
                if (s.hidden) { // nobody will see what the water covers
                    const [x0, y0, x1, y1] = s.hidden;
                    const [c0, c1] = [ceil(x0 / TW), x1 >= W ? cols : floor(x1 / TW)];
                    if (c0 < c1) for (let r = ceil(max(1, y0) / TH); r < (y1 >= H ? rows : floor(y1 / TH)); r += 1) todo.fill(0, r * cols + c0, r * cols + c1);
                }
                for (const item of s.items) if (!item.gone) item.refresh?.(a, b);
                const rects = gather(todo, done, a, b);
                // Which block reaches which row of tiles: with a hundred sprites much cheaper than asking each one at every rectangle.
                if (rects.length) {
                    for (let r = a; r < b; r += 1) s.lines[r].length = 0;
                    for (const item of s.items) for (let r = max(a, floor(item.box[1] / TH)); r < b && r * TH < item.box[3]; r += 1) s.lines[r].push(item);
                }
                for (const [q, base] of bands(rects, s)) {
                    clip(...q);
                    const first = s.items[max(0, base)];
                    const fresh = base < 0 && !first?.glass && !first?.gone && first?.fresh?.(...q); // the first block takes the background from the lower layer by itself
                    if (base < 0 && !fresh) K.restore();
                    let through = none; // the windows through which what we are painting now is seen
                    for (const item of s.lines[q[1] / TH]) if (!item.gone && item.order >= base && item.box[0] < q[2] && item.box[2] > q[0]) {
                        const own = item.glass || none;
                        // On its way behind a planet a moon may have to go in the middle of a group that it does not belong to. It is painted on the
                        // group and on what lies under it: this is the same as under the whole group, and the group stays one whole.
                        if (item.rear && own.at(-1) === through[own.length - 1]) {
                            for (let i = own.length; i <= through.length; i += 1) { target(i < through.length ? kept[i] - q[1] * W * 4 : s.at, s.under, W, H); look(own, own, q); item.draw(0, q); }
                            look(through, through, q);
                            continue;
                        }
                        if (own !== through) look(through, through = own, q);
                        item.draw(fresh && item === first ? 1 : 0, q);
                    }
                    if (through[0]) look(through, none, q);
                }
                for (const item of s.items) item.settle?.(s.clean);
                if (s.dots) {
                    K.merge(s.clean, s.rubbed, tiles);
                    const { glass = [], kept: under } = s.dots;
                    const [x0, y0, x1, y1] = s.dots.box; // the window counts only as far as the swarm reaches
                    const near = () => clip(x0, max(y0, a * TH), x1, min(y1, b * TH));
                    near();
                    for (const o of glass) K.pane(o.tiles, under, cols, 0);
                    clip(0, a * TH, W, b * TH);
                    if (!s.dots.gone) s.dots.dot(s.clean);
                    near();
                    for (const o of [...glass].reverse()) K.pane(o.tiles, under, cols, 1);
                }
                below = s.clean;
            }
            // Separate places that changed (an aurora at the top, water at the bottom) are handed over separately, without the middle, which stands
            // still. A swarm wipes its points also outside the visible band: that waits until it can be seen.
            K.merge(owed, below, tiles);
            const rects = gather(debt, stages.at(-1).done, ...seen, screen);
            if (!rects.length || !screen) return;
            // A separate rectangle costs Chrome as much as about 4096 pixels. The whole image may be handed over only when nothing outside the
            // visible band is waiting.
            const cost = rects.reduce((sum, [x0, y0, x1, y1]) => sum + (x1 - x0) * (y1 - y0) + 4096, 0);
            if (cost > screen.whole * W * H && !debt.includes(1)) this.show(screen); else screen.put(ready, W, H, rects);
        },
        /**
         * A look at the cost, see stats(svg): from now on counts in how many tiles per frame, on average, each piece is painted. Returns a function
         * that ends it. The counters wrap the blocks only for that time, so an ordinary frame knows nothing about them.
         */
        meter() {
            const undo = [];
            const wrap = (owner, name, more) => { const was = owner[name]; owner[name] = (...how) => more(() => was.apply(owner, how), how[1]); undo.push(() => { owner[name] = was; }); };
            const sum = (list) => list.reduce((x, v) => x + v, 0);
            const rows = [this, ...pieces].map(p => (p.row = { tiles: 0, bytes: p.bytes || memory.buffer.byteLength }));
            let frames = 0;
            wrap(this, 'paint', (work) => { work(); frames += 1; for (const s of stages) rows[0].tiles += sum(s.done); });
            for (const s of stages) {
                for (const item of s.items) wrap(item, 'draw', (work, q) => { work(); item.piece.row.tiles += max(0, ceil((min(q[2], item.box[2]) - max(q[0], item.box[0])) / TW)); });
                if (s.dots) wrap(s.dots, 'dot', (work) => { const was = s.done.slice(); s.done.fill(0); work(); s.dots.piece.row.tiles += sum(s.done); was.forEach((v, i) => { if (v) s.done[i] = v; }); }); // the points of a swarm place themselves, over the whole layer, also where the previous ones have just left
            }
            return () => { for (const put of undo) put(); return rows.map(({ tiles: n, bytes }) => ({ tiles: n / (frames || 1), bytes })); };
        },
        /** The next build compiles the kernels anew. */
        forget() { compiled.clear(); },
        /** Hands over the whole image as it is: the canvas was empty or asleep. */
        show(screen) { screen.put(ready, W, H, [[0, 0, W, H]]); },
    };
}
