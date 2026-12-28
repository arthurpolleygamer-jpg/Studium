/**
 * Formato dos dados de uma revisão e instantâneo do conteúdo vivo. Fonte única: a migração 0008
 * (SQL), o seed e a publicação produzem o MESMO formato (há teste comparando os três).
 */
import { isDeepStrictEqual } from 'node:util';
import type { Db } from '../../db/connection';
import type { Difficulty } from '../../../shared/api';
import type { Interaction } from '../../../shared/interactions';
import type { Scene } from '../../../shared/scene';

export type EntityType = 'lesson' | 'question' | 'exam';

export type BlockKind = 'text' | 'example' | 'callout' | 'image' | 'audio' | 'animation';
export interface AudioData { title: string; /** nulo: a voz do aparelho lê o texto do bloco */ audioId: number | null }
export interface LessonBlock {
  kind: BlockKind;
  /** Markdown (text/example/callout) ou legenda (image). */
  body: string;
  mediaId: number | null;
  /** Só em áudio (AudioData) e animação (Scene). No áudio, `body` é a transcrição; na animação, a descrição em texto. */
  data?: AudioData | Scene;
}
export interface LessonData {
  topicId: number;
  title: string;
  summary: string;
  xpReward: number;
  blocks: LessonBlock[];
  /** Presente só em atividade (lição de prática). */
  role?: 'activity';
  /** Questões de outras lições reaproveitadas, na ordem. Presente só quando há alguma. */
  sharedQuestionIds?: number[];
}
export type Origin = 'authorial' | 'official' | 'adapted';
export interface QuestionData {
  lessonId: number;
  prompt: string;
  explanation: string;
  difficulty: Difficulty;
  source: string;
  options: string[];
  correct: number;
  origin: Origin;
  bankId: number | null;
  year: number | null;
  referenceIds: number[];
  mediaId: number | null;
  /** Presente quando não é múltipla escolha: aí `options` é vazio e `correct`, -1. */
  interaction?: Interaction;
}
export interface ExamData {
  title: string;
  description: string;
  durationMinutes: number;
  /** Questões PUBLICADAS, na ordem de aplicação. */
  questionIds: number[];
}
export type RevisionData = LessonData | QuestionData | ExamData;

export function snapshotLesson(db: Db, id: number): LessonData | null {
  const r = db.prepare('SELECT topic_id, title, summary, xp_reward, role FROM lessons WHERE id = ?').get(id) as
    | { topic_id: number; title: string; summary: string; xp_reward: number; role: string }
    | undefined;
  if (!r) return null;
  const blocks = db
    .prepare('SELECT kind, body, media_id, data FROM lesson_blocks WHERE lesson_id = ? ORDER BY position')
    .all(id) as { kind: BlockKind; body: string; media_id: number | null; data: string | null }[];
  const shared = (db.prepare('SELECT question_id q FROM lesson_shared_questions WHERE lesson_id = ? ORDER BY position').all(id) as { q: number }[]).map((x) => x.q);
  return {
    topicId: r.topic_id, title: r.title, summary: r.summary, xpReward: r.xp_reward,
    blocks: blocks.map((b) => ({ kind: b.kind, body: b.body, mediaId: b.media_id, ...(b.data === null ? {} : { data: JSON.parse(b.data) as AudioData | Scene }) })),
    ...(r.role === 'activity' ? { role: 'activity' as const } : {}), ...(shared.length ? { sharedQuestionIds: shared } : {}),
  };
}

