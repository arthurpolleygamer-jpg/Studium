/**
 * Regras de publicação (puras). Rodam ao enviar para revisão E ao publicar.
 * 4 ou 5 alternativas (o ENEM usa 5): cada resposta guarda quantas havia, e o domínio desconta o chute certo (ver docs/pedagogia.md).
 */
import { z } from 'zod';
import { MAX_OPTIONS, MIN_OPTIONS, countImageMarks } from '../../../shared/question-text';
import type { Interaction } from '../../../shared/interactions';
import type { ExamData, LessonData, QuestionData } from './data';
import type { Scene } from '../../../shared/scene';
import { DANGEROUS, type Problem } from './safety';
import { sceneProblems, sceneSchema } from './scene';

export { DANGEROUS, type Problem };

const nonBlank = (max: number) => z.string().trim().min(1, 'Obrigatório.').max(max);

/** Marca deixada pela importação de pacotes no lugar de algo que o app ainda não mostra. Enquanto existir, o conteúdo não segue para revisão. */
export const UNSUPPORTED_MARK = '[[não suportado: ';
const safeMarkdown = (max: number) =>
  z.string().trim().min(1, 'Obrigatório.').max(max).refine((t) => !DANGEROUS.test(t), 'Contém HTML ou link ativo não permitido.')
    .refine((t) => !t.includes(UNSUPPORTED_MARK), 'Há um trecho que o STUDIUM ainda não sabe mostrar (marcado com "não suportado"). Substitua ou remova.');

const blockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['text', 'example', 'callout']), body: safeMarkdown(10_000), mediaId: z.null().default(null) }).strict(),
  z.object({
    kind: z.literal('image'),
    body: z.string().trim().max(300).refine((t) => !DANGEROUS.test(t), 'Contém HTML ou link ativo não permitido.').default(''),
    mediaId: z.number().int().positive(),
  }).strict(),
  z.object({ kind: z.literal('audio'), body: safeMarkdown(10_000), mediaId: z.null().default(null), data: z.object({ title: safeMarkdown(200), audioId: z.number().int().positive().nullable() }).strict() }).strict(),
  z.object({ kind: z.literal('animation'), body: safeMarkdown(2000), mediaId: z.null().default(null), data: z.lazy(() => sceneSchema(z.number().int().positive())) }).strict(),
]);

const lessonSchema = z.object({
  topicId: z.number().int().positive(),
  title: nonBlank(120),
  summary: nonBlank(500),
  xpReward: z.number().int().min(0).max(200),
  blocks: z.array(blockSchema).max(60, 'No máximo 60 blocos por lição.').default([]),
  role: z.literal('activity').optional(),
  sharedQuestionIds: z.array(z.number().int().positive()).max(100).optional(),
}).strict();

