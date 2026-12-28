import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { migrations } from '../src/server/db/migrations';
import { enemCurriculum as plan, slugify } from '../src/server/modules/content/curriculum';
import { goals } from '../src/server/modules/content/enem';
import { checkTree, createNodeIn } from '../src/server/modules/curriculum/nodes';
import { organizeContent, validateCurriculum } from '../src/server/modules/content/organize';
import { seedContent } from '../src/server/modules/content/seed';
import { Client, startServer, type TestServer } from './helpers';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const fresh = () => { const db = openDb(':memory:'); migrate(db); seedContent(db, goals); return db; };
const n = (db: any, sql: string, ...a: any[]) => (db.prepare(sql).get(...a) as { n: number }).n;

describe('plano de conteúdo do ENEM', () => {
  it('é válido e cobre as 4 áreas da prova e a redação', () => {
    assert.deepEqual(validateCurriculum(plan), []); assert.deepEqual(plan.areas.map((a) => a.slug), ['matematica', 'linguagens', 'natureza', 'humanas', 'redacao']);
    for (const a of plan.areas) assert.ok(plan.subjects.some((s) => s.area === a.slug), a.name); assert.equal(slugify('Funções do 2º grau'), 'funcoes-do-2-grau');
  });
  it('responde a todos os grupos de objetos de conhecimento da matriz (lista conferida no PDF do Inep)', () => {
    const groups = ['Conhecimentos numéricos', 'Conhecimentos geométricos', 'Conhecimentos de estatística e probabilidade', 'Conhecimentos algébricos', 'Conhecimentos algébricos/geométricos', 'Estudo do texto', 'Estudo das práticas corporais', 'Produção e recepção de textos artísticos', 'Estudo do texto literário', 'Estudo do texto argumentativo, seus gêneros e recursos linguísticos', 'Estudo dos aspectos linguísticos da língua portuguesa', 'Estudo dos gêneros digitais',
      'Conhecimentos básicos e fundamentais', 'O movimento, o equilíbrio e a descoberta de leis físicas', 'Energia, trabalho e potência', 'A Mecânica e o funcionamento do Universo', 'Fenômenos elétricos e magnéticos', 'Oscilações, ondas, óptica e radiação', 'O calor e os fenômenos térmicos',
      'Transformações químicas', 'Representação das transformações químicas', 'Materiais, suas propriedades e usos', 'Água', 'Transformações químicas e energia', 'Dinâmica das transformações químicas', 'Transformação química e equilíbrio', 'Compostos de carbono', 'Relações da Química com as tecnologias, a sociedade e o meio ambiente', 'Energias químicas no cotidiano',
      'Moléculas, células e tecidos', 'Hereditariedade e diversidade da vida', 'Identidade dos seres vivos', 'Ecologia e ciências ambientais', 'Origem e evolução da vida', 'Qualidade de vida das populações humanas',
      'Diversidade cultural, conflitos e vida em sociedade', 'Formas de organização social', 'Características e transformações das estruturas produtivas', 'Os domínios naturais e a relação do ser humano com o ambiente', 'Representação espacial'];
    const refs = plan.subjects.flatMap((s) => s.units.map((u) => u.ref)).join(' | '); assert.deepEqual(groups.filter((g) => !refs.includes(g)), []);
  });
  it('recusa plano com erro, sem gravar nada', () => {
    const bad = clone(plan); bad.subjects[0]!.units[1]!.topics[0]!.slug = 'porcentagem'; bad.subjects[1]!.area = 'nenhuma'; assert.equal(validateCurriculum(bad).length, 2); const db = fresh(); assert.throws(() => organizeContent(db, bad), /inválido/); assert.equal(n(db, "SELECT COUNT(*) n FROM curriculum_nodes WHERE node_type IN ('area', 'unidade')"), 0); db.close();
  });
  it('organiza sem tocar no conteúdo; rodar de novo (com o seed) não muda nem duplica nada', () => {
    const db = fresh(); const lessons = db.prepare('SELECT * FROM lessons ORDER BY id').all(); const old = db.prepare('SELECT t.id, t.slug, (SELECT p.slug FROM path_stage_requirements r JOIN path_stages b ON b.id = r.requires_stage_id JOIN topics p ON p.id = b.node_id WHERE r.stage_id = a.id) p FROM topics t JOIN path_stages a ON a.node_id = t.id ORDER BY t.id').all(); const total = plan.subjects.reduce((a, s) => a + s.units.reduce((b, u) => b + u.topics.length, 0), 0);
    organizeContent(db, plan); assert.deepEqual(db.prepare('SELECT * FROM lessons ORDER BY id').all(), lessons); assert.deepEqual(db.prepare('SELECT t.id, t.slug, (SELECT p.slug FROM path_stage_requirements r JOIN path_stages b ON b.id = r.requires_stage_id JOIN topics p ON p.id = b.node_id WHERE r.stage_id = a.id) p FROM topics t JOIN path_stages a ON a.node_id = t.id ORDER BY t.id LIMIT 5').all(), old, 'tópicos que já existiam mantêm id e pré-requisito');
    assert.equal(n(db, 'SELECT COUNT(*) n FROM topics'), total); assert.equal(n(db, 'SELECT COUNT(*) n FROM topics WHERE parent_id = subject_id'), 0, 'todo tópico tem unidade'); assert.deepEqual(checkTree(db), []);
    const snap = () => JSON.stringify(['curriculum_nodes', 'path_sections', 'path_stages', 'path_stage_requirements', 'path_items', 'learning_paths'].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all())); const a = snap(); seedContent(db, goals); organizeContent(db, plan); assert.equal(snap(), a); db.close();
  });
  it('1º tópico de cada unidade é livre; os seguintes dependem do anterior da mesma unidade', () => {
    const db = fresh(); organizeContent(db, plan); const row = (slug: string) => db.prepare('SELECT t.id, t.slug, (SELECT p.slug FROM path_stage_requirements r JOIN path_stages b ON b.id = r.requires_stage_id JOIN topics p ON p.id = b.node_id WHERE r.stage_id = a.id) p FROM topics t JOIN path_stages a ON a.node_id = t.id WHERE t.slug = ?').get(slug) as { p: string | null };
    assert.equal(row('graficos-e-tabelas').p, null); assert.equal(row('media-mediana-e-moda').p, 'graficos-e-tabelas'); assert.equal(row('biomas').p, 'ciclos-da-natureza'); assert.equal(row('doencas-e-prevencao').p, null); db.close();
  });
  it('mudar tópico de unidade e renomear com slug fixo preserva o tópico; o que a equipe criou fora do plano fica', () => {
    const db = fresh(); organizeContent(db, plan); const id = n(db, "SELECT id n FROM topics WHERE slug = 'porcentagem'"); const sid = n(db, "SELECT id n FROM subjects WHERE slug = 'matematica'"); createNodeIn(db, null, { parentId: sid, nodeType: 'topico', slug: 'extra', name: 'Extra', description: 'x' });
    const c = clone(plan); const [t] = c.subjects[0]!.units[0]!.topics.splice(1, 1); c.subjects[0]!.units[2]!.topics.push({ ...t!, name: 'Porcentagens' }); organizeContent(db, c);
    assert.deepEqual({ ...(db.prepare('SELECT t.id, t.name, u.slug u FROM topics t JOIN curriculum_nodes u ON u.id = t.parent_id WHERE t.slug = ?').get('porcentagem') as object) }, { id, name: 'Porcentagens', u: 'estatistica-e-probabilidade' }); assert.equal(n(db, "SELECT COUNT(*) n FROM topics WHERE slug = 'extra' AND parent_id = subject_id"), 1); db.close();
  });
  it('migração 0021: "Linguagens" vira "Português" com o mesmo id', () => {
    const db = openDb(':memory:'); const k = migrations.findIndex((m) => m.id === '0021_areas_and_units'); for (const m of migrations.slice(0, k)) db.exec(m.sql);
    db.exec("INSERT INTO goals (slug, name, description, position) VALUES ('enem', 'ENEM', 'x', 1), ('outro', 'O', 'x', 2); INSERT INTO subjects (goal_id, slug, name, position) VALUES (1, 'linguagens', 'Linguagens', 1), (2, 'linguagens', 'Linguagens', 1);"); db.exec(migrations[k]!.sql);
    assert.deepEqual(db.prepare('SELECT id, slug, name FROM subjects ORDER BY id').all().map((r) => ({ ...r })), [{ id: 1, slug: 'portugues', name: 'Português' }, { id: 2, slug: 'linguagens', name: 'Linguagens' }]); db.close();
  });
});

