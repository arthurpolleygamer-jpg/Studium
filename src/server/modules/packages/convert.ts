/**
 * Item do pacote → dados do CMS. Usa os MESMOS blocos (texto, exemplo, destaque, imagem) que o editor manual e a tela do aluno já mostram:
 * não existe um segundo renderizador. O que o STUDIUM ainda não mostra vira uma marca que a validação recusa, para ninguém publicar faltando pedaço.
 */
import { MAX_OPTIONS, MIN_OPTIONS } from '../../../shared/question-text';
import { UNSUPPORTED_MARK } from '../cms/validate';
import { blockSchemas, type AnyBlock, type Block, type LessonItem, type QuestionItem, type SingleChoice } from './schema';

export interface DraftBlock { kind: 'text' | 'example' | 'callout' | 'image'; body: string; /** caminho da imagem dentro do pacote */ image?: string; alt?: string }
export interface LessonDraft { title: string; summary: string; xpReward: number; blocks: DraftBlock[] }
export interface QuestionDraft { prompt: string; explanation: string; options: string[]; correct: number | null; difficulty: 'facil' | 'medio' | 'dificil'; source: string; origin: 'authorial' | 'official' | 'adapted'; year: number | null; image: { path: string; alt: string } | null }
const known = (b: AnyBlock): Block | null => { const s = (blockSchemas as Record<string, { safeParse(x: unknown): { success: boolean; data?: unknown } }>)[b.type]; const r = s?.safeParse(b); return r?.success ? (r.data as Block) : null; };
const cell = (s: string) => s.replace(/\\?\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim() || ' ';
const missing = (b: AnyBlock, what: string): string => `${UNSUPPORTED_MARK}${what}, "${b.block_id}"]]`;

/** Bloco → Markdown. `null` = não vira texto. */
function markdown(b: Block, raw: AnyBlock): string | null {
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
    case 'audio': return b.data.url ? `**Áudio:** [${b.data.title.replace(/[[\]]/g, '')}](${b.data.url})` : b.required === false ? '' : missing(raw, 'áudio enviado como arquivo (use um endereço https)');
    case 'activity_reference': return b.required === false ? '' : missing(raw, 'atividade');
    case 'question_reference': return ''; // a questão aparece no questionário da aula
    default: return null;
  }
}
const LIMIT = 9000;
export function lessonDraft(l: LessonItem): LessonDraft {
  const blocks: DraftBlock[] = []; const push = (kind: 'text' | 'example' | 'callout', body: string) => { if (!body.trim()) return; const last = blocks[blocks.length - 1]; if (kind === 'text' && last?.kind === 'text' && last.body.length + body.length < LIMIT) last.body += `\n\n${body}`; else blocks.push({ kind, body: body.trim() }); };
  for (const raw of l.blocks) { const b = known(raw); if (!b) { if (raw.required !== false) push('text', missing(raw, `bloco do tipo ${raw.type}`)); continue; } if (b.type === 'image') blocks.push({ kind: 'image', body: b.data.caption ?? '', image: b.data.file, alt: b.data.alt }); else push(b.type === 'example' ? 'example' : b.type === 'callout' ? 'callout' : 'text', markdown(b, raw) ?? ''); }
  return { title: l.title, summary: l.description, xpReward: l.xp_reward, blocks };
}
const LEVEL = { basic: 'facil', intermediate: 'medio', advanced: 'dificil' } as const;
const joined = (blocks: AnyBlock[], images: { path: string; alt: string }[]): string => blocks.map((raw) => { const b = known(raw); if (!b) return raw.required === false ? '' : missing(raw, `bloco do tipo ${raw.type}`); if (b.type === 'image') { images.push({ path: b.data.file, alt: b.data.alt }); return images.length === 1 ? '[imagem]' : missing(raw, 'segunda imagem'); } return markdown(b, raw) ?? ''; }).filter((x) => x.trim()).join('\n\n');
export function questionDraft(q: SingleChoice, packageName: string): QuestionDraft {
  const images: { path: string; alt: string }[] = []; const prompt = joined(q.statement.blocks, images); const inExplanation: { path: string; alt: string }[] = [{ path: '', alt: '' }]; const correct = q.answer ? q.options.findIndex((o) => o.option_id === q.answer!.correct_option_ids[0]) : -1;
  return { prompt, explanation: q.explanation ? joined(q.explanation.blocks, inExplanation) : '', options: q.options.map((o) => o.text.replace(/\s*\n\s*/g, ' ')), correct: correct < 0 ? null : correct, difficulty: LEVEL[q.difficulty], source: (q.source ?? packageName).slice(0, 200), origin: q.origin, year: q.year ?? null, image: images[0] ?? null };
}
export const TYPE_NAMES: Record<QuestionItem['question_type'], string> = { single_choice: 'múltipla escolha', multiple_select: 'múltipla seleção', true_false: 'verdadeiro ou falso', short_answer: 'resposta curta', numeric: 'resposta numérica', essay: 'discursiva', matching: 'associação', ordering: 'ordenação', fill_blank: 'lacunas' };
/** Por que esta questão, válida no formato, ainda não pode ser usada no app. Nulo = pode. */
export function unsupportedQuestion(q: QuestionItem): string | null {
  if (q.question_type !== 'single_choice') return `O app ainda não tem atividade de ${TYPE_NAMES[q.question_type]}. A questão fica guardada no pacote.`;
  return q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS ? `O app aceita ${MIN_OPTIONS} ou ${MAX_OPTIONS} alternativas; esta questão tem ${q.options.length}. Ela fica guardada no pacote.` : null;
}