const items = (min: number, max = 15) => z.array(safeMarkdown(500)).min(min, `São necessários ao menos ${min} itens.`).max(max); const index = z.number().int().min(0).max(14); const accepted = z.array(z.string().trim().min(1, 'Resposta vazia.').max(300)).min(1, 'Falta a resposta aceita.').max(30);
const interactionSchema = z.discriminatedUnion('format', [
  z.object({ format: z.literal('multiple_select'), options: items(3, 10), correct: z.array(index).min(1, 'Marque ao menos uma correta.').max(10) }).strict(),
  z.object({ format: z.literal('true_false'), value: z.boolean() }).strict(),
  z.object({ format: z.literal('numeric'), value: z.number().min(-1e15).max(1e15), tolerance: z.number().min(0).max(1e15).default(0), unit: z.string().trim().max(40).default('') }).strict(),
  z.object({ format: z.literal('short_text'), accepted, caseSensitive: z.boolean().default(false) }).strict(),
  z.object({ format: z.literal('fill_blanks'), blanks: z.array(accepted).min(1).max(20) }).strict(),
  z.object({ format: z.literal('matching'), left: items(2), right: items(2), pairs: z.array(index).min(2).max(15) }).strict(),
  z.object({ format: z.literal('ordering'), items: items(2), order: z.array(index).min(2).max(15) }).strict(),
  z.object({ format: z.literal('open_text'), expected: safeMarkdown(8000), criteria: z.array(safeMarkdown(500)).max(20).default([]) }).strict(),
]);
function interactionProblems(i: Interaction, prompt: string): Problem[] {
  const bad = (message: string): Problem[] => [{ field: 'interaction', message }]; const uniq = (l: unknown[]) => new Set(l).size === l.length; const low = (l: string[]) => l.map((x) => x.trim().toLocaleLowerCase('pt-BR'));
  switch (i.format) {
    case 'multiple_select': return !uniq(low(i.options)) ? bad('Há alternativas repetidas.') : !uniq(i.correct) || i.correct.some((c) => i.options[c] === undefined) ? bad('O gabarito aponta uma alternativa que não existe ou se repete.') : [];
    case 'fill_blanks': { const marks = [...prompt.matchAll(/\{\{(\d{1,2})\}\}/g)].map((m) => Number(m[1])); return marks.length === i.blanks.length && marks.every((m, n) => m === n + 1) ? [] : bad(`Marque as lacunas no enunciado em ordem, uma vez cada: ${i.blanks.map((_, n) => `{{${n + 1}}}`).join(', ')}.`); }
    case 'matching': return !uniq(low(i.left)) || !uniq(low(i.right)) ? bad('Há itens repetidos numa das colunas.') : i.pairs.length !== i.left.length || i.pairs.some((p) => i.right[p] === undefined) ? bad('Falta o par de algum item, ou o par não existe.') : [];
    case 'ordering': return !uniq(low(i.items)) ? bad('Há itens repetidos.') : i.order.length !== i.items.length || !uniq(i.order) || i.order.some((o) => i.items[o] === undefined) ? bad('A ordem precisa ter todos os itens, uma vez cada.') : [];
    default: return [];
  }
}

const questionSchema = z.object({
  lessonId: z.number().int().positive(),
  // HTML ativo também é recusado em questões: o texto pode vir de IA ou de importação e vai a telas de estudante.
  prompt: safeMarkdown(2000),
  explanation: safeMarkdown(4000),
  difficulty: z.enum(['facil', 'medio', 'dificil']),
  source: nonBlank(200),
  options: z.array(safeMarkdown(500)).max(MAX_OPTIONS, 'A questão precisa ter 4 ou 5 alternativas.'),
  correct: z.number().int().min(-1).max(MAX_OPTIONS - 1),
  interaction: interactionSchema.optional(),
  origin: z.enum(['authorial', 'official', 'adapted']).default('authorial'),
  bankId: z.number().int().positive().nullable().default(null),
  year: z.number().int().min(1900).max(2100).nullable().default(null),
  referenceIds: z.array(z.number().int().positive()).max(20).default([]),
  mediaId: z.number().int().positive().nullable().default(null),
}).strict();

export const MAX_EXAM_QUESTIONS = 200;
const examSchema = z.object({
  title: nonBlank(120),
  description: nonBlank(500),
  durationMinutes: z.number().int().min(5, 'Mínimo de 5 minutos.').max(360, 'Máximo de 6 horas (360 minutos).'),
  questionIds: z.array(z.number().int().positive()).min(1, 'Escolha ao menos 1 questão.').max(MAX_EXAM_QUESTIONS, `No máximo ${MAX_EXAM_QUESTIONS} questões.`),
}).strict();

export function validateExamData(data: unknown): { ok: true; data: ExamData } | { ok: false; problems: Problem[] } {
  const r = examSchema.safeParse(data);
  if (!r.success) return { ok: false, problems: zodProblems(r.error) };
  if (new Set(r.data.questionIds).size !== r.data.questionIds.length) return { ok: false, problems: [{ field: 'questionIds', message: 'Há questões repetidas no simulado.' }] };
  return { ok: true, data: r.data };
}

