/**
 * Fluxo editorial por revisões (publicação por projeção).
 *
 *   draft ──submit──▶ in_review ──approve──▶ approved ──publish──▶ published (projeta nas tabelas vivas)
 *     ▲                  │                       │
 *     └──────return──────┴───────return──────────┘        draft ──discard──▶ discarded
 *
 * Regras: quem aprova nunca é quem editou por último; só rascunho é editável; validação roda ao
 * enviar e de novo ao publicar; publicar é transacional e trava a lição contra o seed.
 */
import { randomUUID } from 'node:crypto';
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict, forbidden, notFound } from '../../http/errors';
import { placeLessonIn } from '../curriculum/paths';
import { linkPackageContent, packageLessonPending, packageQuestions, placeAfterLesson } from '../packages/link';
import type { Role } from '../../../shared/api';
import { recordAudit } from '../admin/audit';
import { can, type Permission } from '../admin/permissions';
import type { Scene } from '../../../shared/scene';
import { snapshot, type AudioData, type LessonBlock, type EntityType, type ExamData, type LessonData, type QuestionData, type RevisionData } from './data';
import { LEGAL_PATTERN, legalProblems } from './legal';
import { assertInScope, isScoped, subjectOfData, subjectOfEntity, assignedSubjects } from './scope';
import { validateExamData, validateLessonData, validateQuestionData } from './validate';

export type RevisionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'superseded' | 'discarded';
export interface Actor { id: number; role: Role }

export interface Revision {
  id: number;
  entityType: EntityType;
  entityId: number | null;
  status: RevisionStatus;
  data: RevisionData;
  note: string | null;
  reviewNote: string | null;
  authorId: number | null;
  reviewerId: number | null;
  publisherId: number | null;
  publishedVersion: number | null;
  createdAt: string;
  updatedAt: string;
  /** Rascunho gerado (ou iniciado) por IA: exige confirmação de leitura ao aprovar. */
  aiAssisted: boolean;
  /** Veio de pacote e usa questões do mesmo pacote: quantas são e quantas ainda não estão no ar. */
  packageQuestions?: { total: number; missing: number };
}

interface Row {
  id: number; entity_type: EntityType; entity_id: number | null; status: RevisionStatus; data: string;
  note: string | null; review_note: string | null; author_id: number | null; reviewer_id: number | null;
  publisher_id: number | null; published_version: number | null; created_at: string; updated_at: string;
  ai_job_id: number | null; external_ai: number;
}
const toRevision = (r: Row): Revision => ({
  id: r.id, entityType: r.entity_type, entityId: r.entity_id, status: r.status,
  data: JSON.parse(r.data) as RevisionData, note: r.note, reviewNote: r.review_note,
  authorId: r.author_id, reviewerId: r.reviewer_id, publisherId: r.publisher_id,
  publishedVersion: r.published_version, createdAt: r.created_at, updatedAt: r.updated_at, aiAssisted: r.ai_job_id !== null || r.external_ai === 1,
});

const need = (actor: Actor, perm: Permission): void => {
  if (!can(actor.role, perm)) throw forbidden('Você não tem permissão para esta ação.');
};

