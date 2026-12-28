import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { FakeProvider } from '../src/server/modules/billing/fake-provider';
import { sign } from '../src/server/modules/billing/signing';
import { createBackup, restoreBackup } from '../src/server/modules/cms/backup';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const PASS = 'senha-forte-123'; const SECRET = 'segredo-de-teste-com-mais-de-16';
let now: Date; let s: TestServer; let dir: string; let pay: FakeProvider;
const one = (sql: string, ...a: any[]) => s.db.prepare(sql).get(...a) as any;
const all = (sql: string, ...a: any[]) => s.db.prepare(sql).all(...a) as any[];

/** Tabela → chave da exportação. Uma tabela nova ligada à pessoa PRECISA entrar aqui (o teste abaixo cobra). */
const EXPORTED: Record<string, string> = {
  sessions: 'sessoes', user_goals: 'objetivos', study_days: 'diasDeEstudo', user_lesson_progress: 'progressoNasLicoes', attempts: 'tentativas', answers: 'respostas',
  review_items: 'filaDeRevisao', srs_observations: 'observacoesDeMemoria',
  xp_events: 'xp', quota_usage: 'usoDeRecursos', teacher_subjects: 'disciplinasAtribuidas', subscriptions: 'assinaturas', question_reports: 'avisosSobreQuestoes',
};
/** Cópias congeladas das tabelas de antes da 0023: o mesmo dado já sai em `tentativas` e `respostas`. A EXCLUSÃO da conta as limpa (testado abaixo e na migração). */
const FROZEN = /^legacy_/;
const userColumns = () => (all("SELECT name FROM sqlite_master WHERE type = 'table'") as { name: string }[])
  .flatMap(({ name }) => (all(`PRAGMA foreign_key_list(${name})`) as any[]).filter((f) => f.table === 'users').map((f) => ({ table: name, col: f.from as string })));

async function hook(ev: object) {
  const raw = JSON.stringify(ev);
  const r = await new Client(s.baseUrl).raw('POST', '/api/billing/webhook/fake', { body: new TextEncoder().encode(raw), headers: { 'Content-Type': 'application/json', 'Studium-Signature': sign(SECRET, raw, Math.floor(now.getTime() / 1000)) } });
  assert.equal(r.status, 200); return r.json.outcome as string;
}
async function person(email: string, name = 'Zuleica Rastreável') {
  const c = new Client(s.baseUrl);
  assert.equal((await c.post('/api/auth/register', { name, email, password: PASS, timezone: 'America/Manaus' })).status, 201);
  assert.equal((await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 })).status, 200);
  return { c, id: one('SELECT id FROM users WHERE email = ?', email).id as number };
}
/** Pessoa com dados em TODAS as tabelas ligadas a ela, pelos caminhos reais da API sempre que existem. */
async function fullPerson(email: string) {
  const u = await person(email); const { c, id } = u; now = new Date('2026-12-20T15:00:00Z');
  const lesson = (await c.get('/api/trail')).body.next.lessonId; const att = (await c.post(`/api/lessons/${lesson}/attempts`)).body;
  for (const [i, q] of att.questions.entries()) {
    const o = all('SELECT position p, is_correct c FROM question_options WHERE question_id = ? ORDER BY position', q.id);
    assert.equal((await c.post(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, position: o.find((x) => (i === 0 ? x.c === 0 : x.c === 1)).p, elapsedMs: 4000 })).status, 200);
  }
  assert.equal((await c.post(`/api/attempts/${att.attemptId}/finish`)).status, 200);
  now = new Date('2026-12-21T15:00:00Z'); const due = (await c.get('/api/review')).body.items[0].question.id;
  assert.equal((await c.post('/api/review/answers', { questionId: due, position: 0 })).status, 200);
  assert.equal((await c.post(`/api/questions/${due}/reports`, { reason: 'typo', note: `aviso de ${email}` })).status, 204);
  s.db.prepare("INSERT INTO quota_usage (user_id, feature, period, used) VALUES (?, 'ai_requests', '2026-12-21', 1)").run(id);
  s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) SELECT ?, id FROM subjects LIMIT 1').run(id);
  await subscribe(c, id);
  s.db.prepare("INSERT OR IGNORE INTO exams (id, title, description, duration_minutes) VALUES (1, 'S', 'd', 30)").run(); s.db.prepare('INSERT OR IGNORE INTO exam_questions (exam_id, position, question_id) VALUES (1, 0, ?)').run(due);
  assert.equal((await c.post('/api/exams/1/attempts')).status, 200);
  return u;
}
async function subscribe(c: Client, id: number, activate = true) {
  s.db.prepare("INSERT OR IGNORE INTO prices (plan_slug, interval, amount_cents, currency, valid_from) VALUES ('plus', 'month', 1990, 'BRL', '2026-12-01T00:00:00.000Z')").run();
  assert.equal((await c.post('/api/billing/checkout', { planSlug: 'plus', interval: 'month' })).status, 200);
  const ref = one('SELECT checkout_ref r FROM subscriptions WHERE user_id = ? ORDER BY id DESC', id).r as string;
  if (activate) assert.equal(await hook({ id: `evt_${ref}`, type: 'checkout.completed', checkoutRef: ref, providerSubRef: `sub_${id}`, periodEnd: '2027-01-21T00:00:00.000Z' }), 'activated');
  return ref;
}
const del = (c: Client, password = PASS) => c.post('/api/me/delete-account', { password });