export function snapshotQuestion(db: Db, id: number): QuestionData | null {
  const q = db
    .prepare('SELECT lesson_id, prompt, explanation, difficulty, source, origin, bank_id, year, media_id, interaction FROM questions WHERE id = ?')
    .get(id) as
    | {
        lesson_id: number; prompt: string; explanation: string; difficulty: Difficulty; source: string;
        origin: Origin; bank_id: number | null; year: number | null; media_id: number | null; interaction: string | null;
      }
    | undefined;
  if (!q) return null;
  const opts = db
    .prepare('SELECT position, label, is_correct FROM question_options WHERE question_id = ? ORDER BY position')
    .all(id) as { position: number; label: string; is_correct: number }[];
  return {
    lessonId: q.lesson_id, prompt: q.prompt, explanation: q.explanation, difficulty: q.difficulty, source: q.source,
    options: opts.map((o) => o.label),
    correct: opts.find((o) => o.is_correct === 1)?.position ?? -1,
    origin: q.origin, bankId: q.bank_id, year: q.year,
    referenceIds: (db.prepare('SELECT reference_id FROM question_references WHERE question_id = ? ORDER BY reference_id').all(id) as { reference_id: number }[]).map((r) => r.reference_id),
    mediaId: q.media_id,
    ...(q.interaction === null ? {} : { interaction: JSON.parse(q.interaction) as Interaction }),
  };
}

export function snapshotExam(db: Db, id: number): ExamData | null {
  const e = db.prepare('SELECT title, description, duration_minutes FROM exams WHERE id = ?').get(id) as
    | { title: string; description: string; duration_minutes: number } | undefined;
  if (!e) return null;
  const qs = db.prepare('SELECT question_id FROM exam_questions WHERE exam_id = ? ORDER BY position').all(id) as { question_id: number }[];
  return { title: e.title, description: e.description, durationMinutes: e.duration_minutes, questionIds: qs.map((q) => q.question_id) };
}

export const snapshot = (db: Db, type: EntityType, id: number): RevisionData | null =>
  type === 'lesson' ? snapshotLesson(db, id) : type === 'question' ? snapshotQuestion(db, id) : snapshotExam(db, id);

/**
 * Garante que a entidade viva (ainda sem edição do CMS) tenha sua revisão publicada com os
 * dados atuais. Usada pelo seed. NUNCA chamar para lição travada pelo CMS.
 * Texto mudou = VERSÃO NOVA, como numa publicação: quem já respondeu continua vendo o que respondeu.
 */
export function syncBaseline(db: Db, type: EntityType, id: number): void {
  const now = snapshot(db, type, id); const data = JSON.stringify(now);
  const existing = db
    .prepare("SELECT id, data, published_version v FROM cms_revisions WHERE entity_type = ? AND entity_id = ? AND status = 'published'")
    .get(type, id) as { id: number; data: string; v: number } | undefined;
  if (existing) {
    if (isDeepStrictEqual(JSON.parse(existing.data), JSON.parse(data))) return; // a ordem dos campos não importa
    db.prepare("UPDATE cms_revisions SET status = 'superseded', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(existing.id);
    db.prepare(`UPDATE ${type === 'lesson' ? 'lessons' : type === 'exam' ? 'exams' : 'questions'} SET version = ? WHERE id = ?`).run(existing.v + 1, id);
    db.prepare(`INSERT INTO cms_revisions (entity_type, entity_id, status, data, published_version, published_at) VALUES (?, ?, 'published', ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`).run(type, id, data, existing.v + 1);
  } else {
    db.prepare(
      `INSERT INTO cms_revisions (entity_type, entity_id, status, data, published_version, published_at)
       VALUES (?, ?, 'published', ?, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
    ).run(type, id, data);
  }
}

/**
 * A questão como era numa versão. Nulo quando a versão não foi registrada (respostas de antes da migração 0023) ou não tem cópia:
 * quem chama usa a atual, que é tudo o que se sabe.
 */
export function questionAt(db: Db, id: number, version: number | null): QuestionData | null {
  if (version === null) return null;
  const r = db.prepare("SELECT data FROM cms_revisions WHERE entity_type = 'question' AND entity_id = ? AND published_version = ? AND status IN ('published', 'superseded')").get(id, version) as { data: string } | undefined;
  return r ? (JSON.parse(r.data) as QuestionData) : null;
}
