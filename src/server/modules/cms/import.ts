/**
 * Importação de questões (CSV/XLSX). Princípios: nunca publica (só cria RASCUNHOS que seguem o
 * fluxo editorial normal), simula antes de gravar, e é tudo-ou-nada (uma linha inválida não deixa
 * lote pela metade).
 */
import { createHash } from 'node:crypto';
import { transaction, type Db } from '../../db/connection';
import { HttpError, forbidden } from '../../http/errors';
import { isZip, readXlsx } from '../../lib/xlsx';
import { parseCsv, restoreFormula, TabularError, type Table } from '../../lib/csv';
import { recordAudit } from '../admin/audit';
import { can } from '../admin/permissions';
import type { QuestionData } from './data';
import type { Actor } from './revisions';
import { assertInScope, subjectOfLesson } from './scope';
import { validateQuestionData } from './validate';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 500;

export interface ImportIssue { row: number; field: string; message: string }
export interface ImportReport {
  format: 'csv' | 'xlsx';
  totalRows: number;
  validRows: number;
  issues: ImportIssue[];
  /** Preenchido só no commit bem-sucedido. */
  batchId: number | null;
  revisionIds: number[];
}

const norm = (h: string) => h.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_');
const ALIASES: Record<string, string> = {
  lesson_id: 'lesson_id', licao_id: 'lesson_id', licao: 'lesson_id',
  prompt: 'prompt', enunciado: 'prompt', pergunta: 'prompt',
  option_a: 'option_a', alternativa_a: 'option_a', a: 'option_a',
  option_b: 'option_b', alternativa_b: 'option_b', b: 'option_b',
  option_c: 'option_c', alternativa_c: 'option_c', c: 'option_c',
  option_d: 'option_d', alternativa_d: 'option_d', d: 'option_d',
  option_e: 'option_e', alternativa_e: 'option_e', e: 'option_e',
  correct: 'correct', gabarito: 'correct', correta: 'correct',
  explanation: 'explanation', explicacao: 'explanation', comentario: 'explanation',
  difficulty: 'difficulty', dificuldade: 'difficulty',
  source: 'source', fonte: 'source',
  origin: 'origin', origem: 'origin',
  bank: 'bank', banco: 'bank',
  year: 'year', ano: 'year',
  references: 'references', referencias: 'references',
  // colunas informativas da exportação: aceitas e ignoradas
  id: '_ignore', status: '_ignore', version: '_ignore', versao: '_ignore',
};
const REQUIRED = ['lesson_id', 'prompt', 'option_a', 'option_b', 'option_c', 'option_d', 'correct', 'explanation', 'difficulty', 'source'];

const DIFF: Record<string, string> = { facil: 'facil', medio: 'medio', dificil: 'dificil' };
const ORIGIN: Record<string, string> = { authorial: 'authorial', autoral: 'authorial', official: 'official', oficial: 'official', adapted: 'adapted', adaptada: 'adapted', adaptado: 'adapted' };
const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const promptKey = (s: string) => strip(s).replace(/\s+/g, ' ');

export async function readTable(bytes: Uint8Array): Promise<{ table: Table; format: 'csv' | 'xlsx' }> {
  try {
    if (isZip(bytes)) return { table: await readXlsx(bytes), format: 'xlsx' };
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { text = new TextDecoder('windows-1252').decode(bytes); } // CSV "ANSI" exportado pelo Excel
    return { table: parseCsv(text), format: 'csv' };
  } catch (e) {
    if (e instanceof TabularError) throw new HttpError(422, 'invalid_file', e.message);
    throw e;
  }
}