function load(db: Db, id: number): Row {
  const r = db.prepare('SELECT * FROM cms_revisions WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw notFound('Revisão não encontrada.');
  return { ...r };
}
const wrongState = (from: string, action: string) =>
  conflict('invalid_transition', `Não é possível ${action} uma revisão em "${from}".`);

/** `lessonPending`: a aula da questão veio no mesmo pacote e ainda não foi publicada. A questão pode ser revisada; publicar continua exigindo a aula no ar. */
function validate(db: Db, type: EntityType, input: unknown, lessonPending = false, /** a atividade ou avaliação espera questões do mesmo pacote */ questionsPending = false): RevisionData {
  const data = lessonPending ? { ...(input as object), lessonId: 1 } : questionsPending && type === 'exam' ? { ...(input as object), questionIds: [1] } : input;
  const v = type === 'lesson' ? validateLessonData(data) : type === 'question' ? validateQuestionData(data) : validateExamData(data);
  if (!v.ok) throw new HttpError(422, 'validation_failed', 'O conteúdo não atende às regras de publicação.', v.problems);
  const problems: { field: string; message: string }[] = [];
  if (type === 'lesson') {
    const d = v.data as LessonData;
    if (!db.prepare('SELECT 1 FROM topics WHERE id = ?').get(d.topicId)) problems.push({ field: 'topicId', message: 'Tópico inexistente.' });
    d.blocks.forEach((b, i) => {
      if (b.mediaId !== null && !db.prepare('SELECT 1 FROM media WHERE id = ?').get(b.mediaId)) {
        problems.push({ field: `blocks.${i}.mediaId`, message: 'Imagem inexistente.' });
      }
      for (const a of audioIds(b)) if (!db.prepare('SELECT 1 FROM audio_files WHERE id = ?').get(a)) problems.push({ field: `blocks.${i}.data`, message: 'Áudio inexistente.' });
    });
    for (const q of d.sharedQuestionIds ?? []) if (!db.prepare('SELECT 1 FROM questions WHERE id = ?').get(q)) problems.push({ field: 'sharedQuestionIds', message: `Questão ${q} inexistente.` });
  } else if (type === 'exam') {
    // Só questões publicadas, de lição publicada e com direitos em dia (o banco pode ter mudado desde que a questão entrou no ar).
    if (!questionsPending) (v.data as ExamData).questionIds.forEach((qid, i) => {
      const q = db.prepare(`SELECT json_extract(q.interaction, '$.format') fmt, q.status qs, l.status ls, q.origin, b.rights_status rights
                              FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN question_banks b ON b.id = q.bank_id WHERE q.id = ?`)
        .get(qid) as { fmt: string | null; qs: string; ls: string; origin: string; rights: string | null } | undefined;
      const f = `questionIds.${i}`;
      if (!q) problems.push({ field: f, message: `Questão ${qid} inexistente.` });
      else if (q.qs !== 'published' || q.ls !== 'published') problems.push({ field: f, message: `Questão ${qid} não está publicada (arquivada ou em lição arquivada).` });
      else if (q.origin !== 'authorial' && !['cleared', 'licensed'].includes(q.rights ?? '')) problems.push({ field: f, message: `Questão ${qid}: os direitos de uso do banco de origem não estão liberados.` });
      else if (q.fmt === 'open_text') problems.push({ field: f, message: `Questão ${qid} é discursiva: não há quem corrija numa prova com nota automática. Use-a em aula ou atividade.` });
    });
  } else {
    const d = v.data as QuestionData;
    if (!lessonPending && !db.prepare('SELECT 1 FROM lessons WHERE id = ?').get(d.lessonId)) problems.push({ field: 'lessonId', message: 'Lição inexistente.' });
    const bank = d.bankId === null ? undefined : (db.prepare('SELECT kind, rights_status FROM question_banks WHERE id = ?').get(d.bankId) as { kind: string; rights_status: string } | undefined);
    if (d.mediaId !== null && !db.prepare('SELECT 1 FROM media WHERE id = ?').get(d.mediaId)) problems.push({ field: 'mediaId', message: 'Imagem inexistente.' });
    if (d.bankId !== null && !bank) problems.push({ field: 'bankId', message: 'Banco inexistente.' });
    if (bank) {
      if (d.origin === 'authorial' && bank.kind !== 'authorial') problems.push({ field: 'bankId', message: 'Questão autoral só pode vir de banco autoral.' });
      // Prova oficial/adaptada: direitos precisam ter sido resolvidos por uma pessoa.
      if (d.origin !== 'authorial' && !['cleared', 'licensed'].includes(bank.rights_status)) {
        problems.push({ field: 'bankId', message: 'Os direitos de uso deste banco ainda não foram liberados; questão oficial não pode ser publicada.' });
      }
    }
    let usableLaw = 0;
    for (const rid of d.referenceIds) {
      const ref = db.prepare('SELECT kind, verified_at, legal_key, legal_status, consolidated_at FROM content_references WHERE id = ?').get(rid) as { kind: string; verified_at: string | null; legal_key: string | null; legal_status: string | null; consolidated_at: string | null } | undefined;
      if (!ref) problems.push({ field: 'referenceIds', message: `Referência ${rid} inexistente.` });
      else if (ref.kind === 'law') {
        // Legislação: vigência declarada, texto datado e verificação recente. Nunca presumimos que a lei segue em vigor.
        const lp = legalProblems(ref as Parameters<typeof legalProblems>[0], new Date());
        if (lp.length) problems.push({ field: 'referenceIds', message: `Fonte legal ${rid} não pode sustentar conteúdo publicado: ${lp.join('; ')}.` });
        else usableLaw++;
      } else if (ref.verified_at === null) problems.push({ field: 'referenceIds', message: `Referência ${rid} ainda não foi verificada por uma pessoa.` });
    }
    if (usableLaw === 0 && LEGAL_PATTERN.test([d.prompt, d.explanation, ...d.options, ...(d.interaction ? [JSON.stringify(d.interaction)] : [])].join(' '))) {
      problems.push({ field: 'referenceIds', message: 'Este texto cita legislação: vincule uma fonte legal vigente e verificada (norma, data do texto consolidado).' });
    }
  }
  if (problems.length) throw new HttpError(422, 'validation_failed', 'O conteúdo não atende às regras de publicação.', problems);
  return v.data;
}

/** Rascunhos aceitam dados incompletos; só a forma básica (objeto) é exigida aqui. */
function asObject(data: unknown): Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new HttpError(400, 'invalid_data', 'Os dados da revisão devem ser um objeto.');
  }
  if (JSON.stringify(data).length > 600_000) throw new HttpError(413, 'too_large', 'Conteúdo grande demais.');
  return data as Record<string, unknown>;
}

