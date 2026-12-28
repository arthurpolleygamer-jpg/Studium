/**
 * Cenário usado para provar que a migração 0022/0023 não muda nada para o aluno.
 * Usa SÓ a API (e `question_options`, que não mudou): roda igual no código de antes e no de depois.
 * A parte 1 rodou no código anterior (fase 9.3) e gerou `db-0021.sqlite.gz` + `expected-0021.json`.
 */
import type { DatabaseSync } from 'node:sqlite';

export interface Http { get(u: string): Promise<{ status: number; body: any }>; post(u: string, b?: unknown): Promise<{ status: number; body: any }>; put(u: string, b?: unknown): Promise<{ status: number; body: any }> }
export interface World { db: DatabaseSync; client(): Http; setNow(d: Date): void }
export const PASS = 'senha-forte-123';
export const STUDENTS = [['ana@t.com', 'America/Manaus'], ['bia@t.com', 'Asia/Tokyo'], ['caio@t.com', 'America/Sao_Paulo'], ['duda@t.com', 'America/Manaus'], ['eva@t.com', 'America/Noronha']] as const;

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const ok = (r: { status: number; body: any }, what: string) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const options = (w: World, q: number) => w.db.prepare('SELECT position p, is_correct c FROM question_options WHERE question_id = ? ORDER BY position').all(q) as { p: number; c: number }[];
const pick = (w: World, q: number, right: boolean) => options(w, q).find((o) => (o.c === 1) === right)!.p;
const CONF = ['chute', 'duvida', 'certeza', undefined] as const;

export async function lesson(w: World, c: Http, r: () => number, skill: number, upTo = Infinity): Promise<void> {
  const next = (ok(await c.get('/api/trail'), 'trilha')).next; if (!next) return;
  const a = ok(await c.post(`/api/lessons/${next.lessonId}/attempts`), 'abrir'); const done = new Set(a.answered.map((x: any) => x.questionId)); let n = 0;
  for (const q of a.questions) { if (done.has(q.id)) continue; if (n++ >= upTo) return; const confidence = CONF[Math.floor(r() * 4)]; const elapsedMs = 1000 + Math.floor(r() * 60000);
    ok(await c.post(`/api/attempts/${a.attemptId}/answers`, { questionId: q.id, position: pick(w, q.id, r() < skill), elapsedMs, ...(confidence ? { confidence } : {}) }), 'responder'); }
  ok(await c.post(`/api/attempts/${a.attemptId}/finish`), 'concluir');
}
export async function review(w: World, c: Http, r: () => number, skill: number, max = 20): Promise<void> {
  const items = ok(await c.get('/api/review'), 'fila').items.slice(0, max);
  for (const it of items) { const confidence = CONF[Math.floor(r() * 4)]; ok(await c.post('/api/review/answers', { questionId: it.question.id, position: pick(w, it.question.id, r() < skill), ...(confidence ? { confidence } : {}) }), 'revisar'); }
}
export async function exam(w: World, c: Http, r: () => number, skill: number, finish: boolean): Promise<void> {
  const e = ok(await c.get('/api/exams'), 'simulados').items[0]; const a = ok(await c.post(`/api/exams/${e.id}/attempts`), 'começar').attemptId; const s = ok(await c.get(`/api/exam-attempts/${a}`), 'prova').session;
  for (const q of s.questions) { const x = r(); if (x < 0.2) continue; ok(await c.put(`/api/exam-attempts/${a}/answers`, { questionId: q.id, position: pick(w, q.id, r() < skill), flagged: x > 0.8 }), 'marcar'); }
  if (finish) ok(await c.post(`/api/exam-attempts/${a}/finish`), 'entregar');
}
const sessions = new WeakMap<World, Map<string, Http>>();
export async function login(w: World, email: string, password = PASS): Promise<Http> { const m = sessions.get(w) ?? new Map<string, Http>(); sessions.set(w, m); const old = m.get(email); if (old) return old; const c = w.client(); m.set(email, c); ok(await c.post('/api/auth/login', { email, password }), `entrar ${email}`); return c; }