/** Explicação que cita "alternativa B"/"letra C"/"opção 2" quebra se as alternativas mudarem de ordem. */
const POSITIONAL = /\b(alternativ[ao]s?|letras?|opç(?:ão|ões)|item|itens)\s+(?:\(?[A-Ea-e]\)?|\d)(?![\p{L}\d])/iu;

function zodProblems(err: z.ZodError): Problem[] {
  return err.issues.map((i) => ({ field: i.path.join('.') || '(raiz)', message: i.message }));
}

export function validateLessonData(data: unknown): { ok: true; data: LessonData } | { ok: false; problems: Problem[] } {
  const r = lessonSchema.safeParse(data);
  if (!r.success) return { ok: false, problems: zodProblems(r.error) }; const problems: Problem[] = []; if (!r.data.sharedQuestionIds?.length) delete r.data.sharedQuestionIds;
  r.data.blocks.forEach((b, i) => { if (b.kind === 'animation') for (const p of sceneProblems(b.data as Scene)) problems.push({ field: `blocks.${i}.data.${p.field}`, message: `Animação "${(b.data as Scene).title}": ${p.message}` }); });
  if (r.data.sharedQuestionIds && new Set(r.data.sharedQuestionIds).size !== r.data.sharedQuestionIds.length) problems.push({ field: 'sharedQuestionIds', message: 'Há questões repetidas na atividade.' });
  return problems.length ? { ok: false, problems } : { ok: true, data: r.data as LessonData };
}

export function validateQuestionData(data: unknown): { ok: true; data: QuestionData } | { ok: false; problems: Problem[] } {
  const r = questionSchema.safeParse(data);
  if (!r.success) return { ok: false, problems: zodProblems(r.error) };
  const problems: Problem[] = [];
  if (r.data.interaction) {
    if (r.data.options.length || r.data.correct !== -1) problems.push({ field: 'options', message: 'Este tipo de questão não usa as alternativas comuns.' }); problems.push(...interactionProblems(r.data.interaction as Interaction, r.data.prompt));
  } else if (r.data.options.length < MIN_OPTIONS) problems.push({ field: 'options', message: 'A questão precisa ter 4 ou 5 alternativas.' });
  else if (r.data.correct < 0 || r.data.correct >= r.data.options.length) problems.push({ field: 'correct', message: 'O gabarito aponta uma alternativa que não existe.' });
  const norm = r.data.options.map((o) => o.trim().toLocaleLowerCase('pt-BR'));
  if (new Set(norm).size !== norm.length) problems.push({ field: 'options', message: 'Há alternativas repetidas.' });
  if (new Set(r.data.referenceIds).size !== r.data.referenceIds.length) problems.push({ field: 'referenceIds', message: 'Referências repetidas.' });
  const marks = countImageMarks(r.data.prompt);
  if (marks > 1) problems.push({ field: 'prompt', message: 'Use a marca [imagem] uma vez só.' });
  if (marks > 0 && r.data.mediaId === null) problems.push({ field: 'mediaId', message: 'O enunciado marca o lugar da [imagem], mas nenhuma imagem foi enviada.' });
  if (r.data.origin !== 'authorial') {
    if (r.data.bankId === null) problems.push({ field: 'bankId', message: 'Questão oficial/adaptada exige o banco de origem.' });
    if (r.data.year === null) problems.push({ field: 'year', message: 'Questão oficial/adaptada exige o ano.' });
  }
  if (POSITIONAL.test(r.data.explanation)) {
    problems.push({ field: 'explanation', message: 'A explicação cita a posição de uma alternativa (ex.: "alternativa B"); descreva o conteúdo, não a letra.' });
  }
  return problems.length ? { ok: false, problems } : { ok: true, data: r.data as QuestionData };
}
