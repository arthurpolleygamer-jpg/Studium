/**
 * Formato STUDIUM Content Package (SCP) 1.1. FONTE ÚNICA: a validação, os JSON Schemas públicos (docs/pacote/schemas) e o guia para
 * quem produz pacotes saem daqui. O formato não conhece o banco do STUDIUM: só identificadores de texto, textos e caminhos de arquivo.
 */
import { z } from 'zod';
import { sceneSchema } from '../cms/scene';
import { DANGEROUS } from '../cms/validate';

export const FORMAT = 'studium-content-package';
export const FORMAT_VERSION = '1.1.0';
const semver = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/, 'Use três números, como 1.0.0.');
/** Identificador escolhido por quem produz. Vale DENTRO do pacote e nunca muda entre versões. */
const cid = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/, 'Use letras sem acento, números, ponto, hífen ou sublinhado (até 120).');
const packageId = z.string().regex(/^[a-z0-9][a-z0-9-]{2,79}$/, 'Use minúsculas, números e hífen (3 a 80).');
/** Todo texto é Markdown simples, com fórmulas entre cifrões ($x^2$). HTML nunca é interpretado. */
const text = (max: number) => z.string().trim().min(1, 'Texto vazio.').max(max).refine((t) => !DANGEROUS.test(t), 'Contém HTML ou link ativo não permitido.');
const date = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s)), 'Data inválida (use 2026-12-27T12:00:00Z).');
const url = z.string().max(500).regex(/^https:\/\/[^\s"'<>()]+$/, 'Use um endereço https.');
const path = z.string().max(200).regex(/^media\/[A-Za-z0-9._\-/]+$/, 'Use um caminho dentro de media/.');

export const manifestSchema = z.object({
  format: z.literal(FORMAT), format_version: semver, package_id: packageId, package_version: semver, name: text(120), description: text(2000), language: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use um código como pt-BR.'),
  author: z.object({ name: text(120), url: url.optional() }), created_at: date, updated_at: date, content_types: z.array(z.enum(['curriculum', 'lessons', 'questions', 'activities', 'assessments', 'learning_paths', 'media', 'references'])).max(8),
  subjects: z.array(z.string().max(120)).max(50).optional(), counts: z.record(z.string(), z.number().int().min(0)).optional(),
  dependencies: z.array(z.object({ package_id: packageId, version: z.string().regex(/^(?:>=|\^)?\d+\.\d+\.\d+$/, 'Use 1.0.0, >=1.0.0 ou ^1.0.0.') })).max(20).default([]),
  /** "review": toda atualização passa por comparação e aprovação de uma pessoa. É a única política do formato 1.0. */
  update_policy: z.literal('review').default('review'),
  /** Ferramenta que escreveu o conteúdo. Sem isto, o STUDIUM trata como possivelmente feito por IA. */
  authoring_tool: z.object({ name: text(120), kind: z.enum(['ai', 'human', 'mixed']) }).optional(),
  /** Direitos de uso do conteúdo. */
  rights: z.object({ license: text(200), note: z.string().max(500).optional() }).optional(),
  entry_points: z.record(z.string(), z.string()).optional(),
});
export type Manifest = z.infer<typeof manifestSchema>;

// ---- blocos
const b = <T extends string, D extends z.ZodType>(type: T, data: D) => z.object({ block_id: cid, type: z.literal(type), required: z.boolean().optional(), data });
export const blockSchemas = {
  heading: b('heading', z.object({ text: text(200), level: z.number().int().min(1).max(4).default(2) })),
  paragraph: b('paragraph', z.object({ text: text(8000) })),
  rich_text: b('rich_text', z.object({ format: z.literal('markdown').default('markdown'), text: text(9000) })),
  image: b('image', z.object({ file: path, alt: text(200), caption: z.string().trim().max(300).refine((t) => !DANGEROUS.test(t), 'Contém HTML ou link ativo não permitido.').optional() })),
  video: b('video', z.object({ url: url.optional(), file: path.optional(), title: text(200) })),
  /** Com `file`, toca a gravação do pacote. Sem `file` nem `url`, a voz do aparelho lê a transcrição. */
  audio: b('audio', z.object({ url: url.optional(), file: path.optional(), title: text(200), transcript: text(8000).optional() }).refine((a) => a.file || a.url || a.transcript, 'Informe file, url ou transcript (o texto a ser lido).')),
  /** Animação interativa descrita em dados. `description` conta em texto o que ela mostra, para quem não pode ver. Em cada etapa, `audio` aponta um arquivo de media/. */
  animation: b('animation', z.object({ description: text(2000), animation: z.lazy(() => sceneSchema(path)) })),
  formula: b('formula', z.object({ notation: z.literal('latex'), expression: z.string().trim().min(1).max(1500).refine((t) => !t.includes('$'), 'A fórmula não leva cifrões.') })),
  example: b('example', z.object({ title: text(200).optional(), body: text(8000) })),
  callout: b('callout', z.object({ variant: z.enum(['info', 'tip', 'warning', 'definition']).default('info'), title: text(200).optional(), body: text(8000) })),
  table: b('table', z.object({ headers: z.array(z.string().max(300)).min(1).max(10), rows: z.array(z.array(z.string().max(600)).max(10)).min(1).max(60) }).refine((t) => t.rows.every((r) => r.length === t.headers.length), 'Todas as linhas precisam ter o número de colunas do cabeçalho.').refine((t) => !DANGEROUS.test(JSON.stringify(t)), 'Contém HTML ou link ativo não permitido.')),
  list: b('list', z.object({ ordered: z.boolean().default(false), items: z.array(text(1000)).min(1).max(60) })),
  quote: b('quote', z.object({ text: text(4000), source: text(300).optional() })),
  code: b('code', z.object({ language: z.string().regex(/^[a-z0-9+#-]{0,20}$/i).default(''), code: z.string().min(1).max(8000).refine((t) => !t.includes('```'), 'O código não pode conter três crases seguidas.').refine((t) => !DANGEROUS.test(t), 'Contém HTML ou link ativo não permitido.') })),
  question_reference: b('question_reference', z.object({ question_id: cid })),
  activity_reference: b('activity_reference', z.object({ activity_id: cid })),
  assessment_reference: b('assessment_reference', z.object({ assessment_id: cid })),
  divider: b('divider', z.object({}).optional()),
} as const;
export type BlockType = keyof typeof blockSchemas;
export type Block = { [K in BlockType]: z.infer<(typeof blockSchemas)[K]> }[BlockType];
/** Forma mínima de qualquer bloco, inclusive de tipos que ainda não existem: é o que permite guardar o que não se conhece. */
export const anyBlock = z.object({ block_id: cid, type: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Tipo de bloco inválido.'), required: z.boolean().optional(), data: z.unknown().optional() });
export type AnyBlock = z.infer<typeof anyBlock>;

const head = <T extends string>(type: T) => ({ content_id: cid, content_type: z.literal(type), content_version: semver, schema_version: semver.default(FORMAT_VERSION), package_id: packageId.optional(), metadata: z.record(z.string(), z.unknown()).optional() });
const refs = z.array(z.string().trim().min(1).max(200)).max(10).default([]);

export const lessonSchema = z.object({ ...head('lesson'), title: text(120), description: text(500), curriculum_refs: refs, xp_reward: z.number().int().min(0).max(200).default(20), blocks: z.array(anyBlock).min(1, 'A aula precisa de ao menos um bloco.').max(300), references: z.array(text(500)).max(50).optional() });
export type LessonItem = z.infer<typeof lessonSchema>;

// ---- questões
const rich = z.object({ blocks: z.array(anyBlock).min(1).max(40) });
const option = z.object({ option_id: cid, text: text(500) }); const item = z.object({ item_id: cid, text: text(500) }); const accepted = z.array(z.string().trim().min(1).max(300)).min(1).max(30);
const q = <T extends string>(t: T) => ({
  ...head('question'), question_type: z.literal(t), statement: rich, explanation: rich.optional(), curriculum_refs: refs, difficulty: z.enum(['basic', 'intermediate', 'advanced']).default('intermediate'),
  /** Aula a que pertence. Também vale um bloco question_reference na aula. */
  lesson_id: cid.optional(), references: z.array(text(500)).max(20).optional(), source: text(200).optional(), origin: z.enum(['authorial', 'official', 'adapted']).default('authorial'), year: z.number().int().min(1900).max(2100).optional(),
});
export const questionSchemas = {
  single_choice: z.object({ ...q('single_choice'), options: z.array(option).min(2, 'São necessárias ao menos 2 alternativas.').max(10), answer: z.object({ type: z.literal('single_choice'), correct_option_ids: z.array(cid).length(1, 'Exatamente uma alternativa correta.') }).optional() }),
  multiple_select: z.object({ ...q('multiple_select'), options: z.array(option).min(2, 'São necessárias ao menos 2 alternativas.').max(10), answer: z.object({ type: z.literal('multiple_select'), correct_option_ids: z.array(cid).min(1).max(10) }).optional() }),
  true_false: z.object({ ...q('true_false'), answer: z.object({ type: z.literal('true_false'), value: z.boolean() }).optional() }),
  short_answer: z.object({ ...q('short_answer'), answer: z.object({ type: z.literal('short_answer'), accepted, case_sensitive: z.boolean().default(false) }).optional() }),
  numeric: z.object({ ...q('numeric'), answer: z.object({ type: z.literal('numeric'), value: z.number(), tolerance: z.number().min(0).default(0), unit: z.string().max(40).optional() }).optional() }),
  essay: z.object({ ...q('essay'), answer: z.object({ type: z.literal('essay'), expected: text(8000), criteria: z.array(text(500)).max(20).optional() }).optional() }),
  matching: z.object({ ...q('matching'), left: z.array(item).min(2).max(15), right: z.array(item).min(2).max(15), answer: z.object({ type: z.literal('matching'), pairs: z.array(z.object({ left_id: cid, right_id: cid })).min(1).max(15) }).optional() }),
  ordering: z.object({ ...q('ordering'), items: z.array(item).min(2).max(15), answer: z.object({ type: z.literal('ordering'), ordered_ids: z.array(cid).min(2).max(15) }).optional() }),
  /** Lacunas marcadas no enunciado com {{id}}. */
  fill_blank: z.object({ ...q('fill_blank'), answer: z.object({ type: z.literal('fill_blank'), blanks: z.array(z.object({ blank_id: cid, accepted })).min(1).max(20) }).optional() }),
} as const;
export type QuestionType = keyof typeof questionSchemas;
export type QuestionItem = { [K in QuestionType]: z.infer<(typeof questionSchemas)[K]> }[QuestionType];
export type SingleChoice = z.infer<(typeof questionSchemas)['single_choice']>;

const ids = (max: number) => z.array(cid).min(1, 'Cite ao menos um conteúdo.').max(max).refine((l) => new Set(l).size === l.length, 'Há identificadores repetidos.');
/** Atividade: prática com nome próprio, na trilha, logo depois da aula `lesson_id`. Pode reaproveitar questões de aulas. */
export const activitySchema = z.object({ ...head('activity'), title: text(120), description: text(500), lesson_id: cid.optional(), curriculum_refs: refs, instructions: z.array(anyBlock).max(100).default([]), question_ids: ids(100), xp_reward: z.number().int().min(0).max(200).default(15) });
export type ActivityItem = z.infer<typeof activitySchema>;
/** Avaliação: prova com tempo e nota, na área de simulados. */
export const assessmentSchema = z.object({ ...head('assessment'), title: text(120), description: text(500), duration_minutes: z.number().int().min(5).max(360).default(30), question_ids: ids(200) });
export type AssessmentItem = z.infer<typeof assessmentSchema>;
/** Trilha: a ordem do curso. Cada etapa é um assunto, com as aulas e atividades na sequência. */
export const learningPathSchema = z.object({ ...head('learning_path'), title: text(120), description: text(500), stages: z.array(z.object({ stage_id: cid, curriculum_ref: z.string().trim().min(1).max(200), requires: z.array(cid).max(20).default([]), items: z.array(z.object({ content_id: cid, required: z.boolean().default(true) })).min(1).max(200) })).min(1).max(200) });
export type LearningPathItem = z.infer<typeof learningPathSchema>;
export const groupSchemas = { activity: activitySchema, assessment: assessmentSchema, learning_path: learningPathSchema } as const;

export const structureSchema = z.object({ nodes: z.array(z.object({ node_id: cid, name: text(120), type: z.string().max(40).optional(), parent_id: cid.nullable().optional(), description: z.string().max(500).optional(), /** assunto do catálogo do STUDIUM: "disciplina/assunto" */ ref: z.string().max(200).optional() })).max(500) });
export const prerequisitesSchema = z.object({ prerequisites: z.array(z.object({ node_id: cid, requires: z.array(cid).min(1).max(20) })).max(500) });
export const checksumsSchema = z.object({ algorithm: z.literal('sha256'), files: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/i, 'SHA-256 em hexadecimal.')) });

export const FOLDERS = { lessons: 'lesson', questions: 'question', activities: 'activity', assessments: 'assessment', learning_paths: 'learning_path' } as const;
export type Folder = keyof typeof FOLDERS; export type ItemType = (typeof FOLDERS)[Folder];
/** JSON Schemas públicos, um por arquivo. */
export function publicSchemas(): Record<string, unknown> {
  const j = (s: z.ZodType, title: string) => ({ $id: `studium:scp:${FORMAT_VERSION}:${title}`, title, ...(z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as object) });
  const out: Record<string, unknown> = { manifest: j(manifestSchema, 'manifest'), lesson: j(lessonSchema, 'lesson'), 'curriculum-structure': j(structureSchema, 'curriculum-structure'), 'curriculum-prerequisites': j(prerequisitesSchema, 'curriculum-prerequisites'), checksums: j(checksumsSchema, 'checksums') };
  for (const [k, s] of Object.entries(groupSchemas)) out[k.replace('_', '-')] = j(s, k.replace('_', '-'));
  for (const [k, s] of Object.entries(blockSchemas)) out[`block-${k}`] = j(s, `block-${k}`); for (const [k, s] of Object.entries(questionSchemas)) out[`question-${k}`] = j(s, `question-${k}`); return out;
}
