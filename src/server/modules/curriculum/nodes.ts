/**
 * Árvore curricular: o conhecimento, sem saber de provas nem de trilhas.
 * Profundidade livre: nenhuma regra aqui conta níveis. Só duas coisas são reconhecidas, em qualquer altura, pelo PAPEL do tipo
 * (`node_types.role`): 'subject' (acesso do professor) e 'area' (agrupamento na tela).
 * Garantias do banco: sem ciclos, irmãos sem identificador repetido, conteúdo só no último nível.
 * As funções `...In` rodam dentro da transação de quem chama; as demais abrem a sua.
 */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can, type Permission } from '../admin/permissions';
import type { Role } from '../../../shared/api';

export interface Actor { id: number; role: Role }
export type NodeStatus = 'draft' | 'published' | 'archived';
export interface CurriculumNode {
  id: number; parentId: number | null; nodeType: string; subjectId: number | null; slug: string; code: string | null; name: string;
  description: string; reference: string; position: number; status: NodeStatus; version: number; metadata: Metadata;
}
export type Metadata = Record<string, string | number | boolean>;
interface Row { id: number; parent_id: number | null; node_type: string; subject_id: number | null; slug: string; code: string | null; name: string; description: string; reference: string; position: number; status: NodeStatus; version: number; metadata: string }
const toNode = (r: Row): CurriculumNode => ({ id: r.id, parentId: r.parent_id, nodeType: r.node_type, subjectId: r.subject_id, slug: r.slug, code: r.code, name: r.name, description: r.description, reference: r.reference, position: r.position, status: r.status, version: r.version, metadata: JSON.parse(r.metadata) as Metadata });
const COLS = 'id, parent_id, node_type, subject_id, slug, code, name, description, reference, position, status, version, metadata';

export const need = (a: Actor, p: Permission): void => { if (!can(a.role, p)) throw forbidden('Você não tem permissão para esta ação.'); };
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
export function checkName(name: string, what = 'Elemento'): string {
  const n = name.trim(); if (!n || n.length > 120) throw new HttpError(400, 'invalid_name', `${what}: nome inválido (1 a 120 caracteres).`); return n;
}
export function checkSlug(slug: string): string {
  if (!SLUG.test(slug) || slug.length > 60) throw new HttpError(400, 'invalid_slug', 'Identificador inválido (use minúsculas, números e hífens).'); return slug;
}
const checkText = (t: string, max: number, what: string): string => { const v = t.trim(); if (v.length > max) throw new HttpError(400, 'invalid_text', `${what}: use até ${max} caracteres.`); return v; };
const checkCode = (c: string | null | undefined): string | null => { const v = c?.trim() ?? ''; if (!v) return null; if (!CODE.test(v)) throw new HttpError(400, 'invalid_code', 'Código inválido (letras, números, ponto, hífen e sublinhado; até 40).'); return v; };

function checkMetadata(m: Metadata): string {
  const keys = Object.keys(m); const text = JSON.stringify(m);
  if (keys.length > 30 || text.length > 4000 || keys.some((k) => !/^[a-z][a-zA-Z0-9_]{0,39}$/.test(k) || !['string', 'number', 'boolean'].includes(typeof m[k]))) throw new HttpError(400, 'invalid_metadata', 'Metadados inválidos: até 30 campos simples (texto, número ou sim/não).');
  return text;
}

/** Traduz as recusas do banco para mensagens que uma pessoa entende. */
export function explain(e: unknown): never {
  const m = e instanceof Error ? e.message : '';
  if (/curriculum_cycle|CHECK constraint failed: parent_id/.test(m)) throw conflict('curriculum_cycle', 'Um elemento não pode ficar dentro dele mesmo.');
  if (/parent_has_lessons/.test(m)) throw conflict('parent_has_lessons', 'Esse elemento já tem lições. Só o último nível de um ramo recebe conteúdo: crie um elemento ao lado, ou escolha outro lugar.');
  if (/node_has_children/.test(m)) throw conflict('node_has_children', 'Esse elemento tem outros dentro dele. O conteúdo fica no último nível.');
  if (/UNIQUE/.test(m) && /code/.test(m)) throw conflict('code_taken', 'Este código curricular já está em uso.');
  if (/UNIQUE/.test(m)) throw conflict('slug_taken', 'Já existe um elemento com este identificador neste lugar.');
  throw e;
}