describe('plano visto pela API', () => {
  let s: TestServer; let c: Client;
  before(async () => { s = await startServer(); c = new Client(s.baseUrl); await c.post('/api/auth/register', { name: 'A', email: 'a@t.com', password: 'senha-forte-123' }); await c.put('/api/me/goal', { goalSlug: 'enem', dailyMinutes: 10 }); });
  after(async () => { await s.close(); });
  it('a trilha traz só o que tem lição, com área e unidade; o mapa lista todas as matérias e diz quais estão prontas', async () => {
    const t = (await c.get('/api/trail')).body; assert.deepEqual(t.subjects.map((x: any) => [x.slug, x.area.slug, x.topics.map((y: any) => [y.slug, y.unit.name])]), [
      ['matematica', 'matematica', [['razao-proporcao', 'Matemática básica'], ['porcentagem', 'Matemática básica'], ['funcoes-1-grau', 'Funções e equações']]], ['portugues', 'linguagens', [['interpretacao-texto', 'Leitura e interpretação'], ['funcoes-linguagem', 'Leitura e interpretação']]]]);
    assert.deepEqual(t.map.map((g: any) => g.area.slug), plan.areas.map((a) => a.slug)); assert.deepEqual(t.map.flatMap((g: any) => g.subjects.filter((x: any) => x.ready).map((x: any) => x.slug)), ['matematica', 'portugues']); assert.equal(t.map.flatMap((g: any) => g.subjects).length, plan.subjects.length);
  });
  it('estatísticas não listam tópicos que ainda não existem para o aluno', async () => { assert.equal((await c.get('/api/mastery')).body.topics.length, 5); });
});
