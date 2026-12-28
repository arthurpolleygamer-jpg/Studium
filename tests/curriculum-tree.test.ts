/** Árvore curricular flexível, relações e trilhas (fase B): pela API, como a equipe usa. */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Role } from '../src/shared/api';
import { checkTree, createNodeIn, findNode, getTree, moveNodeIn } from '../src/server/modules/curriculum/nodes';
import { organizeContent } from '../src/server/modules/content/organize';
import { enemCurriculum } from '../src/server/modules/content/curriculum';
import { Client, startServer, type TestServer } from './helpers';

let s: TestServer; let C: Record<string, Client>; const PASS = 'senha-forte-123';
const one = (sql: string, ...a: any[]) => ({ ...(s.db.prepare(sql).get(...a) as any) });
const node = (slug: string) => one('SELECT * FROM curriculum_nodes WHERE slug = ? ORDER BY id LIMIT 1', slug);
async function join(role: Role, email = `${role}@t.com`) { const c = new Client(s.baseUrl); assert.equal((await c.post('/api/auth/register', { name: role, email, password: PASS })).status, 201); s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email); return c; }
async function student(goalSlug = 'enem', email = 'aluno@t.com') { const c = await join('student', email); assert.equal((await c.put('/api/me/goal', { goalSlug, dailyMinutes: 10 })).status, 200); return c; }
const add = async (parentId: number | null, nodeType: string, slug: string, name = slug, extra = {}) => { const r = await C.admin!.post('/api/admin/curriculum/nodes', { parentId, nodeType, slug, name, ...extra }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.node; };
const code = (r: any) => r.body?.error?.code;
function lesson(topicId: number, slug: string, title = slug) {
  const src = one("SELECT id FROM lessons WHERE slug = 'razao-escala'").id; const l = Number(s.db.prepare("INSERT INTO lessons (topic_id, slug, title, summary, position) VALUES (?, ?, ?, 'r', 1)").run(topicId, slug, title).lastInsertRowid);
  for (const q of s.db.prepare('SELECT id FROM questions WHERE lesson_id = ?').all(src) as { id: number }[]) { const n = Number(s.db.prepare("INSERT INTO questions (key, lesson_id, position, prompt, explanation, difficulty, source) SELECT ?, ?, position, prompt, explanation, difficulty, source FROM questions WHERE id = ?").run(`t.${slug}.${q.id}`, l, q.id).lastInsertRowid); s.db.prepare('INSERT INTO question_options (question_id, position, label, is_correct) SELECT ?, position, label, is_correct FROM question_options WHERE question_id = ?').run(n, q.id); }
  return l;
}
async function play(c: Client, lessonId: number) { const a = (await c.post(`/api/lessons/${lessonId}/attempts`)).body; assert.ok(a.attemptId, JSON.stringify(a)); for (const q of a.questions) await c.post(`/api/attempts/${a.attemptId}/answers`, { questionId: q.id, position: one('SELECT position p FROM question_options WHERE question_id = ? AND is_correct = 1', q.id).p }); return (await c.post(`/api/attempts/${a.attemptId}/finish`)).body; }
beforeEach(async () => { s = await startServer(); C = {}; for (const r of ['admin', 'editor', 'reviewer', 'teacher'] as Role[]) C[r] = await join(r); }); afterEach(() => s.close());

describe('árvore de profundidade livre', () => {
  it('aceita os dois exemplos da especificação, rasos e fundos, e o aluno estuda em qualquer profundidade', async () => {
    const area = one("SELECT id FROM curriculum_nodes WHERE node_type = 'area' AND slug = 'matematica'").id;
    const basica = await add(area, 'disciplina', 'matematica-basica'); const alg = await add(basica.id, 'eixo', 'algebra'); const eq = await add(alg.id, 'unidade', 'equacoes'); const g1 = await add(eq.id, 'assunto', 'equacao-1-grau'); const res = await add(g1.id, 'subassunto', 'resolucao-de-equacoes', 'Resolução de equações', { code: 'MAT.ALG.1', description: 'Isolar a incógnita.' });
    const rasa = await add(null, 'disciplina', 'direito-basico'); const direto = await add(rasa.id, 'assunto', 'constituicao'); assert.equal(res.subjectId, basica.id); assert.equal(direto.subjectId, rasa.id); assert.deepEqual(checkTree(s.db), []);
    const l1 = lesson(res.id, 'fundo'); const l2 = lesson(direto.id, 'raso'); const paths = (await C.admin!.get('/api/admin/paths')).body.paths; const p = (await C.admin!.get(`/api/admin/paths/${paths[0].id}`)).body.path;
    const r = await C.admin!.put(`/api/admin/paths/${p.id}`, { version: p.version, sections: [...p.sections, { nodeId: basica.id, stages: [{ nodeId: res.id, items: [{ lessonId: l1 }] }] }, { nodeId: rasa.id, stages: [{ nodeId: direto.id, items: [{ lessonId: l2 }] }] }] }); assert.equal(r.status, 200, JSON.stringify(r.body));
    const a = await student(); const t = (await a.get('/api/trail')).body.subjects; const by = (slug: string) => t.find((x: any) => x.slug === slug);
    assert.deepEqual([by('matematica-basica').area.slug, by('matematica-basica').topics[0].unit], ['matematica', { slug: 'algebra/equacoes/equacao-1-grau', name: 'equacao-1-grau' }]); assert.deepEqual([by('direito-basico').area, by('direito-basico').topics[0].unit], [null, null]);
    for (const l of [l1, l2]) assert.equal((await play(a, l)).passed, true); const m = (await a.get('/api/mastery')).body.topics.filter((x: any) => x.evidence.answers > 0); assert.deepEqual(m.map((x: any) => [x.slug, x.subjectSlug]), [['resolucao-de-equacoes', 'matematica-basica'], ['constituicao', 'direito-basico']]);
  });
  it('círculo é recusado pela API e pelo próprio banco', async () => {
    const sub = await add(null, 'disciplina', 'd'); const a = await add(sub.id, 'eixo', 'a'); const b = await add(a.id, 'unidade', 'b'); const c = await add(b.id, 'assunto', 'c');
    for (const [id, to] of [[a.id, c.id], [a.id, b.id], [a.id, a.id]]) assert.equal(code(await C.admin!.post(`/api/admin/curriculum/nodes/${id}/move`, { version: 1, parentId: to })), 'curriculum_cycle');
    assert.throws(() => s.db.prepare('UPDATE curriculum_nodes SET parent_id = ? WHERE id = ?').run(c.id, a.id), /curriculum_cycle/); assert.throws(() => s.db.prepare('UPDATE curriculum_nodes SET parent_id = id WHERE id = ?').run(a.id)); assert.equal(findNode(s.db, a.id)!.parentId, sub.id);
    assert.equal((await C.admin!.post(`/api/admin/curriculum/nodes/${c.id}/move`, { version: 1, parentId: a.id })).status, 200, 'mover para cima no mesmo ramo pode');
  });
  it('mover um ramo leva tudo junto, troca a disciplina de quem está dentro e não toca em lição nem progresso', async () => {
    const a = await student(); const before = (await a.get('/api/trail')).body; const razao = node('razao-proporcao'); const l = one('SELECT id FROM lessons WHERE topic_id = ? ORDER BY position LIMIT 1', razao.id).id; await play(a, l);
    const outra = await add(null, 'disciplina', 'raciocinio'); const unit = s.db.prepare('SELECT * FROM curriculum_nodes WHERE id = ?').get(razao.parent_id) as any; const r = await C.admin!.post(`/api/admin/curriculum/nodes/${unit.id}/move`, { version: unit.version, parentId: outra.id }); assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(findNode(s.db, razao.id)!.subjectId, outra.id); assert.deepEqual(checkTree(s.db), []); const t = (await a.get('/api/trail')).body; const find = (x: any) => x.subjects.flatMap((y: any) => y.topics).find((y: any) => y.id === razao.id); assert.equal(find(t).completedLessons, 1); assert.equal(find(before).lessons.length, find(t).lessons.length);
  });
  it('papéis valem em qualquer altura: disciplina dentro de disciplina não; agrupador novo no meio, sim; tipo inventado não', async () => {
    const d = await add(null, 'disciplina', 'd'); const e = await add(d.id, 'eixo', 'e'); assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: e.id, nodeType: 'disciplina', slug: 'x', name: 'x' })), 'nested_subject'); assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: e.id, nodeType: 'area', slug: 'x', name: 'x' })), 'area_in_subject');
    assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: d.id, nodeType: 'capitulo', slug: 'x', name: 'x' })), 'invalid_node_type'); s.db.exec("INSERT INTO node_types (slug, name, position) VALUES ('capitulo', 'Capítulo', 9)"); await add(d.id, 'capitulo', 'x');
    const g = createNodeIn(s.db, null, { parentId: null, nodeType: 'area', slug: 'g', name: 'g' }); const g2 = createNodeIn(s.db, null, { parentId: g, nodeType: 'area', slug: 'g2', name: 'g2' }); moveNodeIn(s.db, null, d.id, g2); assert.deepEqual(checkTree(s.db), [], 'área dentro de área também serve'); assert.throws(() => moveNodeIn(s.db, null, g2, e.id));
  });
  it('conteúdo só no último nível, também por SQL direto', async () => {
    const razao = node('razao-proporcao'); assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: razao.id, nodeType: 'subassunto', slug: 'x', name: 'x' })), 'parent_has_lessons');
    assert.throws(() => lesson(razao.parent_id, 'no-meio'), /node_has_children/); const d = await C.editor!.post('/api/admin/revisions', { entityType: 'lesson', entityId: null, data: { topicId: razao.parent_id, title: 'T', summary: 'S', xpReward: 20, blocks: [] } }); assert.equal((await C.editor!.post(`/api/admin/revisions/${d.body.revision.id}/submit`)).status, 422);
  });
  it('edição simultânea não sobrescreve; cada mudança fica no histórico; mudar para o mesmo valor não gera versão', async () => {
    const d = await add(null, 'disciplina', 'd', 'Nome 1'); const put = (version: number, b: object) => C.admin!.put(`/api/admin/curriculum/nodes/${d.id}`, { version, ...b }); assert.equal((await put(1, { name: 'Nome 2' })).body.node.version, 2); assert.equal(code(await put(1, { name: 'Outro' })), 'stale_version'); assert.equal((await put(2, { name: 'Nome 2' })).body.node.version, 2);
    const g = (await C.admin!.get(`/api/admin/curriculum/nodes/${d.id}`)).body; assert.deepEqual(g.history.map((h: any) => [h.version, h.data.name, h.byStaff]), [[2, 'Nome 2', true], [1, 'Nome 1', true]]); assert.equal(one("SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'curriculum.%' AND target_id = ?", d.id).n, 2);
  });
  it('arquivar: de dentro para fora; some da trilha e da revisão, volta igual; código e identificador repetidos são recusados', async () => {
    const a = await student(); const l = (await a.get('/api/trail')).body.next.lessonId; await play(a, l); const razao = node('razao-proporcao'); const st = (id: number, version: number, status: string) => C.admin!.post(`/api/admin/curriculum/nodes/${id}/status`, { version, status }); s.db.exec("UPDATE review_items SET due_date = '2020-01-01'");
    const parent = s.db.prepare('SELECT * FROM curriculum_nodes WHERE id = ?').get(razao.parent_id) as any; assert.equal(code(await st(parent.id, parent.version, 'archived')), 'has_published_children'); assert.equal((await a.get('/api/today')).body.reviewsDue, 4); const r = await st(razao.id, razao.version, 'archived'); assert.equal(r.status, 200);
    const slugs = async () => (await a.get('/api/trail')).body.subjects.flatMap((x: any) => x.topics.map((t: any) => t.slug)); assert.ok(!(await slugs()).includes('razao-proporcao')); assert.equal((await a.get('/api/today')).body.reviewsDue, 0); await st(razao.id, r.body.node.version, 'published'); assert.ok((await slugs()).includes('razao-proporcao')); assert.equal((await a.get('/api/today')).body.reviewsDue, 4);
    const d = await add(null, 'disciplina', 'd', 'd', { code: 'X1' }); assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: d.id, nodeType: 'assunto', slug: 'z', name: 'z', code: 'X1' })), 'code_taken'); assert.equal(code(await C.admin!.post('/api/admin/curriculum/nodes', { parentId: null, nodeType: 'disciplina', slug: 'd', name: 'z' })), 'slug_taken');
  });
  it('acesso: estudante fora; editor lê e não muda; professor só vê os ramos dele', async () => {
    const a = await student(); for (const u of ['/api/admin/curriculum', '/api/admin/paths']) { assert.equal((await a.get(u)).status, 403); assert.equal((await new Client(s.baseUrl).get(u)).status, 401); }
    assert.equal((await C.editor!.get('/api/admin/curriculum')).status, 200); for (const who of ['editor', 'reviewer', 'teacher']) assert.equal((await C[who]!.post('/api/admin/curriculum/nodes', { parentId: null, nodeType: 'disciplina', slug: 'q', name: 'q' })).status, 403, who);
    const tid = one("SELECT id FROM users WHERE email = 'teacher@t.com'").id; const mat = one("SELECT id FROM subjects WHERE slug = 'matematica'").id; await C.admin!.put(`/api/admin/users/${tid}/subjects`, { subjectIds: [mat] }); const seen: string[] = []; const walk = (l: any[]) => l.forEach((n) => { if (n.nodeType === 'disciplina') seen.push(n.slug); walk(n.children); }); walk((await C.teacher!.get('/api/admin/curriculum')).body.tree); assert.deepEqual(seen, ['matematica']);
    assert.equal((await C.teacher!.get(`/api/admin/curriculum/nodes/${node('biomas').id}`)).status, 404); assert.equal((await C.teacher!.get(`/api/admin/curriculum/nodes/${node('porcentagem').id}`)).status, 200);
  });
  it('o plano de conteúdos do código não desfaz o que a equipe editou, e rodar de novo não cria versões', async () => {
    const p = node('porcentagem'); await C.admin!.put(`/api/admin/curriculum/nodes/${p.id}`, { version: p.version, name: 'Porcentagem na prática' }); const v = one('SELECT COUNT(*) n FROM curriculum_node_versions').n; organizeContent(s.db, enemCurriculum); assert.equal(findNode(s.db, p.id)!.name, 'Porcentagem na prática'); assert.equal(one('SELECT COUNT(*) n FROM curriculum_node_versions').n, v);
  });
});

