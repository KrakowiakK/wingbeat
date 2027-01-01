// The small servers of the repository: node tests/serve.test.mjs. Whatever somebody asks for, a server answers and goes on; an exception in one answer
// would close it, with all the pages that are open on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../tools/serve.mjs';

/** The number of the answer. The line goes out as it is, because fetch() would repair the address first. */
const ask = (root, line, head = 'Host: localhost\r\n') => new Promise((done, fail) => {
    const { port } = new URL(root);
    let text = '';
    const socket = connect(port, '127.0.0.1', () => { socket.write(`${line}\r\n${head}Connection: close\r\n\r\n`); });
    socket.on('data', (d) => { text += d; }).on('error', fail).on('close', () => done(Number(text.split(' ')[1])));
    socket.setTimeout(2000, () => { socket.destroy(new Error(`no answer to ${line}`)); });
});

test('the server of the examples answers a broken address with 400, a strange one with 404, and goes on', async () => {
    const { server, root } = await serve();
    try {
        for (const path of ['/%', '/%E0%A4%A', '/examples/%zz.html', '//', 'http://[']) assert.equal(await ask(root, `GET ${path} HTTP/1.1`), 400, path);
        for (const path of ['/none', '/%00', '/%2e%2e/%2e%2e/etc/hosts', '/.git/config', '/%2egit/config', '/%5c%5cx', '/dist/%0d%0a', '/wingbeat/%2F%2F']) assert.equal(await ask(root, `GET ${path} HTTP/1.1`), 404, path);
        assert.equal(await ask(root, 'GET /examples HTTP/1.1'), 302);
        assert.equal(await ask(root, 'GET /examples/?a=%#% HTTP/1.1'), 200);
        assert.equal(await ask(root, 'GET /wingbeat/wingbeat.js HTTP/1.1'), 200);
    } finally { server.close(); }
});

test('the server of the race does the same', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'serve-test-'));
    writeFileSync(join(dir, 'engine.txt'), 'x');
    process.env.BENCH_PAGES = dir;
    const { visit, stop } = await (await import('../bench/server.mjs')).serve();
    try {
        const { url } = visit('a.html');
        for (const path of ['//', 'http://[']) assert.equal(await ask(url, `GET ${path} HTTP/1.1`), 400, path);
        assert.equal(await ask(url, 'GET /engine.txt HTTP/1.0', ''), 400, 'without a host');
        assert.equal(await ask(url, 'GET /% HTTP/1.1'), 404);
        assert.equal(await ask(url, 'GET /engine.txt HTTP/1.1'), 200);
    } finally { stop(); delete process.env.BENCH_PAGES; rmSync(dir, { recursive: true }); }
});
