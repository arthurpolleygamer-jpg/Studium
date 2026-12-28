import type { AttemptQuestion } from '../../../shared/api';
import { describeResponse, describeSolution, publicView, showBlanks, type Interaction, type InteractionResponse } from '../../../shared/interactions';
import type { Db } from '../../db/connection';
import { questionAt, snapshotQuestion, type QuestionData } from '../cms/data';

export const imageOf = (mediaId: number | null, alt: string | null) => (mediaId === null ? null : { url: `/api/media/${mediaId}`, alt: alt ?? '' });

const imageAt = (db: Db, mediaId: number | null) => imageOf(mediaId, mediaId === null ? null : (db.prepare('SELECT alt FROM media WHERE id = ?').get(mediaId) as { alt: string } | undefined)?.alt ?? '');

/** Texto, gabarito e explicação da versão que a pessoa respondeu. É o que qualquer tela de resultado deve mostrar: editar a questão não muda o passado. */
export function answeredQuestion(db: Db, id: number, version: number | null): { data: QuestionData; image: ReturnType<typeof imageOf>; label(position: number | null): string | null; /** resposta de qualquer tipo, em texto */ said(response: string | null): string | null; right: string } {
  const data = questionAt(db, id, version) ?? snapshotQuestion(db, id)!;
  const label = (p: number | null) => (p === null ? null : (data.options[p] ?? '(alternativa removida)'));
  return { data, image: imageAt(db, data.mediaId), label, right: data.interaction ? describeSolution(data.interaction) : (label(data.correct) ?? ''),
    said: (r) => { if (r === null) return null; const v = JSON.parse(r) as { position?: number }; return data.interaction ? (describeResponse(data.interaction, v as InteractionResponse) ?? '(resposta de outra versão da questão)') : label(v.position ?? null); } };
}

/**
 * Questões como o ESTUDANTE pode vê-las antes de responder. Único lugar que monta isso (lição, revisão e simulado):
 * nunca devolve gabarito nem explicação (`publicView`). Devolve na ordem de `ids`; ids não publicados ficam de fora.
 * `versions`: mostra a questão como era naquela versão (prova já começada, resposta já dada).
 */
export function questionViews(db: Db, ids: readonly number[], versions: ReadonlyMap<number, number | null> = new Map()): AttemptQuestion[] {
  if (ids.length === 0) return [];
  const marks = ids.map(() => '?').join(',');
  const qs = new Map((db.prepare(`SELECT q.id, q.position, q.prompt, q.difficulty, q.ai_assisted, q.media_id, m.alt, q.interaction FROM questions q LEFT JOIN media m ON m.id = q.media_id WHERE q.id IN (${marks}) AND q.status = 'published'`)
    .all(...ids) as { id: number; position: number; prompt: string; difficulty: AttemptQuestion['difficulty']; ai_assisted: number; media_id: number | null; alt: string | null; interaction: string | null }[]).map((q) => [q.id, q]));
  const extra = (prompt: string, i: Interaction | undefined) => (i ? { prompt: showBlanks(prompt), interaction: publicView(i) } : { prompt });
  const opts = new Map<number, AttemptQuestion['options']>();
  for (const o of db.prepare(`SELECT question_id, position, label FROM question_options WHERE question_id IN (${marks}) ORDER BY question_id, position`).all(...ids) as { question_id: number; position: number; label: string }[]) {
    const list = opts.get(o.question_id) ?? []; list.push({ position: o.position, label: o.label }); opts.set(o.question_id, list);
  }
  return ids.flatMap((id) => { const q = qs.get(id); if (!q) return []; const past = questionAt(db, id, versions.get(id) ?? null);
    if (past) return [{ id: q.id, position: q.position, ...extra(past.prompt, past.interaction), difficulty: past.difficulty, aiAssisted: q.ai_assisted === 1, image: imageAt(db, past.mediaId), options: past.options.map((label, position) => ({ position, label })) }];
    return [{ id: q.id, position: q.position, ...extra(q.prompt, q.interaction === null ? undefined : (JSON.parse(q.interaction) as Interaction)), difficulty: q.difficulty, aiAssisted: q.ai_assisted === 1, image: imageOf(q.media_id, q.alt), options: opts.get(id) ?? [] }]; });
}