export function findNode(db: Db, id: number): CurriculumNode | null {
  const r = db.prepare(`SELECT ${COLS} FROM curriculum_nodes WHERE id = ?`).get(id) as unknown as Row | undefined; return r ? toNode(r) : null;
}
export function getNode(db: Db, id: number): CurriculumNode { const n = findNode(db, id); if (!n) throw notFound('Elemento curricular não encontrado.'); return n; }
/** Do pai imediato até a raiz. */
export function ancestors(db: Db, id: number): CurriculumNode[] {
  return (db.prepare(`WITH RECURSIVE up(id, d) AS (SELECT parent_id, 1 FROM curriculum_nodes WHERE id = ? UNION ALL SELECT n.parent_id, d + 1 FROM curriculum_nodes n JOIN up ON n.id = up.id WHERE n.parent_id IS NOT NULL)
    SELECT ${COLS.split(', ').map((c) => `n.${c}`).join(', ')} FROM up JOIN curriculum_nodes n ON n.id = up.id ORDER BY up.d`).all(id) as unknown as Row[]).map(toNode);
}
/** Tudo o que está dentro do elemento, em qualquer profundidade (sem ele mesmo). `depth` 1 = filhos diretos. */
export function descendants(db: Db, id: number): (CurriculumNode & { depth: number })[] {
  return (db.prepare(`WITH RECURSIVE d(id, depth) AS (SELECT id, 1 FROM curriculum_nodes WHERE parent_id = ? UNION ALL SELECT c.id, d.depth + 1 FROM curriculum_nodes c JOIN d ON c.parent_id = d.id)
    SELECT ${COLS.split(', ').map((c) => `n.${c}`).join(', ')}, d.depth FROM d JOIN curriculum_nodes n ON n.id = d.id ORDER BY d.depth, n.position, n.id`).all(id) as unknown as (Row & { depth: number })[]).map((r) => ({ ...toNode(r), depth: r.depth }));
}
const roleOf = (db: Db, type: string): string | null => {
  const r = db.prepare('SELECT role FROM node_types WHERE slug = ?').get(type) as { role: string | null } | undefined;
  if (!r) throw new HttpError(422, 'invalid_node_type', 'Tipo de elemento curricular inexistente.'); return r.role;
};

/** Regras dos dois papéis, sem depender de quantos níveis existem entre eles. Devolve a disciplina do elemento. */
function subjectFor(db: Db, role: string | null, ownId: number | null, parent: CurriculumNode | null): number | null {
  if (role === 'subject' && parent?.subjectId != null) throw new HttpError(422, 'nested_subject', 'Uma disciplina não pode ficar dentro de outra.');
  if (role === 'area' && parent?.subjectId != null) throw new HttpError(422, 'area_in_subject', 'Uma área do conhecimento não pode ficar dentro de uma disciplina.');
  return role === 'subject' ? ownId : (parent?.subjectId ?? null);
}

function saveVersion(db: Db, id: number, actor: Actor | null, at: string): void {
  const { id: _i, version, subjectId: _s, ...data } = getNode(db, id);
  db.prepare('INSERT INTO curriculum_node_versions (node_id, version, data, actor_id, at) VALUES (?, ?, ?, ?, ?)').run(id, version, JSON.stringify(data), actor?.id ?? null, at);
}

export interface NodeInput { parentId: number | null; nodeType: string; slug: string; name: string; code?: string | null | undefined; description?: string | undefined; reference?: string | undefined; position?: number | undefined; status?: NodeStatus | undefined; metadata?: Metadata | undefined }