export async function importQuestions(
  db: Db, actor: Actor, input: { bytes: Uint8Array; filename: string; commit: boolean },
): Promise<ImportReport> {
  if (!can(actor.role, 'import:run')) throw forbidden('Você não tem permissão para importar.');
  if (input.bytes.length === 0) throw new HttpError(400, 'empty_file', 'Arquivo vazio.');
  if (input.bytes.length > MAX_IMPORT_BYTES) throw new HttpError(413, 'payload_too_large', 'Arquivo maior que 2 MB.');
  const { table, format } = await readTable(input.bytes);
  const issues: ImportIssue[] = [];
  const report = (over: Partial<ImportReport> = {}): ImportReport => ({ format, totalRows: table.rows.length, validRows: 0, issues, batchId: null, revisionIds: [], ...over });

  // ---- cabeçalho ------------------------------------------------------------------------
  const colOf = new Map<string, number>();
  table.header.forEach((h, i) => {
    const key = ALIASES[norm(h)];
    if (key === undefined) issues.push({ row: 1, field: h, message: `Coluna desconhecida "${h}".` });
    else if (key !== '_ignore') {
      if (colOf.has(key)) issues.push({ row: 1, field: h, message: `Coluna repetida: ${key}.` });
      colOf.set(key, i);
    }
  });
  for (const r of REQUIRED) if (!colOf.has(r)) issues.push({ row: 1, field: r, message: `Coluna obrigatória ausente: ${r}.` });
  if (table.rows.length === 0) issues.push({ row: 1, field: '(arquivo)', message: 'Nenhuma linha de dados.' });
  if (table.rows.length > MAX_IMPORT_ROWS) issues.push({ row: 1, field: '(arquivo)', message: `Máximo de ${MAX_IMPORT_ROWS} linhas por importação.` });
  if (issues.length) return report();

  const cell = (r: string[], k: string): string => restoreFormula((r[colOf.get(k) ?? -1] ?? '').trim());
  const ownBank = (db.prepare("SELECT id FROM question_banks WHERE slug = 'autoral-studium'").get() as { id: number } | undefined)?.id ?? null;
  const bankBySlug = db.prepare('SELECT id FROM question_banks WHERE slug = ?');
  const hasRef = db.prepare('SELECT 1 FROM content_references WHERE id = ?');
  const openDrafts = db.prepare(
    `SELECT json_extract(data, '$.prompt') p FROM cms_revisions
      WHERE entity_type = 'question' AND status IN ('draft','in_review','approved') AND json_extract(data, '$.lessonId') = ?`,
  );
  const livePrompts = db.prepare('SELECT prompt FROM questions WHERE lesson_id = ?');

  const seen = new Map<string, number>(); // lessonId|prompt → linha
  const good: { row: number; data: QuestionData }[] = [];
  table.rows.forEach((r, idx) => {
    const row = idx + 2; // linha na planilha (cabeçalho = 1)
    const bad = (field: string, message: string) => issues.push({ row, field, message });
    const before = issues.length;

    const lessonRaw = cell(r, 'lesson_id');
    const lessonId = /^\d+$/.test(lessonRaw) ? Number(lessonRaw) : NaN;
    if (!Number.isInteger(lessonId) || lessonId <= 0) bad('lesson_id', 'lesson_id deve ser um número inteiro.');
    else if (subjectOfLesson(db, lessonId) === null) bad('lesson_id', `Lição ${lessonId} não existe.`);
    else assertInScope(db, actor, [subjectOfLesson(db, lessonId)]);

    const cr = cell(r, 'correct').toLowerCase();
    const correct = /^[a-e]$/.test(cr) ? cr.charCodeAt(0) - 97 : /^[1-5]$/.test(cr) ? Number(cr) - 1 : NaN;
    if (Number.isNaN(correct)) bad('correct', 'Gabarito deve ser A, B, C, D ou E.');
    else if (correct === 4 && cell(r, 'option_e') === '') bad('correct', 'O gabarito é E, mas a alternativa E está vazia.');

    const diff = DIFF[strip(cell(r, 'difficulty'))];
    if (!diff) bad('difficulty', 'Dificuldade deve ser fácil, médio ou difícil.');

    const originRaw = cell(r, 'origin');
    const origin = originRaw === '' ? 'authorial' : ORIGIN[strip(originRaw)];
    if (!origin) bad('origin', 'Origem deve ser autoral, oficial ou adaptada.');

    let bankId: number | null = origin === 'authorial' ? ownBank : null;
    const bankSlug = cell(r, 'bank');
    if (bankSlug !== '') {
      const b = bankBySlug.get(bankSlug) as { id: number } | undefined;
      if (!b) bad('bank', `Banco "${bankSlug}" não existe.`); else bankId = b.id;
    }
    const yearRaw = cell(r, 'year');
    const year = yearRaw === '' ? null : /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : NaN;
    if (Number.isNaN(year)) bad('year', 'Ano deve ter 4 dígitos.');

    const refRaw = cell(r, 'references');
    const referenceIds = refRaw === '' ? [] : refRaw.split('|').map((x) => x.trim()).map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
    if (referenceIds.some((x) => Number.isNaN(x))) bad('references', 'Referências devem ser ids separados por "|".');
    else for (const id of referenceIds) if (!hasRef.get(id)) bad('references', `Referência ${id} não existe.`);

    if (issues.length > before) return; // erros de formato primeiro; o restante só com a linha bem formada
    const data = {
      lessonId, prompt: cell(r, 'prompt'), explanation: cell(r, 'explanation'), difficulty: diff, source: cell(r, 'source'),
      options: ['option_a', 'option_b', 'option_c', 'option_d', ...(cell(r, 'option_e') === '' ? [] : ['option_e'])].map((k) => cell(r, k)), // E é opcional
      correct, origin, bankId, year, referenceIds,
    };
    const v = validateQuestionData(data);
    if (!v.ok) { for (const p of v.problems) bad(p.field, p.message); return; }

    const key = `${lessonId}|${promptKey(v.data.prompt)}`;
    const firstSeen = seen.get(key);
    if (firstSeen !== undefined) { bad('prompt', `Enunciado repetido (igual ao da linha ${firstSeen}).`); return; }
    seen.set(key, row);
    const existing = (livePrompts.all(lessonId) as { prompt: string }[]).some((q) => promptKey(q.prompt) === promptKey(v.data.prompt))
      || (openDrafts.all(lessonId) as { p: string | null }[]).some((q) => q.p !== null && promptKey(q.p) === promptKey(v.data.prompt));
    if (existing) { bad('prompt', 'Já existe uma questão (ou rascunho) com este enunciado nesta lição.'); return; }
    good.push({ row, data: v.data as QuestionData });
  });

  if (issues.length || !input.commit) return report({ validRows: good.length });

  // ---- gravação: tudo-ou-nada, só rascunhos ---------------------------------------------
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const filename = input.filename.replace(/[^\p{L}\p{N}_.\- ]+/gu, '_').slice(0, 120);
  return transaction(db, () => {
    const batchId = Number(db.prepare('INSERT INTO import_batches (user_id, filename, format, rows, sha256) VALUES (?, ?, ?, ?, ?)').run(actor.id, filename, format, good.length, sha256).lastInsertRowid);
    const ins = db.prepare(
      "INSERT INTO cms_revisions (entity_type, entity_id, status, data, note, author_id, import_batch_id) VALUES ('question', NULL, 'draft', ?, ?, ?, ?)",
    );
    const revisionIds = good.map((g) => Number(ins.run(JSON.stringify(g.data), `Importado de ${filename} (linha ${g.row})`, actor.id, batchId).lastInsertRowid));
    recordAudit(db, { actor, action: 'import.questions', targetType: 'import_batch', targetId: batchId, detail: { rows: good.length, format } });
    return report({ validRows: good.length, batchId, revisionIds });
  });
}