describe('consultas, metadados e vários assuntos por conteúdo', () => {
  it('ancestrais e descendentes em qualquer profundidade; metadados simples, com histórico', async () => {
    const d = await add(null, 'disciplina', 'd'); const a = await add(d.id, 'eixo', 'a', 'a', { metadata: { bncc: 'EM13MAT101', anos: 3, optativo: false } }); const b = await add(a.id, 'unidade', 'b'); const c = await add(b.id, 'assunto', 'c'); const z = await add(d.id, 'assunto', 'z');
    const g = async (id: number) => (await C.editor!.get(`/api/admin/curriculum/nodes/${id}`)).body; assert.deepEqual((await g(c.id)).ancestors.map((x: any) => x.slug), ['b', 'a', 'd']); assert.deepEqual((await g(d.id)).descendants.map((x: any) => [x.slug, x.depth]), [['a', 1], ['z', 1], ['b', 2], ['c', 3]]); assert.deepEqual((await g(z.id)).descendants, []);
    const put = (version: number, metadata: any) => C.admin!.put(`/api/admin/curriculum/nodes/${a.id}`, { version, metadata }); assert.deepEqual((await put(1, { bncc: 'X' })).body.node.metadata, { bncc: 'X' }); assert.deepEqual((await g(a.id)).history.map((h: any) => h.data.metadata), [{ bncc: 'X' }, { bncc: 'EM13MAT101', anos: 3, optativo: false }]); assert.equal((await put(2, { bncc: 'X' })).body.node.version, 2, 'igual não gera versão');
    assert.equal((await put(2, { pai: { id: 1 } })).status, 400, 'relação não se esconde em metadado'); assert.equal((await put(2, { 'Chave Ruim': 1 })).status, 400);
  });
  it('lição e questão podem tratar de outros assuntos: consultável dos dois lados, sem duplicar, e o domínio conta só no principal', async () => {
    const l = one("SELECT id FROM lessons WHERE slug = 'razao-escala'").id; const q = one('SELECT id FROM questions WHERE lesson_id = ? LIMIT 1', l).id; const esc = node('escala-e-leitura-de-mapas').id; const link = (type: string, id: number, nodeId: number, u = '') => C.admin!.post(`/api/admin/curriculum/links${u}`, { type, id, nodeId });
    assert.equal((await link('lesson', l, esc)).status, 201); assert.deepEqual((await link('question', q, esc)).body.others.map((x: any) => x.slug), ['escala-e-leitura-de-mapas']); assert.equal(code(await link('lesson', l, esc)), 'link_exists'); assert.equal(code(await link('lesson', l, node('razao-proporcao').id)), 'already_main'); assert.equal((await link('lesson', 99999, esc)).status, 404); assert.equal((await C.editor!.post('/api/admin/curriculum/links', { type: 'lesson', id: l, nodeId: esc })).status, 403);
    const seen = (await C.editor!.get(`/api/admin/curriculum/nodes/${esc}`)).body.content; assert.deepEqual([seen.lessons, seen.questions.map((x: any) => [x.id, x.main])], [[{ id: l, title: seen.lessons[0].title, main: false }], [[q, false]]]); assert.equal((await C.editor!.get(`/api/admin/content/lesson/${l}/nodes`)).body.main.slug, 'razao-proporcao');
    const a = await student(); await play(a, l); assert.deepEqual((await a.get('/api/mastery')).body.topics.filter((t: any) => t.evidence.answers > 0).map((t: any) => t.slug), ['razao-proporcao']); assert.equal((await link('lesson', l, esc, '/remove')).body.others.length, 0); assert.equal((await link('lesson', l, esc, '/remove')).status, 404);
  });
});