beforeEach(async () => { now = new Date('2026-12-20T15:00:00Z'); dir = tempDir(); pay = new FakeProvider(SECRET); s = await startServer({ dbPath: path.join(dir, 'app.db') }, () => now, { payments: pay }); });
afterEach(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('exportar meus dados', () => {
  it('cobre toda tabela ligada à pessoa, sem segredos e sem dados de outra pessoa', async () => {
    const linked = [...new Set(userColumns().filter((x) => x.col === 'user_id' && x.table !== 'import_batches' && !FROZEN.test(x.table)).map((x) => x.table))].sort();
    assert.deepEqual(linked, Object.keys(EXPORTED).sort(), 'tabela nova com dados da pessoa: inclua na exportação');
    const { c, id } = await fullPerson('zu@t.com'); await fullPerson('outra@t.com'); s.db.prepare("UPDATE users SET name = 'Beltrana Alheia' WHERE email = 'outra@t.com'").run();
    const r = await c.get('/api/me/export'); assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition') ?? '', /^attachment; filename="studium-meus-dados-2026-12-21\.json"$/); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.body.conta.email, 'zu@t.com'); assert.equal(r.body.conta.nome, 'Zuleica Rastreável');
    for (const [table, key] of Object.entries(EXPORTED)) {
      const n = one(`SELECT COUNT(*) n FROM ${table} WHERE user_id = ?`, id).n; assert.ok(n > 0, `o cenário precisa ter dados em ${table}`); assert.equal(r.body[key].length, n, key);
    }
    const by = (k: string) => r.body.respostas.filter((x: any) => x.atividade === k); assert.deepEqual([by('lição').length, by('revisão').length, by('simulado').length], [4, 1, 1]); assert.ok([...by('lição'), ...by('revisão')].every((x: any) => x.alternativaEscolhida && x.questao && x.versaoDaQuestao === 1 && Number.isInteger(x.resposta.position)));
    assert.deepEqual([by('simulado')[0].resposta, by('simulado')[0].correta], [null, null], 'prova aberta: nada corrigido'); assert.ok(by('revisão')[0].proximaRevisao);
    const raw = JSON.stringify(r.body);
    for (const secret of [one('SELECT password_hash h FROM users WHERE id = ?', id).h, ...all('SELECT token_hash h FROM sessions').map((x) => x.h)]) assert.ok(!raw.includes(String(secret)));
    assert.doesNotMatch(raw, /Beltrana|outra@t\.com/);
  });
  it('exige login e tem limite de pedidos', async () => {
    assert.equal((await new Client(s.baseUrl).get('/api/me/export')).status, 401);
    const { c } = await person('a@t.com'); for (let i = 0; i < 10; i++) assert.equal((await c.get('/api/me/export')).status, 200);
    assert.equal((await c.get('/api/me/export')).status, 429);
  });
});

describe('excluir conta', () => {
  it('apaga a pessoa de todas as tabelas e do ARQUIVO do banco; outra pessoa fica intacta; pagamento fica sem vínculo', async () => {
    const { c, id } = await fullPerson('zu@t.com'); const other = await fullPerson('outra@t.com'); const second = new Client(s.baseUrl); await second.post('/api/auth/login', { email: 'zu@t.com', password: PASS });
    const count = (uid: number) => Object.fromEntries(userColumns().map((x) => [`${x.table}.${x.col}`, one(`SELECT COUNT(*) n FROM ${x.table} WHERE ${x.col} = ?`, uid).n]));
    const before = count(other.id); const answersOther = one('SELECT COUNT(*) n FROM answers WHERE user_id = ?', other.id).n;
    const r = await del(c); assert.equal(r.status, 204); assert.match(r.headers.get('set-cookie') ?? '', /Max-Age=0/);

    for (const [k, n] of Object.entries(count(id))) assert.equal(n, 0, k); assert.equal(one('SELECT COUNT(*) n FROM users WHERE id = ?', id).n, 0);
    assert.deepEqual(count(other.id), before); assert.equal(one('SELECT COUNT(*) n FROM answers').n, answersOther, 'nenhuma resposta órfã');
    assert.equal((await second.get('/api/auth/me')).status, 401, 'as outras sessões também caem'); assert.equal((await new Client(s.baseUrl).post('/api/auth/login', { email: 'zu@t.com', password: PASS })).status, 401);
    assert.deepEqual(pay.canceled, [`sub_${id}`], 'cobrança cancelada no provedor');
    assert.deepEqual({ ...one('SELECT user_id u, status st, cancel_at_period_end c FROM subscriptions WHERE provider_sub_ref = ?', `sub_${id}`) }, { u: null, st: 'active', c: 1 });
    s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); const bytes = fs.readFileSync(path.join(dir, 'app.db'));
    assert.ok(!bytes.includes('zu@t.com') && bytes.includes('outra@t.com'), 'o e-mail não sobra em páginas livres do arquivo');
    assert.equal((await new Client(s.baseUrl).post('/api/auth/register', { name: 'De Volta', email: 'zu@t.com', password: PASS })).status, 201, 'o e-mail fica livre');
  });
  it('senha errada não apaga; tentativas limitadas; sem login 401; corpo estrito', async () => {
    const { c, id } = await person('a@t.com'); assert.equal((await del(new Client(s.baseUrl))).status, 401);
    assert.equal((await c.post('/api/me/delete-account', {})).status, 400); assert.equal((await c.post('/api/me/delete-account', { password: PASS, userId: 1 })).status, 400);
    for (let i = 0; i < 3; i++) { const r = await del(c, 'errada-errada'); assert.equal(r.status, 400); assert.equal(r.body.error.code, 'wrong_password'); }
    assert.equal((await del(c)).status, 429, 'nem a certa passa depois do limite'); assert.equal(one('SELECT COUNT(*) n FROM users WHERE id = ?', id).n, 1);
  });
  it('conta da equipe não se autoexclui', async () => {
    const { c, id } = await person('ed@t.com');
    for (const role of ['teacher', 'reviewer', 'editor', 'admin', 'superadmin']) { s.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id); assert.equal((await del(c)).body.error.code, 'staff_account', role); }
    assert.equal(one('SELECT COUNT(*) n FROM users WHERE id = ?', id).n, 1);
  });
  it('se o provedor falhar ao cancelar, a conta NÃO é excluída; depois dá para tentar de novo', async () => {
    const { c, id } = await person('a@t.com'); await subscribe(c, id); const real = pay.cancelSubscription.bind(pay);
    pay.cancelSubscription = async () => { throw new Error('fora do ar'); }; assert.equal((await del(c)).status, 502);
    assert.equal(one('SELECT COUNT(*) n FROM users WHERE id = ?', id).n, 1); assert.equal(one('SELECT cancel_at_period_end c FROM subscriptions').c, 0);
    s.db.prepare("UPDATE subscriptions SET provider = 'outro'").run(); assert.equal((await del(c)).body.error.code, 'subscription_not_cancelable'); s.db.prepare("UPDATE subscriptions SET provider = 'fake'").run();
    pay.cancelSubscription = real; assert.equal((await del(c)).status, 204);
  });
  it('pagamento que chega DEPOIS da exclusão vira caso para um humano, nunca some nem ativa nada', async () => {
    const a = await person('a@t.com'); const ref = await subscribe(a.c, a.id, false); assert.equal((await del(a.c)).status, 204);
    assert.equal(await hook({ id: 'late1', type: 'checkout.completed', checkoutRef: ref, providerSubRef: 'sub_late', periodEnd: '2027-01-21T00:00:00.000Z' }), 'needs_manual_review'); assert.equal(one('SELECT status st FROM subscriptions WHERE checkout_ref = ?', ref).st, 'expired');
    const b = await person('b@t.com'); await subscribe(b.c, b.id); assert.equal((await del(b.c)).status, 204);
    assert.equal(await hook({ id: 'late2', type: 'invoice.paid', providerSubRef: `sub_${b.id}`, periodEnd: '2027-02-21T00:00:00.000Z' }), 'needs_manual_review');
    assert.equal(await hook({ id: 'late3', type: 'subscription.canceled', providerSubRef: `sub_${b.id}` }), 'canceled');
  });
});

