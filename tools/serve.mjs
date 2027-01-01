/*
 * A static server for the examples and the tests, without dependencies: node tools/serve.mjs [port]
 * On this computer only. /wingbeat/ leads to dist, everything else to the repository.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', md: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8' };

/**
 * For the tests. extra: path -> { body, headers } of a page made on the fly or { path, headers } of a file to serve instead, or a promise of one;
 * headers: added to every answer.
 */
export function serve(port = 0, extra = () => null, headers = {}) {
    const server = createServer(async (question, answer) => {
        for (const [name, value] of Object.entries(headers)) answer.setHeader(name, value);
        let path;
        try { path = decodeURIComponent(new URL(question.url, 'http://localhost').pathname); } catch { answer.writeHead(400, { 'content-type': TYPES.txt }).end('not an address'); return; } // for example /%
        const made = await extra(path);
        if (made?.path) { path = made.path; for (const [name, value] of Object.entries(made.headers ?? {})) answer.setHeader(name, value); } else if (made) { answer.writeHead(200, { 'content-type': TYPES.html, 'cache-control': 'no-store', ...made.headers }).end(made.body); return; }
        let file = new URL(`.${path.replace(/^\/wingbeat\//, '/dist/')}`, ROOT);
        try {
            if (!file.href.startsWith(ROOT.href) || /\/\./.test(path)) throw new Error('outside');
            if ((await stat(file)).isDirectory()) {
                if (!path.endsWith('/')) { answer.writeHead(302, { location: `${path}/` }).end(); return; }
                file = new URL('index.html', file);
            }
            const body = await readFile(file);
            answer.writeHead(200, { 'content-type': TYPES[file.pathname.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
        } catch { answer.writeHead(404, { 'content-type': TYPES.txt }).end('not found'); }
    });
    return new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => done({ server, root: `http://127.0.0.1:${server.address().port}/` })); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.argv[2] ?? 8080);
    const { root } = await serve(port).catch((error) => {
        console.error(error.code === 'EADDRINUSE' ? `port ${port} is taken, choose another one: npm run serve -- ${port + 1}` : error.message);
        process.exit(1);
    });
    console.log(`${root}examples/`);
}