describe('relações entre partes diferentes da árvore', () => {
  it('nasce pendente, outra pessoa confirma, não duplica, não fecha círculo e não altera a trilha', async () => {
    const [a, b, c] = ['porcentagem', 'biomas', 'probabilidade'].map((x) => node(x).id); const rel = (kind: string, fromId: number, toId: number) => C.admin!.post('/api/admin/curriculum/relations', { kind, fromId, toId }); const st = await student(); const before = (await st.get('/api/trail')).body;
    const r = await rel('requires', a, b); assert.deepEqual([r.status, r.body.relation.status], [201, 'pending']); assert.equal((await C.admin!.post(`/api/admin/curriculum/relations/${r.body.relation.id}/confirm`)).status, 403, 'quem criou não confirma'); assert.equal((await C.reviewer!.post(`/api/admin/curriculum/relations/${r.body.relation.id}/confirm`)).body.relation.status, 'confirmed');
    await rel('requires', b, c); assert.equal(code(await rel('requires', c, a)), 'relation_cycle'); assert.equal(code(await rel('requires', a, a)), 'same_node'); assert.equal((await rel('related', b, a)).status, 201); assert.equal(code(await rel('related', a, b)), 'relation_exists', 'relacionado vale nos dois sentidos');
    assert.deepEqual((await st.get('/api/trail')).body, before); assert.equal((await C.admin!.delete(`/api/admin/curriculum/relations/${r.body.relation.id}`)).status, 204);
  });
});

