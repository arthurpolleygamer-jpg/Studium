/**
 * Aviso (nunca erro) sobre as seis etapas pedagógicas da aula (docs/VISAO_E_ROADMAP.md §5).
 * O formato NÃO tem campo de etapa, e não ganha um: as etapas são lidas só pelos TIPOS dos blocos e pelo que o pacote liga à aula.
 * É uma heurística de orientação: etapa pode ser opcional ou espalhada em vários blocos, e o autor manda. Função pura: não altera nada.
 */
import type { AnyBlock } from './schema';

export const STAGES = ['introducao', 'explicacao', 'demonstracao', 'pratica', 'desafio', 'consolidacao'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_NAMES: Record<Stage, string> = { introducao: 'introdução e objetivo', explicacao: 'explicação interativa', demonstracao: 'demonstração e exemplos', pratica: 'prática guiada', desafio: 'desafio', consolidacao: 'consolidação' };

const TEXTUAL = new Set(['heading', 'paragraph', 'rich_text', 'callout']);
const EXPLAINS = new Set(['paragraph', 'rich_text', 'formula', 'animation', 'image', 'video', 'audio', 'table', 'list', 'quote', 'code', 'callout']);
const REFERENCES = new Set(['question_reference', 'activity_reference', 'assessment_reference']);
const CLOSING = new Set(['callout', 'list', 'paragraph', 'rich_text', 'table']);

/** O que o pacote liga à aula por fora dos blocos (atividades e questões com `lesson_id`). */
export interface LessonLinks { activities: number; questions: number; advancedQuestions: number }
export interface StageReport { found: Stage[]; missing: Stage[]; /** blocos de tipo desconhecido: não entram em nenhuma etapa */ unclassified: number }

export function lessonStages(blocks: readonly AnyBlock[], links: LessonLinks = { activities: 0, questions: 0, advancedQuestions: 0 }, known: (type: string) => boolean = () => true): StageReport {
  const found = new Set<Stage>(); const types = blocks.map((b) => b.type);
  const intro = types.length > 0 && TEXTUAL.has(types[0]!); if (intro) found.add('introducao');
  if (types.some((t, i) => EXPLAINS.has(t) && (i > 0 || !intro))) found.add('explicacao');
  if (types.includes('example')) found.add('demonstracao');
  if (types.some((t) => t === 'question_reference' || t === 'activity_reference') || links.activities + links.questions > 0) found.add('pratica');
  if (types.includes('assessment_reference') || links.advancedQuestions > 0) found.add('desafio');
  const lastRef = types.reduce((n, t, i) => (REFERENCES.has(t) ? i : n), -1);
  if (types.some((t, i) => CLOSING.has(t) && i > 0 && (lastRef >= 0 ? i > lastRef : i === types.length - 1))) found.add('consolidacao');
  return { found: STAGES.filter((s) => found.has(s)), missing: STAGES.filter((s) => !found.has(s)), unclassified: types.filter((t) => !known(t)).length };
}

/** Texto do aviso; null quando as seis etapas aparecem. */
export function stagesAdvice(r: StageReport): string | null {
  if (!r.missing.length) return null;
  const extra = r.unclassified ? ` ${r.unclassified} bloco(s) de tipo desconhecido não foram classificados.` : '';
  return `Etapas da aula não reconhecidas pelos tipos dos blocos: ${r.missing.map((s) => STAGE_NAMES[s]).join(', ')}. É só uma orientação: a etapa pode ser opcional ou estar espalhada em outros blocos, e nada foi alterado nem bloqueado.${extra}`;
}
