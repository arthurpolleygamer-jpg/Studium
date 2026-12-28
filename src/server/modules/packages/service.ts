/** Pacotes: receber, mostrar, mapear assuntos, importar (sempre como RASCUNHO) e acompanhar até a publicação. */
import { createHash } from 'node:crypto';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { recordAudit } from '../admin/audit';
import { can, type Permission } from '../admin/permissions';
import { sniffAudio, storeAudio } from '../cms/audio';
import { sniffMime, storeMedia } from '../cms/media';
import { approve, createDraftIn, publish, submit, type Actor } from '../cms/revisions';
import { createTopic } from '../cms/structure';
import { runIsolated } from '../engine/isolated';
import { ExtractError } from '../engine/types';
import type { CheckedPackage } from './check';
import type { LessonDraft, QuestionDraft } from './convert';
import type { ExamDraft } from './convert';
import { blockData, buildPlan, ENTITY, lessonsOfQuestions, sameDraft, SELECTABLE, type Plan, type PlanItem } from './plan';
import { packagePaths, type PathView } from './paths';
import { openPackage, PACKAGE_LIMITS } from './reader';

const need = (a: Actor, p: Permission) => { if (!can(a.role, p)) throw forbidden('Você não tem permissão para esta ação.'); };
const now = () => new Date().toISOString();
interface Row { id: number; package_ref: number | null; package_version: string | null; filename: string; size: number; sha256: string; checked: string; status: 'invalid' | 'review' | 'imported' | 'rejected'; external_ai: number; author: string | null; created_at: string; decider: string | null; decided_at: string | null; package_id: string | null; name: string | null }
const SQL = 'SELECT i.id, i.package_ref, i.package_version, i.filename, i.size, i.sha256, i.checked, i.status, i.external_ai, u.name author, i.created_at, d.name decider, i.decided_at, p.package_id, p.name FROM package_imports i LEFT JOIN content_packages p ON p.id = i.package_ref LEFT JOIN users u ON u.id = i.created_by LEFT JOIN users d ON d.id = i.decided_by';
const load = (db: Db, id: number): Row => { const r = db.prepare(`${SQL} WHERE i.id = ?`).get(id) as unknown as Row | undefined; if (!r) throw notFound('Pacote não encontrado.'); return r; };
export interface ImportSummary { id: number; packageId: string | null; name: string; version: string | null; filename: string; size: number; status: Row['status']; externalAi: boolean; createdBy: string | null; createdAt: string; decidedBy: string | null; decidedAt: string | null }
const summary = (r: Row): ImportSummary => ({ id: r.id, packageId: r.package_id, name: r.name ?? r.filename, version: r.package_version, filename: r.filename, size: r.size, status: r.status, externalAi: r.external_ai === 1, createdBy: r.author, createdAt: r.created_at, decidedBy: r.decider, decidedAt: r.decided_at });