/** Disciplina da revisão: pela entidade viva (se houver) e pelo alvo declarado nos dados. */
function subjectOfRevision(db: Db, r: Row): number | null {
  return subjectOfData(db, r.entity_type, JSON.parse(r.data) as Record<string, unknown>)
    ?? (r.entity_id === null ? null : subjectOfEntity(db, r.entity_type, r.entity_id));
}

const now = () => new Date().toISOString();

/** Cria um rascunho. entityId = null cria conteúdo novo; senão parte de uma entidade existente. */
export function createDraft(
  db: Db, actor: Actor,
  input: { entityType: EntityType; entityId: number | null; data?: unknown; note?: string; /** só o pipeline de IA informa */ aiJobId?: number; /** só a importação de pacotes informa */ externalAi?: boolean },
): Revision {
  return transaction(db, () => createDraftIn(db, actor, input));
}
/** O mesmo, para quem JÁ está numa transação (o rascunho e o que depende dele entram juntos ou não entram). */
export function createDraftIn(
  db: Db, actor: Actor,
  input: { entityType: EntityType; entityId: number | null; data?: unknown; note?: string; /** só o pipeline de IA informa */ aiJobId?: number; /** só a importação de pacotes informa */ externalAi?: boolean },
): Revision {
  need(actor, 'content:draft');
  let data: Record<string, unknown>;
  if (input.entityId !== null) {
    const live = snapshot(db, input.entityType, input.entityId);
    if (!live) throw notFound('Conteúdo não encontrado.');
    data = { ...(live as object), ...(input.data === undefined ? {} : asObject(input.data)) };
    assertInScope(db, actor, [subjectOfEntity(db, input.entityType, input.entityId), subjectOfData(db, input.entityType, data)]);
  } else {
    data = input.data === undefined ? {} : asObject(input.data);
    assertInScope(db, actor, [subjectOfData(db, input.entityType, data)]);
  }
  let id: number;
  try {
    id = Number(db.prepare(
      'INSERT INTO cms_revisions (entity_type, entity_id, status, data, note, author_id, ai_job_id, external_ai) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(input.entityType, input.entityId, 'draft', JSON.stringify(data), input.note ?? null, actor.id, input.aiJobId ?? null, input.externalAi ? 1 : 0).lastInsertRowid);
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/.test(e.message)) {
      throw conflict('revision_open', 'Já existe uma revisão em aberto para este conteúdo.');
    }
    throw e;
  }
  recordAudit(db, { actor, action: 'content.draft_create', targetType: `cms_${input.entityType}`, targetId: id });
  return toRevision(load(db, id));
}

/** Edita um rascunho (só rascunho). O último a editar vira o autor: quem edita não pode aprovar. */
export function updateDraft(db: Db, actor: Actor, id: number, data: unknown, note?: string): Revision {
  need(actor, 'content:draft');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'draft') throw wrongState(r.status, 'editar');
    const obj = asObject(data);
    assertInScope(db, actor, [subjectOfRevision(db, r), subjectOfData(db, r.entity_type, obj)]);
    db.prepare('UPDATE cms_revisions SET data = ?, note = COALESCE(?, note), author_id = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(obj), note ?? null, actor.id, now(), id);
    recordAudit(db, { actor, action: 'content.draft_update', targetType: `cms_${r.entity_type}`, targetId: id });
    return toRevision(load(db, id));
  });
}