/** actor nulo = carga do plano de conteúdos (código do projeto). */
export function createNodeIn(db: Db, actor: Actor | null, input: NodeInput, at = new Date().toISOString()): number {
  const parent = input.parentId === null ? null : getNode(db, input.parentId); const role = roleOf(db, input.nodeType); const status = input.status ?? 'published';
  if (status === 'published' && parent && parent.status !== 'published') throw conflict('parent_not_published', 'O elemento superior ainda não está publicado.');
  const position = input.position ?? (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM curriculum_nodes WHERE parent_id IS ?').get(input.parentId) as { p: number }).p;
  const subject = subjectFor(db, role, null, parent); let id: number;
  try {
    id = Number(db.prepare('INSERT INTO curriculum_nodes (parent_id, node_type, subject_id, slug, code, name, description, reference, position, status, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(input.parentId, input.nodeType, subject, checkSlug(input.slug), checkCode(input.code), checkName(input.name), checkText(input.description ?? '', 500, 'Descrição'), checkText(input.reference ?? '', 200, 'Referência'), position, status, checkMetadata(input.metadata ?? {}), at, at).lastInsertRowid);
  } catch (e) { explain(e); }
  if (role === 'subject') db.prepare('UPDATE curriculum_nodes SET subject_id = id WHERE id = ?').run(id);
  saveVersion(db, id, actor, at); return id;
}
export function createNode(db: Db, actor: Actor, input: NodeInput): CurriculumNode {
  need(actor, 'structure:manage');
  return transaction(db, () => { const id = createNodeIn(db, actor, input); recordAudit(db, { actor, action: 'curriculum.create', targetType: 'curriculum_node', targetId: id }); return getNode(db, id); });
}

export interface NodePatch { name?: string | undefined; code?: string | null | undefined; description?: string | undefined; reference?: string | undefined; position?: number | undefined; metadata?: Metadata | undefined }
/** Grava só se algo mudou de fato: rodar o plano de novo não cria versões à toa. */
export function patchNodeIn(db: Db, actor: Actor | null, id: number, p: NodePatch, at = new Date().toISOString()): boolean {
  const n = getNode(db, id);
  const next = { name: p.name === undefined ? n.name : checkName(p.name), code: p.code === undefined ? n.code : checkCode(p.code), description: p.description === undefined ? n.description : checkText(p.description, 500, 'Descrição'),
    reference: p.reference === undefined ? n.reference : checkText(p.reference, 200, 'Referência'), position: p.position ?? n.position, metadata: p.metadata === undefined ? JSON.stringify(n.metadata) : checkMetadata(p.metadata) };
  if ((Object.keys(next) as (keyof typeof next)[]).every((k) => next[k] === (k === 'metadata' ? JSON.stringify(n.metadata) : n[k]))) return false;
  try { db.prepare('UPDATE curriculum_nodes SET name = ?, code = ?, description = ?, reference = ?, position = ?, metadata = ?, version = version + 1, updated_at = ? WHERE id = ?').run(next.name, next.code, next.description, next.reference, next.position, next.metadata, at, id); } catch (e) { explain(e); }
  saveVersion(db, id, actor, at); return true;
}
/** Quem edita manda a versão que estava vendo: a edição de outra pessoa no meio do caminho nunca é sobrescrita em silêncio. */
const sameVersion = (n: CurriculumNode, v: number): void => { if (n.version !== v) throw conflict('stale_version', 'Este elemento foi alterado por outra pessoa. Recarregue e tente de novo.'); };
export function updateNode(db: Db, actor: Actor, id: number, version: number, p: NodePatch): CurriculumNode {
  need(actor, 'structure:manage');
  return transaction(db, () => { sameVersion(getNode(db, id), version); if (patchNodeIn(db, actor, id, p)) recordAudit(db, { actor, action: 'curriculum.update', targetType: 'curriculum_node', targetId: id }); return getNode(db, id); });
}

/** Muda o elemento de lugar com tudo o que está dentro. Lições, respostas e trilhas apontam para o elemento, não para o lugar: nada se perde. */
export function moveNodeIn(db: Db, actor: Actor | null, id: number, parentId: number | null, position?: number, at = new Date().toISOString()): boolean {
  const n = getNode(db, id); if (n.parentId === parentId && (position === undefined || position === n.position)) return false;
  const parent = parentId === null ? null : getNode(db, parentId); const role = roleOf(db, n.nodeType);
  if (n.status === 'published' && parent && parent.status !== 'published') throw conflict('parent_not_published', 'O elemento superior ainda não está publicado.');
  const pos = position ?? (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 p FROM curriculum_nodes WHERE parent_id IS ?').get(parentId) as { p: number }).p;
  try { db.prepare('UPDATE curriculum_nodes SET parent_id = ?, position = ?, version = version + 1, updated_at = ? WHERE id = ?').run(parentId, pos, at, id); } catch (e) { explain(e); }
  const subject = subjectFor(db, role, id, parent);
  if (subject !== n.subjectId) {
    const below = db.prepare(`WITH RECURSIVE d(id) AS (SELECT id FROM curriculum_nodes WHERE parent_id = ? UNION SELECT c.id FROM curriculum_nodes c JOIN d ON c.parent_id = d.id) SELECT d.id, k.role FROM d JOIN curriculum_nodes n ON n.id = d.id JOIN node_types k ON k.slug = n.node_type`).all(id) as { id: number; role: string | null }[];
    if (subject !== null && below.some((b) => b.role !== null)) throw new HttpError(422, 'nested_subject', 'Uma disciplina não pode ficar dentro de outra.');
    if (subject === null && (db.prepare(`SELECT 1 FROM lessons WHERE topic_id IN (${[id, ...below.map((b) => b.id)].map(() => '?').join()}) LIMIT 1`).get(id, ...below.map((b) => b.id)))) throw new HttpError(422, 'subject_required', 'Elementos com lições precisam ficar dentro de uma disciplina.');
    const set = db.prepare('UPDATE curriculum_nodes SET subject_id = ? WHERE id = ?'); set.run(subject, id);
    // Disciplinas que estejam dentro de um agrupador movido continuam sendo a disciplina do próprio ramo.
    if (!below.some((b) => b.role === 'subject')) for (const b of below) set.run(subject, b.id);
  }
  saveVersion(db, id, actor, at); return true;
}
export function moveNode(db: Db, actor: Actor, id: number, version: number, parentId: number | null, position?: number): CurriculumNode {
  need(actor, 'structure:manage');
  return transaction(db, () => { const n = getNode(db, id); sameVersion(n, version); if (moveNodeIn(db, actor, id, parentId, position)) recordAudit(db, { actor, action: 'curriculum.move', targetType: 'curriculum_node', targetId: id, detail: { from: n.parentId, to: parentId } }); return getNode(db, id); });
}

/** Publicar, voltar a rascunho ou arquivar. Nada é apagado: há histórico de alunos apontando para os elementos. */
export function setNodeStatus(db: Db, actor: Actor, id: number, version: number, status: NodeStatus): CurriculumNode {
  need(actor, 'structure:manage');
  return transaction(db, () => {
    const n = getNode(db, id); sameVersion(n, version); if (n.status === status) return n;
    if (status === 'published') { const p = n.parentId === null ? null : getNode(db, n.parentId); if (p && p.status !== 'published') throw conflict('parent_not_published', 'Publique primeiro o elemento superior.'); }
    else if (db.prepare("SELECT 1 FROM curriculum_nodes WHERE parent_id = ? AND status = 'published' LIMIT 1").get(id)) throw conflict('has_published_children', 'Há elementos publicados dentro deste. Arquive primeiro os de dentro.');
    const at = new Date().toISOString(); db.prepare('UPDATE curriculum_nodes SET status = ?, version = version + 1, updated_at = ? WHERE id = ?').run(status, at, id); saveVersion(db, id, actor, at);
    recordAudit(db, { actor, action: `curriculum.${status === 'published' ? 'publish' : status === 'archived' ? 'archive' : 'unpublish'}`, targetType: 'curriculum_node', targetId: id });
    return getNode(db, id);
  });
}
/** Alguém da equipe já editou este elemento? O plano de conteúdos do código deixa de mexer nele. */
export const editedByStaff = (db: Db, id: number): boolean => db.prepare('SELECT 1 FROM curriculum_node_versions WHERE node_id = ? AND actor_id IS NOT NULL LIMIT 1').get(id) !== undefined;

export interface NodeVersion { version: number; data: Record<string, unknown>; at: string; byStaff: boolean }
export function nodeHistory(db: Db, id: number): NodeVersion[] {
  getNode(db, id);
  return (db.prepare('SELECT version, data, at, actor_id FROM curriculum_node_versions WHERE node_id = ? ORDER BY version DESC').all(id) as { version: number; data: string; at: string; actor_id: number | null }[]).map((r) => ({ version: r.version, data: JSON.parse(r.data), at: r.at, byStaff: r.actor_id !== null }));
}

export interface TreeNode extends CurriculumNode { depth: number; lessons: number; children: TreeNode[] }
/** Árvore inteira, em ordem. `subjects`: só os ramos dessas disciplinas (professor), com o caminho até elas. */
export function getTree(db: Db, subjects?: readonly number[]): TreeNode[] {
  const lessons = new Map((db.prepare('SELECT topic_id t, COUNT(*) n FROM lessons GROUP BY topic_id').all() as { t: number; n: number }[]).map((r) => [r.t, r.n]));
  const kids = new Map<number | null, CurriculumNode[]>();
  for (const r of db.prepare(`SELECT ${COLS} FROM curriculum_nodes ORDER BY position, id`).all() as unknown as Row[]) { const l = kids.get(r.parent_id) ?? []; l.push(toNode(r)); kids.set(r.parent_id, l); }
  const build = (parent: number | null, depth: number): TreeNode[] => (kids.get(parent) ?? []).flatMap((n) => {
    const children = build(n.id, depth + 1);
    if (subjects && !(n.subjectId !== null && subjects.includes(n.subjectId)) && children.length === 0) return [];
    return [{ ...n, depth, lessons: lessons.get(n.id) ?? 0, children }];
  });
  return build(null, 0);
}

/** Confere o que é derivado. Vazio = tudo certo. Usado nos testes e disponível para diagnóstico. */
export function checkTree(db: Db): string[] {
  const out: string[] = [];
  const walk = (list: TreeNode[], subject: number | null): void => { for (const n of list) { const s = roleOf(db, n.nodeType) === 'subject' ? n.id : subject; if (n.subjectId !== s) out.push(`${n.slug}: disciplina gravada ${n.subjectId}, esperada ${s}`); if (n.lessons > 0 && n.children.length > 0) out.push(`${n.slug}: tem lições e subelementos`); walk(n.children, s); } };
  walk(getTree(db), null); return out;
}