describe('trilhas só referenciam o conteúdo', () => {
  const plan = async (id: number) => (await C.admin!.get(`/api/admin/paths/${id}`)).body.path; const save = (p: any, sections: any[]) => C.admin!.put(`/api/admin/paths/${p.id}`, { version: p.version, sections });
  const lessonsOf = (slug: string) => (s.db.prepare('SELECT l.id FROM lessons l JOIN topics t ON t.id = l.topic_id WHERE t.slug = ? ORDER BY l.position').all(slug) as any[]).map((r) => r.id as number);
  it('a MESMA lição em dois objetivos: nada é copiado, cada trilha tem a própria ordem, e o progresso acompanha o aluno', async () => {
    const goal = one("SELECT id, slug FROM goals WHERE slug <> 'enem' LIMIT 1"); s.db.prepare('UPDATE goals SET available = 1 WHERE id = ?').run(goal.id); const before = [one('SELECT COUNT(*) n FROM lessons').n, one('SELECT COUNT(*) n FROM questions').n, one('SELECT COUNT(*) n FROM curriculum_nodes').n];
    const p = (await C.admin!.post('/api/admin/paths', { goalId: goal.id, slug: 'principal', name: 'Trilha do concurso' })).body.path; assert.equal(code(await C.admin!.post(`/api/admin/paths/${p.id}/status`, { version: 1, status: 'published' })), 'empty_path'); const mat = one("SELECT id FROM subjects WHERE slug = 'matematica'").id; const [pc, rz] = [node('porcentagem').id, node('razao-proporcao').id];
    const r = await save(p, [{ nodeId: mat, stages: [{ nodeId: pc, items: lessonsOf('porcentagem').map((lessonId) => ({ lessonId })) }, { nodeId: rz, requires: [pc], items: [{ lessonId: lessonsOf('razao-proporcao')[0] }] }] }]); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await C.admin!.post(`/api/admin/paths/${p.id}/status`, { version: r.body.path.version, status: 'published' })).status, 200);
    assert.deepEqual([one('SELECT COUNT(*) n FROM lessons').n, one('SELECT COUNT(*) n FROM questions').n, one('SELECT COUNT(*) n FROM curriculum_nodes').n], before);
    const a = await student(goal.slug); const t = (await a.get('/api/trail')).body; assert.deepEqual(t.subjects[0].topics.map((x: any) => [x.slug, x.status, x.prerequisites.map((y: any) => y.slug)]), [['porcentagem', 'available', []], ['razao-proporcao', 'locked', ['porcentagem']]]); for (const l of lessonsOf('porcentagem')) await play(a, l); assert.equal(one("SELECT path_id p FROM attempts WHERE kind = 'lesson' LIMIT 1").p, p.id);
    await a.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); const e = (await a.get('/api/trail')).body.subjects[0].topics; assert.deepEqual(e.slice(0, 2).map((x: any) => [x.slug, x.status]), [['razao-proporcao', 'available'], ['porcentagem', 'mastered']], 'o que ele já fez vale na outra trilha');
    s.db.exec("UPDATE review_items SET due_date = '2020-01-01'"); assert.equal((await a.get('/api/today')).body.reviewsDue, 8);
  });
  it('reordenar e retirar não excluem nada; a trilha guarda a versão de entrada e mostra a atual; a política de versão é explícita', async () => {
    const p = await plan(1); assert.equal(p.versionPolicy, 'latest_published'); const st = p.sections[0].stages[0]; const [l1, l2] = lessonsOf('razao-proporcao') as [number, number]; s.db.prepare('UPDATE lessons SET version = 3 WHERE id = ?').run(l1); st.items.reverse(); const r = (await save(p, p.sections)).body.path; assert.deepEqual(r.sections[0].stages[0].items.map((i: any) => [i.lessonId, i.lessonVersion, i.currentVersion]), [[l2, 1, 1], [l1, 1, 3]], 'reordenar não apaga a versão de entrada');
    const a = await student(); await play(a, l2); r.sections[0].stages[0].items = [{ lessonId: l1 }]; assert.equal((await save(r, r.sections)).status, 200); assert.equal(one('SELECT status s FROM lessons WHERE id = ?', l2).s, 'published'); assert.equal(one('SELECT COUNT(*) n FROM answers').n, 4); assert.ok((await a.get('/api/trail')).body.subjects[0].topics[0].lessons.every((x: any) => x.id !== l2)); assert.ok((await C.editor!.get('/api/admin/structure')).body.subjects.some((x: any) => x.topics.some((t: any) => t.lessons.some((y: any) => y.id === l2))), 'continua existindo fora de qualquer trilha');
    const back = await plan(1); back.sections[0].stages[0].items.push({ lessonId: l2 }); await save(back, back.sections); assert.equal((await a.get('/api/trail')).body.subjects[0].topics[0].lessons.find((x: any) => x.id === l2).status, 'completed', 'voltou com o progresso');
  });
  it('lição opcional: aparece, dá XP, não trava a próxima nem segura a estrela, e nunca é a recomendada', async () => {
    const p = await plan(1); const [l1, l2] = lessonsOf('razao-proporcao'); p.sections[0].stages[0].items = [{ lessonId: l1, required: false }, { lessonId: l2, required: true }]; assert.equal((await save(p, p.sections)).status, 200); const a = await student(); const t0 = (await a.get('/api/trail')).body; const st = (t: any) => t.subjects[0].topics[0]; assert.deepEqual(st(t0).lessons.map((l: any) => [l.required, l.status]), [[false, 'available'], [true, 'available']]); assert.equal(st(t0).totalLessons, 1); assert.equal(t0.next.lessonId, l2);
    const r = await play(a, l2!); assert.deepEqual(r.starsLit.map((x: any) => x.slug), ['razao-proporcao']); assert.notEqual(r.next.lessonId, l1); assert.ok((await play(a, l1!)).xp.total > 0); p.version++; p.sections[0].stages[0].items = [{ lessonId: l1, required: false }]; assert.match(JSON.stringify((await save(p, p.sections)).body), /ao menos uma lição obrigatória/);
  });
  it('vários pré-requisitos, inclusive de outra matéria: só libera com todos; círculo e referência inexistente são recusados sem gravar nada', async () => {
    const p = await plan(1); const clone = () => JSON.parse(JSON.stringify(p.sections)); const fx = node('funcoes-1-grau').id; const tx = node('interpretacao-texto').id; const s1 = clone(); s1[0].stages.find((x: any) => x.nodeId === fx).requires = [node('razao-proporcao').id, tx]; assert.equal((await save(p, s1)).status, 200); const a = await student(); const status = async () => (await a.get('/api/trail')).body.subjects[0].topics.find((x: any) => x.id === fx).status;
    for (const l of lessonsOf('razao-proporcao')) await play(a, l); assert.equal(await status(), 'locked'); for (const l of lessonsOf('interpretacao-texto')) await play(a, l); assert.equal(await status(), 'available');
    const now = await plan(1); const bad = JSON.parse(JSON.stringify(now.sections)); bad[1].stages.find((x: any) => x.nodeId === tx).requires = [fx]; const r = await save(now, bad); assert.equal(r.status, 422); assert.match(JSON.stringify(r.body), /círculo/); const bad2 = JSON.parse(JSON.stringify(now.sections)); bad2[0].stages[0].items.push({ lessonId: 99999 }); assert.match(JSON.stringify((await save(now, bad2)).body), /Lição 99999 não existe/); assert.deepEqual(await plan(1), now);
  });
  it('lição publicada enquanto alguém organiza a trilha: a gravação antiga é recusada em vez de apagar a lição nova', async () => {
    const p = await plan(1); const d = await C.editor!.post('/api/admin/revisions', { entityType: 'lesson', entityId: null, data: { topicId: node('porcentagem').id, title: 'Nova', summary: 'S', xpReward: 20, blocks: [] } }); const id = d.body.revision.id; await C.editor!.post(`/api/admin/revisions/${id}/submit`); await C.reviewer!.post(`/api/admin/revisions/${id}/approve`); const pub = await C.admin!.post(`/api/admin/revisions/${id}/publish`); assert.equal(pub.status, 200);
    assert.equal(code(await save(p, p.sections)), 'stale_version'); assert.ok(JSON.stringify((await plan(1)).sections).includes(`"lessonId":${pub.body.revision.entityId}`));
  });
});
describe('plano do ENEM', () => { it('todo tópico do plano continua na árvore, com 197 folhas em 54 unidades', () => { const flat = (l: any[]): any[] => l.flatMap((n) => [n, ...flat(n.children)]); const all = flat(getTree(s.db)); assert.equal(all.filter((n) => n.nodeType === 'topico' && n.children.length === 0).length, 197); assert.equal(all.filter((n) => n.nodeType === 'unidade').length, 54); }); });