describe('restaurar backup não ressuscita conta excluída', () => {
  const file = () => path.join(dir, 'app.db');
  it('reaplica a exclusão, inclusive em backup de versão anterior, e não atinge id reaproveitado', async () => {
    const { c, id } = await person('zu@t.com'); await person('fica@t.com');
    const info = createBackup(s.db, path.join(dir, 'b'), null); const bk = path.join(dir, 'b', info.name);
    // simula backup feito ANTES da migração 0016
    const oldDb = openDb(bk); oldDb.exec('DROP TABLE account_deletions'); oldDb.prepare("DELETE FROM schema_migrations WHERE id = '0016_account_deletion'").run(); oldDb.exec('PRAGMA journal_mode = DELETE'); oldDb.close();
    const late = await person('depois@t.com'); assert.equal((await del(c)).status, 204); assert.equal((await del(late.c)).status, 204);
    const r = restoreBackup(bk, file()); assert.equal(r.deletions, 1); assert.equal(fs.existsSync(`${file()}-wal`), false);
    const db = openDb(file()); assert.deepEqual((db.prepare('SELECT email FROM users').all() as any[]).map((x) => x.email), ['fica@t.com']);
    assert.equal((db.prepare('SELECT COUNT(*) n FROM account_deletions').get() as any).n, 2, 'a lista segue adiante para uma próxima restauração');
    assert.ok(!fs.readFileSync(file()).includes('zu@t.com'));
    // id de quem se cadastrou depois do backup é reaproveitado por gente nova: não pode ser apagado na próxima restauração
    db.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, 'nova@t.com', 'N', 'h', '2026-12-25T00:00:00.000Z')").run(late.id);
    const again = createBackup(db, path.join(dir, 'b'), null); db.close(); assert.notEqual(id, late.id);
    assert.equal(restoreBackup(path.join(dir, 'b', again.name), file()).deletions, 0);
    const d2 = openDb(file()); assert.deepEqual((d2.prepare('SELECT email FROM users ORDER BY id').all() as any[]).map((x) => x.email), ['fica@t.com', 'nova@t.com']); d2.close();
  });
  it('banco atual ilegível: restaura mesmo assim e avisa que não sabe das exclusões (null)', async () => {
    await person('zu@t.com'); const info = createBackup(s.db, path.join(dir, 'b'), null); const other = path.join(dir, 'quebrado.db'); fs.writeFileSync(other, 'isto não é um banco '.repeat(500));
    assert.equal(restoreBackup(path.join(dir, 'b', info.name), other).deletions, null); const db = openDb(other); assert.equal((db.prepare('SELECT COUNT(*) n FROM users').get() as any).n, 1); db.close();
  });
});

