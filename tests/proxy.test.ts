import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { startServer } from './helpers';

let n = 0;
const register = (base: string, headers: Record<string, string>) => fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ name: 'A', email: `p${n++}@t.com`, password: 'senha-forte-123' }) }).then((r) => r.status);

describe('atrás do proxy da hospedagem', { timeout: 60_000 }, () => {
  it('com o cabeçalho configurado, cada IP tem o próprio limite; o trecho forjado pelo cliente não vale', async () => {
    const s = await startServer({ clientIpHeader: 'x-forwarded-for' });
    try {
      for (let i = 0; i < 20; i++) assert.equal(await register(s.baseUrl, { 'X-Forwarded-For': `9.9.9.${i}, 1.1.1.1` }), 201); // muda só a parte forjada
      assert.equal(await register(s.baseUrl, { 'X-Forwarded-For': '8.8.8.8, 1.1.1.1' }), 429);
      assert.equal(await register(s.baseUrl, { 'X-Forwarded-For': '2.2.2.2' }), 201, 'outra pessoa não é afetada');
    } finally { await s.close(); }
  });
  it('sem configurar, o cabeçalho é ignorado (não dá para fugir do limite inventando IP)', async () => {
    const s = await startServer();
    try {
      for (let i = 0; i < 20; i++) assert.equal(await register(s.baseUrl, { 'X-Forwarded-For': `3.3.3.${i}` }), 201);
      assert.equal(await register(s.baseUrl, { 'X-Forwarded-For': '4.4.4.4' }), 429);
    } finally { await s.close(); }
  });
  it('HSTS só quando há HTTPS', async () => {
    for (const secureCookies of [true, false]) { const s = await startServer({ secureCookies }); try { assert.equal((await fetch(`${s.baseUrl}/api/health`)).headers.has('strict-transport-security'), secureCookies); } finally { await s.close(); } }
  });
});