/** Áudios citados num bloco: o do bloco de áudio ou os das etapas da animação. */
const audioIds = (b: LessonBlock): number[] => (b.kind === 'audio' ? [(b.data as AudioData).audioId ?? 0] : b.kind === 'animation' ? (b.data as Scene).steps.map((s) => s.audio ?? 0) : []).filter((x) => x > 0);
const lessonPending = (db: Db, r: Row): boolean => r.entity_type === 'question' && (JSON.parse(r.data) as { lessonId?: number }).lessonId == null && packageLessonPending(db, r.id);

export function submit(db: Db, actor: Actor, id: number): Revision {
  need(actor, 'content:submit');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'draft') throw wrongState(r.status, 'enviar para revisão');
    assertInScope(db, actor, [subjectOfRevision(db, r)]);
    validate(db, r.entity_type, JSON.parse(r.data), lessonPending(db, r), packageQuestions(db, r.id) !== null);
    db.prepare("UPDATE cms_revisions SET status = 'in_review', submitted_at = ?, updated_at = ?, review_note = NULL WHERE id = ?").run(now(), now(), id);
    recordAudit(db, { actor, action: 'content.submit', targetType: `cms_${r.entity_type}`, targetId: id });
    return toRevision(load(db, id));
  });
}

/** Conteúdo escrito por provedor de teste nunca segue adiante: seria texto de marcação aparecendo para estudantes. */
function assertNotSandboxAi(db: Db, r: Row): void {
  if (r.ai_job_id === null) return;
  const j = db.prepare('SELECT sandbox FROM ai_jobs WHERE id = ?').get(r.ai_job_id) as { sandbox: number } | undefined;
  if (j?.sandbox === 1) throw conflict('sandbox_ai_content', 'Este rascunho foi gerado por um provedor de IA de teste e não pode ser aprovado nem publicado.');
}