export async function receivePackage(db: Db, actor: Actor, bytes: Uint8Array, filename: string): Promise<number> {
  need(actor, 'import:run'); if (!/\.(studium|zip)$/i.test(filename)) throw new HttpError(415, 'unsupported_format', 'Envie um arquivo .studium.'); if (!bytes.length) throw new HttpError(422, 'empty_file', 'Arquivo vazio.');
  const sha256 = createHash('sha256').update(bytes).digest('hex'); const dup = () => { const d = db.prepare('SELECT id FROM package_imports WHERE sha256 = ?').get(sha256) as { id: number } | undefined; if (d) throw conflict('duplicate_package', `Este mesmo arquivo já foi enviado (envio #${d.id}).`); }; dup();
  let c: CheckedPackage; try { c = (await runIsolated({ op: 'package', bytes }, 60_000)) as CheckedPackage; } catch (e) { if (e instanceof ExtractError) throw new HttpError(422, 'invalid_package', e.message); throw e; }
  return transaction(db, () => {
    dup(); const at = now(); const m = c.manifest; let ref: number | null = null; // dois envios iguais ao mesmo tempo: o segundo para aqui
    if (m) { db.prepare('INSERT INTO content_packages (package_id, name, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (package_id) DO NOTHING').run(m.package_id, m.name, at, at); ref = (db.prepare('SELECT id FROM content_packages WHERE package_id = ?').get(m.package_id) as { id: number }).id; }
    const id = Number(db.prepare('INSERT INTO package_imports (package_ref, package_version, filename, size, sha256, data, checked, status, external_ai, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(ref, m?.package_version ?? null, (filename.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 200), bytes.length, sha256, bytes, JSON.stringify(c), c.ok ? 'review' : 'invalid', m?.authoring_tool?.kind === 'human' ? 0 : 1, actor.id, at).lastInsertRowid);
    recordAudit(db, { actor, action: 'package.upload', targetType: 'package', targetId: id, detail: { packageId: m?.package_id ?? null, version: m?.package_version ?? null, ok: c.ok, items: c.items.length } }); return id;
  });
}
const readable = (a: Actor) => { if (!can(a.role, 'import:run') && !can(a.role, 'content:review')) throw forbidden('Você não tem permissão para ver pacotes.'); };
export const listImports = (db: Db, actor: Actor): ImportSummary[] => { readable(actor); return (db.prepare(`${SQL} ORDER BY i.id DESC LIMIT 200`).all() as unknown as Row[]).map(summary); };

export interface Progress { contentId: string; action: string; revisionId: number | null; revisionStatus: string | null; title: string; entityType: string }
export interface ImportDetail { package: ImportSummary; manifest: CheckedPackage['manifest']; problems: CheckedPackage['problems']; media: CheckedPackage['media']; nodes: CheckedPackage['nodes']; plan: Plan | null; progress: Progress[]; paths: PathView[] }
export function getImport(db: Db, actor: Actor, id: number): ImportDetail {
  readable(actor); const r = load(db, id); const c = JSON.parse(r.checked) as CheckedPackage; const titles = new Map(c.items.map((i) => [i.contentId, i]));
  const progress = (db.prepare('SELECT x.content_id, x.action, x.revision_id, r.status FROM package_import_items x LEFT JOIN cms_revisions r ON r.id = x.revision_id WHERE x.import_id = ? ORDER BY x.rowid').all(id) as { content_id: string; action: string; revision_id: number | null; status: string | null }[]).map((p) => ({ contentId: p.content_id, action: p.action, revisionId: p.revision_id, revisionStatus: p.status, title: titles.get(p.content_id)?.title ?? p.content_id, entityType: titles.get(p.content_id)?.type ?? '' }));
  return { package: summary(r), manifest: c.manifest, problems: c.problems, media: c.media, nodes: c.nodes, plan: r.status === 'review' || r.status === 'imported' ? buildPlan(db, r.package_ref, c) : null, progress, paths: r.status === 'imported' ? packagePaths(db, r.package_ref!, c) : [] };
}
/** Imagem ou áudio de dentro do pacote, para a prévia. Só o que o CONTEÚDO do arquivo prova ser imagem. */
export async function previewMedia(db: Db, actor: Actor, id: number, path: string): Promise<{ mime: string; bytes: Uint8Array }> {
  readable(actor); load(db, id); const { data } = db.prepare('SELECT data FROM package_imports WHERE id = ?').get(id) as { data: Uint8Array }; const f = (await openPackage(data)).files.find((x) => x.path === path && x.bytes); const mime = f ? sniffMime(f.bytes!) ?? sniffAudio(f.bytes!) : null; if (!f || !mime) throw notFound('Imagem ou áudio não encontrado no pacote.'); return { mime, bytes: f.bytes! };
}
export function getPackageFile(db: Db, actor: Actor, id: number): { bytes: Uint8Array; filename: string } { need(actor, 'import:run'); const r = load(db, id); return { bytes: (db.prepare('SELECT data FROM package_imports WHERE id = ?').get(id) as { data: Uint8Array }).data, filename: r.filename.replace(/\.zip$/i, '.studium') }; }
/** Importar pode ser feito em partes: o que ficou de fora continua disponível no mesmo envio. */
const inReview = (r: Row) => { if (r.status !== 'review' && r.status !== 'imported') throw conflict('wrong_state', r.status === 'rejected' ? 'Este pacote foi recusado. Reabra-o antes.' : 'Este pacote tem erros e não pode ser importado.'); };

const slugify = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'assunto';
/** Diz a que assunto do STUDIUM corresponde um assunto do pacote; ou cria o assunto numa disciplina existente. Nunca cria uma segunda árvore. */
export function mapTopic(db: Db, actor: Actor, id: number, ref: string, to: { topicId: number } | { createIn: number }): void {
  need(actor, 'import:run'); const r = load(db, id); inReview(r); const c = JSON.parse(r.checked) as CheckedPackage; const t = buildPlan(db, r.package_ref, c).topics.find((x) => x.ref === ref); if (!t) throw notFound('Assunto não encontrado no pacote.');
  let topic: number; if ('createIn' in to) { need(actor, 'structure:manage'); const n = c.nodes.find((x) => x.nodeId === ref); topic = createTopic(db, actor, { subjectId: to.createIn, slug: slugify(t.name), name: t.name, description: n?.description || t.name }).id; } else { if (!db.prepare('SELECT 1 FROM topics WHERE id = ?').get(to.topicId)) throw new HttpError(400, 'invalid_topic', 'Escolha um assunto da árvore.'); topic = to.topicId; }
  transaction(db, () => { db.prepare('INSERT INTO package_topic_map (package_ref, ref, topic_id) VALUES (?, ?, ?) ON CONFLICT (package_ref, ref) DO UPDATE SET topic_id = excluded.topic_id').run(r.package_ref, ref, topic); recordAudit(db, { actor, action: 'package.map', targetType: 'package', targetId: id, detail: { ref, topicId: topic } }); });
}

const ORDER = ['lesson', 'activity', 'question', 'assessment', 'learning_path'];
/** Cria os rascunhos dos itens escolhidos. Tudo ou nada: se um falhar, nenhum entra. */
export async function importPackage(db: Db, actor: Actor, id: number, chosen: string[]): Promise<{ created: number; updated: number }> {
  need(actor, 'import:run'); const first = load(db, id); inReview(first); const { data } = db.prepare('SELECT data FROM package_imports WHERE id = ?').get(id) as { data: Uint8Array }; const files = new Map((await openPackage(data)).files.map((f) => [f.path, f]));
  return transaction(db, () => {
    const r = load(db, id); inReview(r); const c = JSON.parse(r.checked) as CheckedPackage; const plan = buildPlan(db, r.package_ref, c); if (plan.blockers.length) throw conflict('dependency_missing', plan.blockers.join(' '));
    const by = new Map(plan.items.map((i) => [i.contentId, i])); const pick = new Set(chosen); if (!pick.size) throw new HttpError(400, 'nothing_selected', 'Escolha ao menos um conteúdo.');
    const wrong: string[] = []; for (const cid of pick) { const i = by.get(cid); if (!i) wrong.push(`"${cid}" não está no pacote.`); else if (!SELECTABLE.includes(i.state)) wrong.push(`"${i.title}": ${i.reason}`); else if (ENTITY[i.type] === 'lesson' && i.topicId === null) wrong.push(`"${i.title}": escolha a que assunto do STUDIUM a aula pertence.`); else for (const x of i.needs) if (!pick.has(x)) wrong.push(`"${i.title}": importe também "${by.get(x)?.title ?? x}".`); }
    if (wrong.length) throw new HttpError(422, 'cannot_import', wrong.slice(0, 5).join(' ') + (wrong.length > 5 ? ` E mais ${wrong.length - 5}.` : ''));
    const media = (path: string, alt: string): number => storeMedia(db, actor, { bytes: files.get(path)!.bytes!, alt }).id; const sound = (path: string, title: string): number => storeAudio(db, actor, { bytes: files.get(path)!.bytes!, title }).id; const ownBank = (db.prepare("SELECT id FROM question_banks WHERE slug = 'autoral-studium'").get() as { id: number } | undefined)?.id ?? null; const entity = db.prepare('SELECT entity_id e FROM package_items WHERE package_ref = ? AND content_id = ?'); const note = `Pacote ${c.manifest!.package_id} ${c.manifest!.package_version}`;
    const upsert = db.prepare('INSERT INTO package_items (package_ref, content_id, entity_type, entity_id, revision_id, import_id, content_version, hash, data, lesson_content_id, question_refs, after_content_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (package_ref, content_id) DO UPDATE SET entity_id = excluded.entity_id, revision_id = excluded.revision_id, import_id = excluded.import_id, content_version = excluded.content_version, hash = excluded.hash, data = excluded.data, lesson_content_id = excluded.lesson_content_id, question_refs = excluded.question_refs, after_content_id = excluded.after_content_id'); const log = db.prepare('INSERT INTO package_import_items (import_id, content_id, action, state, content_version, hash, revision_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (import_id, content_id) DO UPDATE SET action = excluded.action, state = excluded.state, revision_id = excluded.revision_id WHERE excluded.action <> \'skipped\'');
    let created = 0; let updated = 0; const run = (i: PlanItem) => {
      if (!pick.has(i.contentId)) { log.run(id, i.contentId, 'skipped', i.state, i.version || '0.0.0', i.hash, null); return; }
      let d: Record<string, unknown>;
      if (i.type === 'assessment') { const e = i.draft as ExamDraft; d = { title: e.title, description: e.description, durationMinutes: e.durationMinutes, questionIds: [] }; } // as questões são ligadas na publicação
      else if (i.type !== 'question') { const l = i.draft as LessonDraft; const live = i.entityId === null ? null : (db.prepare('SELECT topic_id t FROM lessons WHERE id = ?').get(i.entityId) as { t: number }).t; d = { topicId: live ?? i.topicId, title: l.title, summary: l.summary, xpReward: l.xpReward, blocks: l.blocks.map((b) => blockData(b, media, sound)), role: l.role, sharedQuestionIds: l.role ? [] : undefined }; }
      else { const q = i.draft as QuestionDraft; const live = i.entityId === null ? null : (db.prepare('SELECT lesson_id l FROM questions WHERE id = ?').get(i.entityId) as { l: number }).l; const lesson = i.lessonContentId === null ? null : (entity.get(r.package_ref, i.lessonContentId) as { e: number | null } | undefined)?.e ?? null; const l = live ?? lesson; d = { ...(l === null ? {} : { lessonId: l }), prompt: q.prompt, explanation: q.explanation, difficulty: q.difficulty, source: q.source, options: q.options, correct: q.correct, interaction: q.interaction, // explícito: ao virar múltipla escolha, a interação antiga sai
        origin: q.origin, bankId: q.origin === 'authorial' ? ownBank : null, year: q.year, referenceIds: [], mediaId: q.image ? media(q.image.path, q.image.alt) : null }; }
      let rev: number; let action: 'created' | 'updated' | 'draft_replaced'; const kind = ENTITY[i.type]!; const refs = (i.draft as { questionRefs?: string[] }).questionRefs; const after = (i.draft as LessonDraft).after ?? null;
      if (i.revisionStatus === 'draft' && i.revisionId !== null) { db.prepare("UPDATE cms_revisions SET data = ?, note = ?, author_id = ?, external_ai = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(JSON.stringify(d), note, actor.id, r.external_ai, now(), i.revisionId); rev = i.revisionId; action = 'draft_replaced'; }
      else { rev = createDraftIn(db, actor, { entityType: kind, entityId: i.entityId, data: d, note, externalAi: r.external_ai === 1 }).id; action = i.entityId === null ? 'created' : 'updated'; }
      upsert.run(r.package_ref, i.contentId, kind, i.entityId, rev, id, i.version, i.hash, JSON.stringify(d), i.lessonContentId, refs ? JSON.stringify(refs) : null, after); log.run(id, i.contentId, action, i.state, i.version, i.hash, rev); if (action === 'created') created++; else updated++;
    };
    [...plan.items].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)).forEach(run);
    db.prepare("UPDATE package_imports SET status = 'imported', decided_by = ?, decided_at = ? WHERE id = ?").run(actor.id, now(), id); db.prepare('UPDATE content_packages SET name = ?, updated_at = ? WHERE id = ?').run(c.manifest!.name, now(), r.package_ref);
    recordAudit(db, { actor, action: 'package.import', targetType: 'package', targetId: id, detail: { created, updated, skipped: plan.items.length - created - updated } }); return { created, updated };
  });
}
export function rejectPackage(db: Db, actor: Actor, id: number, reject: boolean): void {
  need(actor, 'import:run'); transaction(db, () => { const s = load(db, id).status; if (s !== (reject ? 'review' : 'rejected')) throw conflict('wrong_state', reject ? 'Só um pacote ainda não importado pode ser recusado.' : 'Este pacote não está recusado.'); db.prepare('UPDATE package_imports SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(reject ? 'rejected' : 'review', reject ? actor.id : null, reject ? now() : null, id); recordAudit(db, { actor, action: reject ? 'package.reject' : 'package.reopen', targetType: 'package', targetId: id }); });
}

export interface BulkResult { done: number; failed: { title: string; revisionId: number; message: string }[] }
/**
 * Leva vários rascunhos do pacote para a etapa seguinte. Cada um passa pela MESMA função do botão individual (permissão, autor não aprova
 * o próprio, regras de publicação): isto só poupa cliques. A ordem segue as dependências: aulas, questões delas, atividades, questões próprias das atividades, avaliações.
 */
export function advance(db: Db, actor: Actor, id: number, action: 'submit' | 'approve' | 'publish', revisionIds: number[], confirmAiReview: boolean): BulkResult {
  need(actor, action === 'submit' ? 'content:submit' : action === 'approve' ? 'content:review' : 'content:publish'); const from = { submit: 'draft', approve: 'in_review', publish: 'approved' }[action]; const want = new Set(revisionIds);
  const checked = JSON.parse(load(db, id).checked) as CheckedPackage; const homes = lessonsOfQuestions(checked); const types = new Map(checked.items.map((i) => [i.contentId, i.type])); const rank = (p: Progress) => ({ lesson: 0, question: types.get(homes.get(p.contentId) ?? '') === 'activity' ? 3 : 1, activity: 2, assessment: 4 } as Record<string, number>)[p.entityType] ?? 5;
  const list = getImport(db, actor, id).progress.filter((p) => p.revisionId !== null && want.has(p.revisionId) && p.revisionStatus === from).sort((a, b) => rank(a) - rank(b)); if (!list.length) throw conflict('nothing_to_do', 'Nenhum dos itens escolhidos está pronto para esta etapa.'); const out: BulkResult = { done: 0, failed: [] };
  // Quem aprova em lote leu a PRÉVIA DESTE PACOTE. Se o rascunho já não é ela (editado depois, ou trocado por outra versão), precisa ser lido na própria revisão.
  const stored = db.prepare('SELECT p.import_id i, p.data d, r.data now FROM package_items p JOIN cms_revisions r ON r.id = p.revision_id WHERE p.revision_id = ?'); const asRead = (rid: number) => { const x = stored.get(rid) as { i: number; d: string; now: string } | undefined; return x?.i === id && sameDraft(JSON.parse(x.d), JSON.parse(x.now)); };
  for (const p of list) try { if (action === 'approve' && !asRead(p.revisionId!)) throw conflict('changed_after_import', 'O rascunho mudou depois desta importação: a prévia do pacote não é o que será publicado. Abra e aprove na própria revisão.'); if (action === 'submit') submit(db, actor, p.revisionId!); else if (action === 'approve') approve(db, actor, p.revisionId!, { confirmAiReview }); else publish(db, actor, p.revisionId!); out.done++; } catch (e) { if (!(e instanceof HttpError)) throw e; const why = (e as HttpError & { details?: { message: string }[] }).details; out.failed.push({ title: p.title, revisionId: p.revisionId!, message: Array.isArray(why) && why.length ? why.map((x) => x.message).join(' ') : e.message }); }
  return out;
}
export { PACKAGE_LIMITS };