/** O que cada aluno vê. Números internos que não aparecem para ninguém (ids de tentativa e de matéria) ficam de fora. */
export async function snapshot(w: World): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [email] of STUDENTS) {
    const c = await login(w, email); const see: Record<string, unknown> = {};
    for (const u of ['/api/today', '/api/trail', '/api/mastery', '/api/review', '/api/me/xp', '/api/me/activity', '/api/exams', '/api/me/goal']) see[u] = (await c.get(u)).body;
    const exams = see['/api/exams'] as any; if (exams.items) see.results = await Promise.all(exams.items.flatMap((e: any) => e.history.map(async (h: any) => (await c.get(`/api/exam-attempts/${h.attemptId}`)).body)));
    const x = (await c.get('/api/me/export')).body; see.export = { dias: x.diasDeEstudo, progresso: x.progressoNasLicoes, fila: x.filaDeRevisao, memoria: x.observacoesDeMemoria, xp: x.xp };
    out[email] = clean(see);
  }
  return out;
}
const HIDE = new Set(['attemptId', 'geradoEm', 'openAttemptId']);
function clean(v: any, key = ''): any {
  if (Array.isArray(v)) return v.map((x) => clean(x, key));
  if (v && typeof v === 'object') { const o: any = {}; for (const k of Object.keys(v).sort()) { if (HIDE.has(k) || (k === 'id' && 'topics' in v)) continue; o[k] = clean(v[k], k); } return o; }
  return v;
}

/** Continuação: mais 4 dias de estudo depois da migração. */
export async function part2(w: World): Promise<void> {
  const r = rng(77);
  for (let d = 0; d < 4; d++) {
    w.setNow(new Date(Date.UTC(2026, 11, 20 + d, 14, 0)));
    for (const [email, skill] of [['ana@t.com', 0.9], ['bia@t.com', 0.5], ['caio@t.com', 0.7], ['eva@t.com', 0.95]] as const) { const c = await login(w, email); await review(w, c, r, skill); await lesson(w, c, r, skill); if (d === 2 && email !== 'caio@t.com') await exam(w, c, r, skill, true); }
  }
}
export async function part1(w: World, staff: { admin: Http; editor: Http; reviewer: Http }): Promise<void> {
  const r = rng(42); const cs = new Map<string, Http>(); const day = (d: number, h = 14) => w.setNow(new Date(Date.UTC(2026, 11, d, h, 0))); day(1);
  for (const [email, timezone] of STUDENTS) { const c = w.client(); ok(await c.post('/api/auth/register', { name: email.split('@')[0], email, password: PASS, timezone }), 'cadastro'); if (email !== 'duda@t.com') ok(await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10, examDate: '2027-11-07' }), 'objetivo'); cs.set(email, c); }
  const publish = async (body: any, change?: (d: any) => any) => { let rev = ok(await staff.editor.post('/api/admin/revisions', body), 'rascunho').revision; if (change) rev = ok(await staff.editor.put(`/api/admin/revisions/${rev.id}`, { data: change(rev.data) }), 'editar').revision; ok(await staff.editor.post(`/api/admin/revisions/${rev.id}/submit`), 'enviar'); ok(await staff.reviewer.post(`/api/admin/revisions/${rev.id}/approve`), 'aprovar'); return ok(await staff.admin.post(`/api/admin/revisions/${rev.id}/publish`), 'publicar').revision; };
  for (let d = 1; d <= 18; d++) {
    day(d, d % 3 === 0 ? 2 : 14); // às 02h UTC o dia local é outro em Manaus e em Tóquio
    for (const [email, skill, freq] of [['ana@t.com', 0.85, 1], ['bia@t.com', 0.45, 0.6], ['caio@t.com', 0.7, 0.8], ['eva@t.com', 1, 1]] as const) {
      if (r() > freq) continue; const c = await login(w, email); await review(w, c, r, skill); if (r() < 0.6) await lesson(w, c, r, skill);
    }
    if (d === 6) { const q = (w.db.prepare('SELECT question_id q FROM review_items GROUP BY question_id ORDER BY COUNT(*) DESC, question_id LIMIT 2').all() as { q: number }[]).map((x) => x.q);
      await publish({ entityType: 'question', entityId: q[0] }, (x) => ({ ...x, prompt: `${x.prompt} (editada)`, options: [...x.options, 'Nenhuma das respostas anteriores'] })); ok(await staff.admin.post(`/api/admin/questions/${q[1]}/archive`), 'arquivar'); }
    if (d === 10 || d === 15) for (const email of ['ana@t.com', 'bia@t.com']) await exam(w, await login(w, email), r, 0.6, email === 'ana@t.com');
  }
  await lesson(w, await login(w, 'ana@t.com'), r, 0.8, 2); // lição pela metade
  day(19); await exam(w, await login(w, 'caio@t.com'), r, 0.8, false); // prova em andamento
  await staff.editor.post('/api/admin/revisions', { entityType: 'lesson', entityId: (w.db.prepare('SELECT id FROM lessons ORDER BY id DESC LIMIT 1').get() as { id: number }).id });
}