export function approve(db: Db, actor: Actor, id: number, opts: { confirmAiReview?: boolean } = {}): Revision {
  need(actor, 'content:review');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'in_review') throw wrongState(r.status, 'aprovar');
    if (r.author_id === actor.id) throw forbidden('Você não pode aprovar o conteúdo que editou.');
    assertNotSandboxAi(db, r);
    if ((r.ai_job_id !== null || r.external_ai === 1) && opts.confirmAiReview !== true) throw new HttpError(422, 'ai_review_confirmation_required', 'Este conteúdo foi gerado por IA, ou veio de fora sem dizer como foi escrito: confirme que você leu e conferiu tudo antes de aprovar.');
    db.prepare("UPDATE cms_revisions SET status = 'approved', reviewer_id = ?, reviewed_at = ?, updated_at = ? WHERE id = ?").run(actor.id, now(), now(), id);
    recordAudit(db, { actor, action: 'content.approve', targetType: `cms_${r.entity_type}`, targetId: id, ...(r.ai_job_id !== null || r.external_ai === 1 ? { detail: { aiReviewConfirmed: true } } : {}) });
    return toRevision(load(db, id));
  });
}

/** Devolve ao rascunho (de "em revisão" ou "aprovado"), com motivo obrigatório. */
export function returnToDraft(db: Db, actor: Actor, id: number, reason: string): Revision {
  need(actor, 'content:review');
  const why = reason.trim();
  if (!why) throw new HttpError(400, 'reason_required', 'Informe o motivo da devolução.');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'in_review' && r.status !== 'approved') throw wrongState(r.status, 'devolver');
    db.prepare("UPDATE cms_revisions SET status = 'draft', reviewer_id = NULL, reviewed_at = NULL, review_note = ?, updated_at = ? WHERE id = ?").run(why.slice(0, 1000), now(), id);
    recordAudit(db, { actor, action: 'content.return', targetType: `cms_${r.entity_type}`, targetId: id });
    return toRevision(load(db, id));
  });
}

export function discard(db: Db, actor: Actor, id: number): Revision {
  need(actor, 'content:draft');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'draft') throw wrongState(r.status, 'descartar');
    // Rascunho alheio só pode ser descartado por quem publica (admin+).
    if (r.author_id !== actor.id && !can(actor.role, 'content:publish')) throw forbidden('Só o autor ou um administrador descarta este rascunho.');
    db.prepare("UPDATE cms_revisions SET status = 'discarded', updated_at = ? WHERE id = ?").run(now(), id);
    recordAudit(db, { actor, action: 'content.discard', targetType: `cms_${r.entity_type}`, targetId: id });
    return toRevision(load(db, id));
  });
}

const slugify = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'licao';

const lockLesson = (db: Db, lessonId: number) => db.prepare('UPDATE lessons SET cms_locked = 1 WHERE id = ?').run(lessonId);

function writeBlocks(db: Db, lessonId: number, d: LessonData): void {
  db.prepare('DELETE FROM lesson_blocks WHERE lesson_id = ?').run(lessonId);
  const ins = db.prepare('INSERT INTO lesson_blocks (lesson_id, position, kind, body, media_id, data) VALUES (?, ?, ?, ?, ?, ?)');
  d.blocks.forEach((b, i) => ins.run(lessonId, i, b.kind, b.body, b.mediaId, b.data === undefined ? null : JSON.stringify(b.data)));
  db.prepare('DELETE FROM lesson_audio WHERE lesson_id = ?').run(lessonId); for (const a of new Set(d.blocks.flatMap(audioIds))) db.prepare('INSERT INTO lesson_audio (lesson_id, audio_id) VALUES (?, ?)').run(lessonId, a);
  db.prepare('UPDATE lessons SET role = ? WHERE id = ?').run(d.role ?? 'lesson', lessonId);
  db.prepare('DELETE FROM lesson_shared_questions WHERE lesson_id = ?').run(lessonId); (d.sharedQuestionIds ?? []).forEach((q, i) => db.prepare('INSERT INTO lesson_shared_questions (lesson_id, question_id, position) VALUES (?, ?, ?)').run(lessonId, q, i));
}