it('migração 0016 preserva as assinaturas existentes e as regras da tabela', () => {
  const db = openDb(':memory:'); migrate(db, migrations.filter((m) => m.id < '0016'));
  db.exec("INSERT INTO users (id, email, name, password_hash) VALUES (7, 'a@t.com', 'A', 'h'); INSERT INTO prices (id, plan_slug, interval, amount_cents, currency, valid_from) VALUES (3, 'plus', 'year', 100, 'BRL', 'x'); INSERT INTO subscriptions (id, user_id, plan_slug, price_id, status, provider, checkout_ref, provider_sub_ref, current_period_end, cancel_at_period_end, created_at, updated_at) VALUES (9, 7, 'plus', 3, 'active', 'p', 'cs', 'sub', '2027', 1, 'c', 'u')");
  const before = { ...(db.prepare('SELECT * FROM subscriptions').get() as any) }; migrate(db); assert.deepEqual({ ...(db.prepare('SELECT * FROM subscriptions').get() as any) }, before);
  const ins = (u: number | null, cs: string, sub: string | null) => db.prepare("INSERT INTO subscriptions (user_id, plan_slug, price_id, status, provider, checkout_ref, provider_sub_ref, created_at, updated_at) VALUES (?, 'plus', 3, 'pending', 'p', ?, ?, 'c', 'u')").run(u, cs, sub);
  assert.throws(() => ins(7, 'cs2', null), /UNIQUE/, 'uma aberta por pessoa'); assert.throws(() => ins(null, 'cs3', 'sub'), /UNIQUE/); assert.throws(() => ins(null, 'cs', null), /UNIQUE/); assert.throws(() => ins(999, 'cs4', null), /FOREIGN KEY/);
  assert.equal(Number(ins(null, 'cs5', null).lastInsertRowid), 10, 'a numeração continua'); db.close();
});
