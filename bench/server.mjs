// The server of the race: everything from memory, gzip as in production. Every visit has a host of its own (v12.localhost), so it starts with an empty cache
// and in a new process, and a file asked for twice by the same page (by a worker, for example) comes from the cache, as it does for a person.
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm' };
const read = (dir, base = '') => readdirSync(dir).flatMap((f) => {
    if (statSync(join(dir, f)).isDirectory()) return read(join(dir, f), `${base}/${f}`);
    const body = readFileSync(join(dir, f));
    return [[`${base}/${f}`, { type: TYPES[f.split('.').pop()] || 'application/octet-stream', body, zipped: gzipSync(body, { level: 6 }) }]];
});

/** links: name -> null or { ms, mbit }, a simulated network: the delay of every request and the bandwidth shared by one visit. */
export async function serve(links = { fast: null }) {
    const dir = process.env.BENCH_PAGES || fileURLToPath(new URL('public', import.meta.url));
    if (!existsSync(join(dir, 'engine.txt')) || !statSync(join(dir, 'engine.txt')).size) { console.error(`There are no pages in ${dir}: run "node build.mjs" first.`); process.exit(1); }
    const files = new Map(read(dir));
    const asked = new Map(), ports = {}, servers = [];
    for (const [name, link] of Object.entries(links)) {
        const free = new Map(); // host -> when its link will be free
        const server = createServer((question, answer) => {
            if (!question.headers.host || !URL.canParse(question.url, 'http://x')) { answer.writeHead(400).end(); return; } // not one of ours
            const host = question.headers.host.split('.')[0], path = new URL(question.url, 'http://x').pathname, file = files.get(path), key = `${name}/${host}`;
            if (!asked.has(key)) asked.set(key, []);
            if (!file) { answer.writeHead(404).end(); asked.get(key).push([path, 0]); return; }
            const zip = /gzip/.test(question.headers['accept-encoding'] || ''), body = zip ? file.zipped : file.body;
            asked.get(key).push([path, body.length]);
            const headers = { 'content-type': file.type, 'content-length': body.length, 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*', ...(zip ? { 'content-encoding': 'gzip' } : {}) };
            if (!link) { answer.writeHead(200, headers).end(body); return; }
            const CHUNK = 16384, perChunk = CHUNK * 8 / (link.mbit * 1000);
            setTimeout(() => {
                answer.writeHead(200, headers);
                let i = 0;
                const next = () => {
                    if (answer.destroyed) return;
                    if (i >= body.length) { answer.end(); return; }
                    const when = Math.max(performance.now(), free.get(host) || 0) + perChunk * Math.min(1, (body.length - i) / CHUNK);
                    free.set(host, when);
                    const chunk = body.subarray(i, i + CHUNK);
                    i += CHUNK;
                    setTimeout(() => { answer.write(chunk); next(); }, Math.max(0, when - performance.now()));
                };
                next();
            }, link.ms);
        });
        await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
        servers.push(server);
        ports[name] = server.address().port;
    }
    let count = 0;
    const run = Date.now().toString(36);
    return {
        /** The address of a new visit, and a function that says what this visit has downloaded: [path, bytes over the network]. */
        visit: (page, link = 'fast') => { count += 1; const host = `v${run}${count}`; return { url: `http://${host}.localhost:${ports[link]}/pages/${page}`, downloaded: () => asked.get(`${link}/${host}`) || [] }; },
        stop: () => { for (const s of servers) { s.close(); s.closeAllConnections(); } },
    };
}