function writeQuestionMeta(db: Db, questionId: number, d: QuestionData): void {
  db.prepare('UPDATE questions SET origin = ?, bank_id = ?, year = ?, media_id = ?, interaction = ? WHERE id = ?').run(d.origin, d.bankId, d.year, d.mediaId, d.interaction ? JSON.stringify(d.interaction) : null, questionId);
  db.prepare('DELETE FROM question_references WHERE question_id = ?').run(questionId);
  const ins = db.prepare('INSERT INTO question_references (question_id, reference_id) VALUES (?, ?)');
  for (const rid of d.referenceIds) ins.run(questionId, rid);
}

function projectLesson(db: Db, actor: Actor, entityId: number | null, d: LessonData): { id: number; version: number } {
  if (entityId === null) {
    let slug = slugify(d.title);
    for (let n = 2; db.prepare('SELECT 1 FROM lessons WHERE topic_id = ? AND slug = ?').get(d.topicId, slug); n++) {
      slug = `${slugify(d.title)}-${n}`;
    }
    const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM lessons WHERE topic_id = ?').get(d.topicId) as { p: number }).p;
    const id = Number(db.prepare(
      'INSERT INTO lessons (topic_id, slug, title, summary, position, xp_reward, cms_locked) VALUES (?, ?, ?, ?, ?, ?, 1)',
    ).run(d.topicId, slug, d.title, d.summary, pos, d.xpReward).lastInsertRowid);
    writeBlocks(db, id, d);
    placeLessonIn(db, id, actor);
    return { id, version: 1 };
  }
  const cur = db.prepare('SELECT topic_id, version FROM lessons WHERE id = ?').get(entityId) as { topic_id: number; version: number } | undefined;
  if (!cur) throw notFound('Lição não encontrada.');
  if (cur.topic_id !== d.topicId) {
    // Mover lição de tópico exigiria reordenar trilhas e progresso: fora do escopo (12.3).
    throw new HttpError(422, 'validation_failed', 'Mover a lição para outro tópico ainda não é suportado.', [{ field: 'topicId', message: 'Não pode mudar.' }]);
  }
  db.prepare('UPDATE lessons SET title = ?, summary = ?, xp_reward = ?, version = version + 1, cms_locked = 1 WHERE id = ?')
    .run(d.title, d.summary, d.xpReward, entityId);
  writeBlocks(db, entityId, d);
  return { id: entityId, version: cur.version + 1 };
}

function writeOptions(db: Db, questionId: number, d: QuestionData): void {
  db.prepare('UPDATE question_options SET is_correct = 0 WHERE question_id = ?').run(questionId);
  db.prepare('DELETE FROM question_options WHERE question_id = ? AND position >= ?').run(questionId, d.options.length);
  const up = db.prepare(
    `INSERT INTO question_options (question_id, position, label, is_correct) VALUES (?, ?, ?, ?)
     ON CONFLICT(question_id, position) DO UPDATE SET label = excluded.label, is_correct = excluded.is_correct`,
  );
  d.options.forEach((label, i) => up.run(questionId, i, label, i === d.correct ? 1 : 0));
}

