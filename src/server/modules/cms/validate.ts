/**
 * Regras de publicação (puras). Rodam ao enviar para revisão E ao publicar.
 * 4 ou 5 alternativas (o ENEM usa 5): cada resposta guarda quantas havia, e o domínio desconta o chute certo (ver docs/pedagogia.md).
 */
import { z } from 'zod';
import { MAX_OPTIONS, MIN_OPTIONS, countImageMarks } from '../../../shared/question-text';
import type { ExamData, LessonData, QuestionData } from './data';

export interface Problem { field: string; message: string }

const nonBlank = (max: number) => z.string().trim().min(1, 'Obrigatório.').max(max);

/** HTML ativo em Markdown: recusado aqui; o cliente ainda sanitiza (defesa em profundidade). */
export const DANGEROUS = /<\s*\/?\s*(script|iframe|object|embed|style|link|meta|form|svg|base)\b|javascript\s*:|data\s*:\s*text\/html|<[^>]*\bon[a-z]+\s*=/i;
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
]);

const lessonSchema = z.object({
  topicId: z.number().int().positive(),
  title: nonBlank(120),
  summary: nonBlank(500),
  xpReward: z.number().int().min(0).max(200),
  blocks: z.array(blockSchema).max(60, 'No máximo 60 blocos por lição.').default([]),
}).strict();

const questionSchema = z.object({
  lessonId: z.number().int().positive(),
  // HTML ativo também é recusado em questões: o texto pode vir de IA ou de importação e vai a telas de estudante.
  prompt: safeMarkdown(2000),
  explanation: safeMarkdown(4000),
  difficulty: z.enum(['facil', 'medio', 'dificil']),
  source: nonBlank(200),
  options: z.array(safeMarkdown(500)).min(MIN_OPTIONS, 'A questão precisa ter 4 ou 5 alternativas.').max(MAX_OPTIONS, 'A questão precisa ter 4 ou 5 alternativas.'),
  correct: z.number().int().min(0).max(MAX_OPTIONS - 1),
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
  return r.success ? { ok: true, data: r.data } : { ok: false, problems: zodProblems(r.error) };
}

export function validateQuestionData(data: unknown): { ok: true; data: QuestionData } | { ok: false; problems: Problem[] } {
  const r = questionSchema.safeParse(data);
  if (!r.success) return { ok: false, problems: zodProblems(r.error) };
  const problems: Problem[] = [];
  if (r.data.correct >= r.data.options.length) problems.push({ field: 'correct', message: 'O gabarito aponta uma alternativa que não existe.' });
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
