/**
 * Item do pacote → dados do CMS. Usa os MESMOS blocos (texto, exemplo, destaque, imagem) que o editor manual e a tela do aluno já mostram:
 * não existe um segundo renderizador. O que o STUDIUM ainda não mostra vira uma marca que a validação recusa, para ninguém publicar faltando pedaço.
 */
import { mixInteraction, type Interaction } from '../../../shared/interactions';
import type { Scene } from '../../../shared/scene';
import { MAX_OPTIONS, MIN_OPTIONS } from '../../../shared/question-text';
import { UNSUPPORTED_MARK } from '../cms/validate';
import { blockSchemas, type ActivityItem, type AnyBlock, type AssessmentItem, type Block, type LessonItem, type QuestionItem } from './schema';

export interface DraftBlock { kind: 'text' | 'example' | 'callout' | 'image' | 'audio' | 'animation'; body: string; /** caminho da imagem dentro do pacote */ image?: string; alt?: string; /** áudio: título e caminho da gravação (nulo = voz do aparelho) */ title?: string; audio?: string | null; /** animação: a narração aponta caminhos do pacote */ scene?: Scene<string> }
export interface LessonDraft { title: string; summary: string; xpReward: number; blocks: DraftBlock[]; role?: 'activity'; /** atividade: questões, por identificador do pacote */ questionRefs?: string[]; after?: string | null }
export interface ExamDraft { title: string; description: string; durationMinutes: number; questionRefs: string[] }
export interface QuestionDraft { prompt: string; explanation: string; options: string[]; correct: number | null; interaction?: Interaction; difficulty: 'facil' | 'medio' | 'dificil'; source: string; origin: 'authorial' | 'official' | 'adapted'; year: number | null; image: { path: string; alt: string } | null }
const known = (b: AnyBlock): Block | null => { const s = (blockSchemas as Record<string, { safeParse(x: unknown): { success: boolean; data?: unknown } }>)[b.type]; const r = s?.safeParse(b); return r?.success ? (r.data as Block) : null; };
const cell = (s: string) => s.replace(/\\?\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim() || ' ';
const missing = (b: AnyBlock, what: string): string => `${UNSUPPORTED_MARK}${what}, "${b.block_id}"]]`;

/** Títulos do pacote por identificador, para citar atividade e avaliação pelo nome. */
export type Titles = ReadonlyMap<string, string>;
/** Bloco → Markdown. `null` = não vira texto. */
function markdown(b: Block, raw: AnyBlock, titles: Titles = new Map()): string | null {
  switch (b.type) {
    case 'heading': return `${'#'.repeat(Math.max(2, b.data.level))} ${b.data.text.replace(/\s*\n\s*/g, ' ')}`;
    case 'paragraph': case 'rich_text': return b.data.text;
    case 'formula': return `$$\n${b.data.expression.replace(/\n\s*\n/g, '\n')}\n$$`;
    case 'list': return b.data.items.map((x, i) => `${b.data.ordered ? `${i + 1}.` : '-'} ${x.replace(/\n/g, '\n   ')}`).join('\n');
    case 'table': return [b.data.headers, b.data.headers.map(() => '---'), ...b.data.rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
    case 'quote': return `${b.data.text.split('\n').map((l) => `> ${l}`).join('\n')}${b.data.source ? `\n>\n> *${b.data.source.replace(/\s*\n\s*/g, ' ')}*` : ''}`;
    case 'code': return `\`\`\`${b.data.language}\n${b.data.code}\n\`\`\``;
    case 'divider': return '---';
    case 'example': return b.data.title ? `**${b.data.title}**\n\n${b.data.body}` : b.data.body;
    case 'callout': return b.data.title ? `**${b.data.title}**\n\n${b.data.body}` : b.data.body;
    case 'video': return b.data.url ? `**Vídeo:** [${b.data.title.replace(/[[\]]/g, '')}](${b.data.url})` : b.required === false ? '' : missing(raw, 'vídeo enviado como arquivo (use um endereço https)');
    case 'audio': return b.data.url ? `**Áudio:** [${b.data.title.replace(/[[\]]/g, '')}](${b.data.url})${b.data.transcript ? `\n\n${b.data.transcript}` : ''}` : '';
    case 'activity_reference': return `**Pratique depois:** ${titles.get(b.data.activity_id) ?? 'atividade'}, logo após esta aula na trilha.`;
    case 'assessment_reference': return `**Prova do curso:** ${titles.get(b.data.assessment_id) ?? 'avaliação'}, em Simulados.`;
    case 'question_reference': return ''; // a questão aparece no questionário da aula
    default: return null;
  }
}
const LIMIT = 9000;
function draftBlocks(list: AnyBlock[], titles: Titles): DraftBlock[] {
  const blocks: DraftBlock[] = []; const push = (kind: 'text' | 'example' | 'callout', body: string) => { if (!body.trim()) return; const last = blocks[blocks.length - 1]; if (kind === 'text' && last?.kind === 'text' && last.body.length + body.length < LIMIT) last.body += `\n\n${body}`; else blocks.push({ kind, body: body.trim() }); };
  for (const raw of list) { const b = known(raw); if (!b) { if (raw.required !== false) push('text', missing(raw, `bloco do tipo ${raw.type}`)); continue; } if (b.type === 'image') blocks.push({ kind: 'image', body: b.data.caption ?? '', image: b.data.file, alt: b.data.alt });
    else if (b.type === 'animation') blocks.push({ kind: 'animation', body: b.data.description, scene: b.data.animation as Scene<string> }); else if (b.type === 'audio' && !b.data.url) blocks.push({ kind: 'audio', body: b.data.transcript ?? `*Sem transcrição.*`, title: b.data.title, audio: b.data.file ?? null });
    else push(b.type === 'example' ? 'example' : b.type === 'callout' ? 'callout' : 'text', markdown(b, raw, titles) ?? ''); }
  return blocks;
}
export const lessonDraft = (l: LessonItem, titles: Titles = new Map()): LessonDraft => ({ title: l.title, summary: l.description, xpReward: l.xp_reward, blocks: draftBlocks(l.blocks, titles) });
export const activityDraft = (a: ActivityItem, titles: Titles = new Map()): LessonDraft => ({ title: a.title, summary: a.description, xpReward: a.xp_reward, blocks: draftBlocks(a.instructions, titles), role: 'activity', questionRefs: a.question_ids, after: a.lesson_id ?? null });
export const examDraft = (a: AssessmentItem): ExamDraft => ({ title: a.title, description: a.description, durationMinutes: a.duration_minutes, questionRefs: a.question_ids });
const LEVEL = { basic: 'facil', intermediate: 'medio', advanced: 'dificil' } as const;
const joined = (blocks: AnyBlock[], images: { path: string; alt: string }[]): string => blocks.map((raw) => { const b = known(raw); if (!b) return raw.required === false ? '' : missing(raw, `bloco do tipo ${raw.type}`); if (b.type === 'image') { images.push({ path: b.data.file, alt: b.data.alt }); return images.length === 1 ? '[imagem]' : missing(raw, 'segunda imagem'); } return markdown(b, raw) ?? ''; }).filter((x) => x.trim()).join('\n\n');
/** Tipo do pacote → tipo do STUDIUM. Sem gabarito, o campo falta e a validação cobra: ninguém inventa. */
function interactionOf(q: QuestionItem, blanks: string[]): Interaction | undefined {
  const t = (l: { text: string }[]) => l.map((x) => x.text.replace(/\s*\n\s*/g, ' ')); const at = (l: { item_id: string }[], id: string) => l.findIndex((x) => x.item_id === id); let i: object;
  switch (q.question_type) {
    case 'single_choice': return undefined;
    case 'multiple_select': i = { format: 'multiple_select', options: t(q.options), ...(q.answer ? { correct: q.answer.correct_option_ids.map((c) => q.options.findIndex((o) => o.option_id === c)).sort((a, b) => a - b) } : {}) }; break;
    case 'true_false': i = { format: 'true_false', ...(q.answer ? { value: q.answer.value } : {}) }; break;
    case 'numeric': i = { format: 'numeric', ...(q.answer ? { value: q.answer.value, tolerance: q.answer.tolerance, unit: q.answer.unit ?? '' } : {}) }; break;
    case 'short_answer': i = { format: 'short_text', ...(q.answer ? { accepted: q.answer.accepted, caseSensitive: q.answer.case_sensitive } : {}) }; break;
    case 'essay': i = { format: 'open_text', ...(q.answer ? { expected: q.answer.expected, criteria: q.answer.criteria ?? [] } : {}) }; break;
    case 'fill_blank': i = { format: 'fill_blanks', ...(q.answer ? { blanks: blanks.map((id) => q.answer!.blanks.find((x) => x.blank_id === id)?.accepted ?? []) } : {}) }; break;
    case 'matching': i = { format: 'matching', left: t(q.left), right: t(q.right), ...(q.answer ? { pairs: q.left.map((l) => at(q.right, q.answer!.pairs.find((p) => p.left_id === l.item_id)!.right_id)) } : {}) }; break;
    case 'ordering': i = { format: 'ordering', items: t(q.items), ...(q.answer ? { order: q.answer.ordered_ids.map((x) => at(q.items, x)) } : {}) }; break;
  }
  return q.answer ? mixInteraction(i as Interaction, q.content_id) : (i as Interaction); // associação e ordenação nunca chegam na ordem do gabarito
}
export function questionDraft(q: QuestionItem, packageName: string): QuestionDraft {
  const images: { path: string; alt: string }[] = []; const blanks: string[] = []; let prompt = joined(q.statement.blocks, images); if (q.question_type === 'fill_blank') prompt = prompt.replace(/\{\{([A-Za-z0-9._-]+)\}\}/g, (_, id: string) => { if (!blanks.includes(id)) blanks.push(id); return `{{${blanks.indexOf(id) + 1}}}`; });
  const inExplanation: { path: string; alt: string }[] = [{ path: '', alt: '' }]; const single = q.question_type === 'single_choice'; const correct = single && q.answer ? q.options.findIndex((o) => o.option_id === q.answer!.correct_option_ids[0]) : -1; const interaction = interactionOf(q, blanks);
  return { prompt, explanation: q.explanation ? joined(q.explanation.blocks, inExplanation) : '', options: single ? q.options.map((o) => o.text.replace(/\s*\n\s*/g, ' ')) : [], correct: !single ? -1 : correct < 0 ? null : correct, ...(interaction ? { interaction } : {}), difficulty: LEVEL[q.difficulty], source: (q.source ?? packageName).slice(0, 200), origin: q.origin, year: q.year ?? null, image: images[0] ?? null };
}
/** Por que esta questão, válida no formato, ainda não pode ser usada no app. Nulo = pode. */
export function unsupportedQuestion(q: QuestionItem): string | null {
  return q.question_type === 'single_choice' && (q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS) ? `O app aceita ${MIN_OPTIONS} ou ${MAX_OPTIONS} alternativas; esta questão tem ${q.options.length}. Ela fica guardada no pacote.` : null;
}