function projectQuestion(db: Db, entityId: number | null, d: QuestionData): { id: number; version: number } {
  const nextPos = () => (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM questions WHERE lesson_id = ?').get(d.lessonId) as { p: number }).p;
  if (entityId === null) {
    const id = Number(db.prepare(
      'INSERT INTO questions (key, lesson_id, position, prompt, explanation, difficulty, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(`cms.${randomUUID().slice(0, 12)}`, d.lessonId, nextPos(), d.prompt, d.explanation, d.difficulty, d.source).lastInsertRowid);
    writeOptions(db, id, d);
    writeQuestionMeta(db, id, d);
    lockLesson(db, d.lessonId);
    return { id, version: 1 };
  }
  const cur = db.prepare('SELECT lesson_id, version FROM questions WHERE id = ?').get(entityId) as { lesson_id: number; version: number } | undefined;
  if (!cur) throw notFound('Questão não encontrada.');
  const moved = cur.lesson_id !== d.lessonId;
  db.prepare(
    'UPDATE questions SET lesson_id = ?, position = ?, prompt = ?, explanation = ?, difficulty = ?, source = ?, version = version + 1 WHERE id = ?',
  ).run(d.lessonId, moved ? nextPos() : (db.prepare('SELECT position FROM questions WHERE id = ?').get(entityId) as { position: number }).position,
    d.prompt, d.explanation, d.difficulty, d.source, entityId);
  writeOptions(db, entityId, d);
  writeQuestionMeta(db, entityId, d);
  lockLesson(db, d.lessonId);
  if (moved) lockLesson(db, cur.lesson_id);
  return { id: entityId, version: cur.version + 1 };
}

function projectExam(db: Db, entityId: number | null, d: ExamData): { id: number; version: number } {
  let id: number; let version: number;
  if (entityId === null) {
    id = Number(db.prepare('INSERT INTO exams (title, description, duration_minutes) VALUES (?, ?, ?)').run(d.title, d.description, d.durationMinutes).lastInsertRowid);
    version = 1;
  } else {
    const cur = db.prepare('SELECT version FROM exams WHERE id = ?').get(entityId) as { version: number } | undefined;
    if (!cur) throw notFound('Simulado não encontrado.');
    db.prepare('UPDATE exams SET title = ?, description = ?, duration_minutes = ?, version = version + 1 WHERE id = ?').run(d.title, d.description, d.durationMinutes, entityId);
    db.prepare('DELETE FROM exam_questions WHERE exam_id = ?').run(entityId);
    id = entityId; version = cur.version + 1;
  }
  const ins = db.prepare('INSERT INTO exam_questions (exam_id, position, question_id) VALUES (?, ?, ?)');
  d.questionIds.forEach((qid, i) => ins.run(id, i, qid));
  return { id, version };
}

/** Publica uma revisão aprovada: valida de novo, projeta nas tabelas vivas e arquiva a versão anterior. */
export function publish(db: Db, actor: Actor, id: number): Revision {
  need(actor, 'content:publish');
  return transaction(db, () => {
    const r = load(db, id);
    if (r.status !== 'approved') throw wrongState(r.status, 'publicar');
    assertNotSandboxAi(db, r);
    if (lessonPending(db, r)) throw conflict('lesson_not_published', 'Publique primeiro a aula desta questão, que veio no mesmo pacote.');
    const wait = packageQuestions(db, r.id); if (wait?.missing.length) throw conflict('questions_not_published', `Publique primeiro as questões que vieram no mesmo pacote (faltam ${wait.missing.length}).`);
    const data = validate(db, r.entity_type, { ...JSON.parse(r.data), ...wait?.patch });
    const live = r.entity_type === 'lesson'
      ? projectLesson(db, actor, r.entity_id, data as LessonData)
      : r.entity_type === 'exam'
        ? projectExam(db, r.entity_id, data as ExamData)
        : projectQuestion(db, r.entity_id, data as QuestionData);
    if (r.entity_type === 'question' && (r.ai_job_id !== null || r.external_ai === 1)) db.prepare('UPDATE questions SET ai_assisted = 1 WHERE id = ?').run(live.id); // a marca nunca é removida
    if (r.entity_id !== null) {
      db.prepare("UPDATE cms_revisions SET status = 'superseded', updated_at = ? WHERE entity_type = ? AND entity_id = ? AND status = 'published'")
        .run(now(), r.entity_type, r.entity_id);
    }
    db.prepare(
      "UPDATE cms_revisions SET status = 'published', entity_id = ?, data = ?, publisher_id = ?, published_version = ?, published_at = ?, updated_at = ? WHERE id = ?",
    ).run(live.id, JSON.stringify(data), actor.id, live.version, now(), now(), id);
    linkPackageContent(db, id, r.entity_type, live.id, wait?.patch); if (r.entity_type === 'lesson' && r.entity_id === null) placeAfterLesson(db, id, live.id);
    recordAudit(db, { actor, action: 'content.publish', targetType: `cms_${r.entity_type}`, targetId: id, detail: { entityId: live.id, version: live.version } });
    return toRevision(load(db, id));
  });
}

/** Tira do aluno (arquivar) ou devolve (restaurar). Não apaga: há progresso apontando para o conteúdo. */
export function setLiveStatus(db: Db, actor: Actor, type: EntityType, entityId: number, status: 'published' | 'archived'): void {
  need(actor, 'content:publish');
  transaction(db, () => {
    const table = type === 'lesson' ? 'lessons' : type === 'exam' ? 'exams' : 'questions';
    const row = db.prepare(`SELECT id${type === 'question' ? ', lesson_id' : ''} FROM ${table} WHERE id = ?`).get(entityId) as { id: number; lesson_id?: number } | undefined;
    if (!row) throw notFound('Conteúdo não encontrado.');
    if (type === 'exam' && status === 'published') {
      const broken = (db.prepare(`SELECT COUNT(*) n FROM exam_questions eq JOIN questions q ON q.id = eq.question_id JOIN lessons l ON l.id = q.lesson_id
                                    WHERE eq.exam_id = ? AND (q.status <> 'published' OR l.status <> 'published')`).get(entityId) as { n: number }).n;
      if (broken > 0) throw conflict('exam_has_unpublished_questions', `Não dá para restaurar: ${broken} questão(ões) deste simulado não estão mais publicadas. Edite o simulado antes.`);
    }
    db.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).run(status, entityId);
    if (type !== 'exam') lockLesson(db, type === 'lesson' ? entityId : (row.lesson_id as number));
    recordAudit(db, { actor, action: status === 'archived' ? 'content.archive' : 'content.restore', targetType: type, targetId: entityId });
  });
}

export function getRevision(db: Db, id: number, actor?: Actor): Revision {
  const r = load(db, id);
  if (actor) {
    need(actor, 'content:read');
    // 404 (e não 403) para não revelar que a revisão existe em outra disciplina.
    if (isScoped(actor) && !assignedSubjects(db, actor.id).includes(subjectOfRevision(db, r) ?? -1)) throw notFound('Revisão não encontrada.');
  }
  const q = r.entity_type === 'question' ? null : packageQuestions(db, id); return { ...toRevision(r), ...(q ? { packageQuestions: { total: q.missing.length + Object.values(q.patch).reduce((n, l) => n + l.length, 0), missing: q.missing.length } } : {}) };
}

export function listRevisions(
  db: Db, actor: Actor, opts: { status?: RevisionStatus; entityType?: EntityType; entityId?: number; limit: number; offset: number },
): Revision[] {
  need(actor, 'content:read');
  const where: string[] = []; const args: (string | number)[] = [];
  if (isScoped(actor)) {
    const mine = assignedSubjects(db, actor.id);
    const ph = mine.map(() => '?').join(',');
    where.push(`(
      (entity_type = 'lesson' AND (SELECT subject_id FROM topics WHERE id = json_extract(data, '$.topicId')) IN (${ph}))
      OR (entity_type = 'question' AND (SELECT t.subject_id FROM lessons l JOIN topics t ON t.id = l.topic_id WHERE l.id = json_extract(data, '$.lessonId')) IN (${ph})))`);
    args.push(...mine, ...mine);
  }
  if (opts.status) { where.push('status = ?'); args.push(opts.status); }
  if (opts.entityType) { where.push('entity_type = ?'); args.push(opts.entityType); }
  if (opts.entityId !== undefined) { where.push('entity_id = ?'); args.push(opts.entityId); }
  const rows = db.prepare(`SELECT * FROM cms_revisions ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...args, opts.limit, opts.offset) as unknown as Row[];
  return rows.map(toRevision);
}
