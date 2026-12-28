import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { startServer, tempDir, type TestServer } from './helpers';

describe('entrega do front-end (cache, compressão, app instalável)', () => {
  let s: TestServer; let out: string;
  before(async () => { out = tempDir(); execFileSync('node', ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'scripts/build-web.ts'], { env: { ...process.env, STUDIUM_WEB_OUT: out }, stdio: 'pipe' }); s = await startServer({ webDir: out }); });
  after(async () => { await s?.close(); fs.rmSync(out, { recursive: true, force: true }); });
  /** Sem descompressão automática (o fetch do Node esconderia o gzip). */
  const raw = (url: string, headers: Record<string, string> = {}) => new Promise<{ status: number; h: http.IncomingHttpHeaders; body: Buffer }>((ok, no) => { http.get(s.baseUrl + url, { headers }, (r) => { const b: Buffer[] = []; r.on('data', (x) => b.push(x)); r.on('end', () => ok({ status: r.statusCode ?? 0, h: r.headers, body: Buffer.concat(b) })); }).on('error', no); });

  it('gzip só para quem aceita, com o mesmo conteúdo', async () => {
    const plain = await raw('/app.js'); const gz = await raw('/app.js', { 'accept-encoding': 'gzip, br' });
    assert.equal(plain.h['content-encoding'], undefined); assert.equal(gz.h['content-encoding'], 'gzip'); assert.equal(gz.h.vary, 'Accept-Encoding'); assert.match(String(gz.h['content-type']), /javascript/);
    assert.ok(gunzipSync(gz.body).equals(plain.body)); assert.ok(gz.body.length < plain.body.length / 2); assert.equal(Number(gz.h['content-length']), gz.body.length); assert.notEqual(gz.h.etag, plain.h.etag);
  });
  it('arquivos sem hash são revalidados (304) e mudam de ETag quando mudam; só chunks/ é imutável', async () => {
    for (const f of ['/', '/hoje', '/app.js', '/app.css', '/sw.js', '/manifest.webmanifest']) { const r = await raw(f); assert.equal(r.status, 200, f); assert.equal(r.h['cache-control'], 'no-cache', f); const again = await raw(f, { 'if-none-match': String(r.h.etag) }); assert.equal(again.status, 304, f); assert.equal(again.body.length, 0); }
    const chunk = fs.readdirSync(path.join(out, 'chunks')).find((f) => /^App-.*\.js$/.test(f))!; assert.match(String((await raw(`/chunks/${chunk}`)).h['cache-control']), /immutable/);
    const old = String((await raw('/app.css')).h.etag); fs.appendFileSync(path.join(out, 'app.css'), '\n/* v2 */'); const r = await raw('/app.css', { 'if-none-match': old }); assert.equal(r.status, 200); assert.match(r.body.toString(), /v2/);
  });
  it('manifesto e ícones válidos; o service worker só lista arquivos que existem e recebeu versão', async () => {
    const m = JSON.parse((await raw('/manifest.webmanifest')).body.toString()); assert.equal(m.display, 'standalone'); assert.ok(m.icons.some((i: any) => i.purpose === 'maskable'));
    for (const i of m.icons) { const r = await raw(i.src); assert.equal(r.h['content-type'], 'image/png'); const [w, h] = i.sizes.split('x').map(Number); assert.deepEqual([r.body.readUInt32BE(16), r.body.readUInt32BE(20)], [w, h], i.src); }
    const sw = (await raw('/sw.js')).body.toString(); assert.doesNotMatch(sw, /__VERSION__/); const files = [...sw.matchAll(/'(\/[^']+\.(?:html|png|css|woff2))'/g)].map((x) => x[1]!); assert.ok(files.length >= 5); for (const f of files) assert.equal((await raw(f)).status, 200, f);
  });
  it('caminho fora da pasta continua bloqueado', async () => { for (const u of ['/..%2f..%2fpackage.json', '/%2e%2e/package.json', '/chunks/..%2f..%2fpackage.json']) { const r = await raw(u); assert.ok(r.status === 404 || !/"studium"/.test(r.body.toString()), u); } });
});
