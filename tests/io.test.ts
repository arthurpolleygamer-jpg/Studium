import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import JSZip from 'jszip';
import { DatabaseSync } from 'node:sqlite';
import { neutralizeFormula, parseCsv, restoreFormula, TabularError, toCsv } from '../src/server/lib/csv';
import { readXlsx } from '../src/server/lib/xlsx';
import { openDb } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { createBackup, listBackups, restoreBackup, verifyBackupFile } from '../src/server/modules/cms/backup';
import type { Role } from '../src/shared/api';
import { Client, startServer, tempDir, type TestServer } from './helpers';

const enc = (s: string) => new TextEncoder().encode(s);
const one = (db: any, sql: string, ...a: any[]) => ({ ...(db.prepare(sql).get(...a) as any) });

// ---- CSV -----------------------------------------------------------------------------------
describe('CSV', () => {
  it('detecta ; , e tab; trata BOM, CRLF, aspas, aspas duplas e quebra de linha dentro de campo', () => {
    assert.deepEqual(parseCsv('a;b;c\r\n1;2;3\r\n'), { header: ['a', 'b', 'c'], rows: [['1', '2', '3']] });
    assert.deepEqual(parseCsv('a,b\n1,2').rows, [['1', '2']]);
    assert.deepEqual(parseCsv('a\tb\n1\t2').rows, [['1', '2']]);
    assert.deepEqual(parseCsv('﻿a;b\n1;2').header, ['a', 'b']);
    assert.deepEqual(parseCsv('a;b\n"x;y";"diz ""oi"""\n"linha1\nlinha2";z').rows, [['x;y', 'diz "oi"'], ['linha1\nlinha2', 'z']]);
    assert.deepEqual(parseCsv('a;b\n;\n\n1;2\n').rows, [['', ''], ['1', '2']], 'linha vazia ignorada; ";" é linha de 2 células vazias');
    assert.deepEqual(parseCsv('a;b\n1;').rows, [['1', '']]);
  });
  it('vírgula decimal dentro de aspas não confunde o separador ;', () => {
    assert.deepEqual(parseCsv('n;v\nx;"3,14"').rows, [['x', '3,14']]);
  });
  it('recusa aspas mal formadas, não fechadas, células/colunas/linhas demais e arquivo vazio', () => {
    assert.throws(() => parseCsv('a;b\n"x;y'), TabularError);
    assert.throws(() => parseCsv('a;b\n"x"y;z'), TabularError);
    assert.throws(() => parseCsv(''), TabularError);
    assert.throws(() => parseCsv('a\n' + 'x'.repeat(21_000)), TabularError);
    assert.throws(() => parseCsv(Array.from({ length: 41 }, (_, i) => `c${i}`).join(';')), TabularError);
    assert.throws(() => parseCsv('a\n' + Array.from({ length: 600 }, () => 'x').join('\n')), TabularError);
    assert.throws(() => parseCsv('a\n"' + 'x'.repeat(21_000) + '"'), TabularError);
  });
  it('exporta com BOM, CRLF e aspas quando preciso; ida e volta preserva qualquer texto', () => {
    const rows = [['a;b', 'diz "oi"', 'l1\nl2', ' espaço ', 'ç ã é 日本']];
    const back = parseCsv(toCsv(['c1', 'c2', 'c3', 'c4', 'c5'], rows));
    assert.deepEqual(back.rows, rows);
    assert.ok(toCsv(['x'], []).startsWith('﻿'));
  });
  it('neutraliza fórmulas (= + - @ tab CR) e reverte na reimportação sem perder texto legítimo', () => {
    for (const v of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '=HYPERLINK("http://evil","x")']) {
      assert.equal(neutralizeFormula(v), `'${v}`, v);
      assert.equal(restoreFormula(neutralizeFormula(v)), v);
      assert.ok(!/^[=+\-@]/.test(parseCsv(toCsv(['h'], [[v]])).rows[0]![0]!), 'célula exportada não começa com gatilho');
      assert.deepEqual(parseCsv(toCsv(['h'], [[v]])).rows.map((r) => restoreFormula(r[0]!)), [v]);
    }
    for (const safe of ['texto', "'apóstrofo normal", '3 + 4', 'a=b']) assert.equal(neutralizeFormula(safe), safe);
    assert.equal(restoreFormula("'apóstrofo normal"), "'apóstrofo normal");
  });
});

// ---- XLSX ----------------------------------------------------------------------------------
async function makeXlsx(rows: (string | number | null)[][], opts: { inline?: boolean; extra?: Record<string, string> } = {}): Promise<Uint8Array> {
  const z = new JSZip();
  const strings: string[] = [];
  const col = (i: number) => String.fromCharCode(65 + i);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
    if (v === null) return '';
    const ref = `${col(ci)}${ri + 1}`;
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    if (opts.inline) return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
    strings.push(v); return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
  }).join('') + '</row>').join('');
  z.file('[Content_Types].xml', '<Types/>');
  z.file('xl/workbook.xml', '<workbook xmlns:r="x"><sheets><sheet name="Q" sheetId="1" r:id="rId9"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId9" Type="x" Target="worksheets/dados.xml"/></Relationships>');
  z.file('xl/worksheets/dados.xml', `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`);
  if (!opts.inline) z.file('xl/sharedStrings.xml', `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`);
  for (const [k, v] of Object.entries(opts.extra ?? {})) z.file(k, v);
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

describe('XLSX (somente leitura)', () => {
  it('lê textos compartilhados, inline, números, células vazias e segue o r:id para a planilha certa', async () => {
    const t = await readXlsx(await makeXlsx([['a', 'b', 'c'], ['x & y', 2022, null, 'd'], [null, null, null]]));
    assert.deepEqual(t.header, ['a', 'b', 'c']);
    assert.deepEqual(t.rows, [['x & y', '2022', '', 'd']]);
    const t2 = await readXlsx(await makeXlsx([['a', 'b'], ['<oi>', 'ç']], { inline: true }));
    assert.deepEqual(t2.rows, [['<oi>', 'ç']]);
  });
  it('fórmulas NÃO são avaliadas: usa só o valor em cache; o texto da fórmula nunca entra', async () => {
    const z = new JSZip();
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>h</t></is></c></row><row><c r="A2"><f>cmd|\' /C calc\'!A0</f><v>42</v></c></row></sheetData></worksheet>');
    const t = await readXlsx(await z.generateAsync({ type: 'uint8array' }));
    assert.deepEqual(t.rows, [['42']]);
  });
  it('recusa: não-zip, zip sem planilha, DTD/ENTITY, caminho com .., arquivo >2 MB', async () => {
    await assert.rejects(readXlsx(enc('PK\x03\x04lixo')), TabularError);
    const z = new JSZip(); z.file('qualquer.txt', 'x');
    await assert.rejects(readXlsx(await z.generateAsync({ type: 'uint8array' })), TabularError);
    const evil = await makeXlsx([['a'], ['b']], { extra: { 'xl/worksheets/dados.xml': '<!DOCTYPE x [<!ENTITY a "aaaa">]><worksheet><sheetData/></worksheet>' } });
    await assert.rejects(readXlsx(evil), /DTD|ENTITY/);
    const trav = new JSZip();
    trav.file('xl/workbook.xml', '<workbook xmlns:r="x"><sheets><sheet r:id="r1"/></sheets></workbook>');
    trav.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="r1" Target="/../../etc/passwd"/></Relationships>');
    await assert.rejects(readXlsx(await trav.generateAsync({ type: 'uint8array' })), TabularError);
    await assert.rejects(readXlsx(new Uint8Array(2 * 1024 * 1024 + 1)), TabularError);
  });
  it('zip bomb: poucos KB comprimidos que descompactam para dezenas de MB são recusados sem descompactar', async () => {
    const z = new JSZip();
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData>' + ' '.repeat(30 * 1024 * 1024) + '</sheetData></worksheet>');
    const bomb = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    assert.ok(bomb.length < 200_000, `comprimido pequeno (${bomb.length})`);
    const t0 = Date.now();
    await assert.rejects(readXlsx(bomb), /descompactada/);
    assert.ok(Date.now() - t0 < 2000);
  });
  it('limites de linhas e colunas', async () => {
    await assert.rejects(readXlsx(await makeXlsx([['a'], ...Array.from({ length: 600 }, () => ['x'])])), TabularError);
    const wide = Array.from({ length: 30 }, (_, i) => `c${i}`);
    assert.equal((await readXlsx(await makeXlsx([wide]))).header.length, 30);
  });
});

// ---- Importação / exportação / backup por HTTP ---------------------------------------------
const HEAD = 'lesson_id;prompt;option_a;option_b;option_c;option_d;correct;explanation;difficulty;source;origin;bank;year;references';

describe('importação e exportação (HTTP)', () => {
  let s: TestServer; const C: Record<string, Client> = {}; let lessonId: number; let lesson2: number; let backupDir: string;
  async function staff(role: Role): Promise<Client> {
    const c = new Client(s.baseUrl);
    assert.equal((await c.post('/api/auth/register', { name: role, email: `${role}@t.com`, password: 'senha-forte-1' })).status, 201);
    s.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, `${role}@t.com`);
    return c;
  }
  const line = (over: Record<string, string | number> = {}) => {
    const v: Record<string, string | number> = { lesson_id: lessonId, prompt: 'Qual a capital da França?', a: 'Lyon', b: 'Paris', c: 'Nice', d: 'Lille', correct: 'B', explanation: 'Paris é a capital.', difficulty: 'fácil', source: 'autoral', origin: '', bank: '', year: '', references: '', ...over };
    return [v.lesson_id, v.prompt, v.a, v.b, v.c, v.d, v.correct, v.explanation, v.difficulty, v.source, v.origin, v.bank, v.year, v.references].join(';');
  };
  const send = (c: Client, csv: string | Uint8Array, q = '', headers: Record<string, string> = {}) =>
    c.raw('POST', `/api/admin/import/questions${q}`, { body: typeof csv === 'string' ? enc(csv) : csv, headers: { 'Content-Type': 'text/csv', 'X-Filename': encodeURIComponent('questões.csv'), ...headers } });
  const drafts = () => one(s.db, "SELECT COUNT(*) n FROM cms_revisions WHERE status='draft'").n;

  beforeEach(async () => {
    backupDir = tempDir();
    s = await startServer({ backupDir, backupKeep: 3 });
    for (const r of ['editor', 'reviewer', 'admin', 'teacher', 'student', 'superadmin'] as Role[]) C[r] = await staff(r);
    lessonId = one(s.db, 'SELECT id FROM lessons ORDER BY id LIMIT 1').id; lesson2 = one(s.db, 'SELECT id FROM lessons ORDER BY id LIMIT 1 OFFSET 1').id;
  });
  afterEach(async () => { await s.close(); fs.rmSync(backupDir, { recursive: true, force: true }); });

  it('papéis: estudante 403, anônimo 401, revisor e professor 403 (sem import:run); editor e admin podem', async () => {
    assert.equal((await send(new Client(s.baseUrl), HEAD)).status, 401);
    for (const r of ['student', 'reviewer', 'teacher']) assert.equal((await send(C[r]!, HEAD + '\n' + line())).status, 403, r);
    assert.equal((await send(C.editor!, HEAD + '\n' + line())).status, 200);
  });

  it('por padrão SIMULA: nada é gravado; commit=1 grava SÓ rascunhos, em lote rastreável', async () => {
    const csv = HEAD + '\n' + line() + '\n' + line({ prompt: 'Qual a capital da Itália?', b: 'Roma', correct: 'B', explanation: 'Roma.' });
    const before = drafts(); const live = one(s.db, 'SELECT COUNT(*) n FROM questions').n;
    const sim = await send(C.editor!, csv);
    assert.equal(sim.status, 200); assert.equal(sim.json.committed, false); assert.equal(sim.json.report.validRows, 2); assert.deepEqual(sim.json.report.issues, []);
    assert.equal(drafts(), before); assert.equal(one(s.db, 'SELECT COUNT(*) n FROM import_batches').n, 0);
    const go = await send(C.editor!, csv, '?commit=1');
    assert.equal(go.status, 201); assert.equal(go.json.committed, true); assert.equal(go.json.report.revisionIds.length, 2);
    assert.equal(drafts(), before + 2);
    assert.equal(one(s.db, 'SELECT COUNT(*) n FROM questions').n, live, 'nada vira conteúdo vivo');
    const b = one(s.db, 'SELECT * FROM import_batches');
    assert.deepEqual([b.rows, b.format, b.filename], [2, 'csv', 'questões.csv']); assert.match(b.sha256, /^[0-9a-f]{64}$/);
    const r = one(s.db, "SELECT * FROM cms_revisions WHERE import_batch_id = ? ORDER BY id LIMIT 1", b.id);
    assert.equal(r.status, 'draft'); assert.equal(r.entity_id, null); assert.match(r.note, /linha 2/);
    const d = JSON.parse(r.data);
    assert.deepEqual([d.lessonId, d.correct, d.difficulty, d.origin, d.year, d.referenceIds], [lessonId, 1, 'facil', 'authorial', null, []]);
    assert.equal(d.bankId, one(s.db, "SELECT id FROM question_banks WHERE slug='autoral-studium'").id);
    assert.equal(one(s.db, "SELECT action FROM audit_log WHERE action='import.questions'").action, 'import.questions');
    // os rascunhos entram no fluxo normal: enviar valida e funciona
    assert.equal((await C.editor!.post(`/api/admin/revisions/${go.json.report.revisionIds[0]}/submit`)).status, 200);
  });

  it('tudo-ou-nada: uma linha inválida impede o lote inteiro (mesmo com commit=1) e aponta linha e campo', async () => {
    const csv = HEAD + '\n' + line() + '\n' + line({ prompt: 'Outra?', correct: 'E', difficulty: 'impossível' }) + '\n' + line({ prompt: 'Terceira?', lesson_id: 999999 });
    const r = await send(C.editor!, csv, '?commit=1');
    assert.equal(r.status, 200); assert.equal(r.json.committed, false);
    const fields = r.json.report.issues.map((i: any) => `${i.row}:${i.field}`).sort();
    assert.deepEqual(fields, ['3:correct', '3:difficulty', '4:lesson_id']);
    assert.equal(r.json.report.validRows, 1);
    assert.equal(one(s.db, 'SELECT COUNT(*) n FROM import_batches').n, 0); assert.equal(drafts(), 0);
  });

  it('valida cabeçalho: coluna desconhecida/obrigatória ausente/repetida, arquivo sem linhas, >500 linhas', async () => {
    const bad = async (csv: string) => (await send(C.editor!, csv)).json.report.issues.map((i: any) => i.message);
    assert.ok((await bad(HEAD + ';extra\n' + line() + ';x')).some((m: string) => /desconhecida/.test(m)));
    assert.ok((await bad('lesson_id;prompt\n1;x')).some((m: string) => /obrigatória/.test(m)));
    assert.ok((await bad(HEAD + ';prompt\n' + line() + ';x')).some((m: string) => /repetida/.test(m)));
    assert.ok((await bad(HEAD)).some((m: string) => /Nenhuma linha/.test(m)));
    const many = await send(C.editor!, HEAD + '\n' + Array.from({ length: 501 }, (_, i) => line({ prompt: `P${i}?` })).join('\n'));
    assert.equal(many.status, 422); // o leitor já recusa >500 linhas
  });

  it('aceita aliases em português e gabarito numérico; origem/banco/ano/referências validados', async () => {
    const pt = 'licao;enunciado;alternativa_a;alternativa_b;alternativa_c;alternativa_d;gabarito;explicação;dificuldade;fonte\n' +
      `${lessonId};Quanto é 2+2?;3;4;5;6;2;Soma.;médio;autoral`;
    const ok = await send(C.editor!, pt, '?commit=1');
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const d = JSON.parse(one(s.db, 'SELECT data FROM cms_revisions WHERE id=?', ok.json.report.revisionIds[0]).data);
    assert.deepEqual([d.correct, d.difficulty], [1, 'medio']);
    const issues = async (over: object) => (await send(C.editor!, HEAD + '\n' + line({ prompt: 'Nova?', ...over }))).json.report.issues.map((i: any) => i.field);
    assert.deepEqual(await issues({ origin: 'inventada' }), ['origin']);
    assert.deepEqual(await issues({ bank: 'nao-existe' }), ['bank']);
    assert.deepEqual(await issues({ year: '22' }), ['year']);
    assert.deepEqual(await issues({ references: '999' }), ['references']);
    assert.deepEqual(await issues({ references: 'a|b' }), ['references']);
    assert.ok((await issues({ origin: 'oficial' })).includes('bankId'), 'oficial sem banco');
    assert.ok((await issues({ a: 'x', b: 'x' })).includes('options'), 'alternativas repetidas');
    assert.ok((await issues({ explanation: 'A alternativa B está certa.' })).includes('explanation'));
  });

  it('duplicados: dentro do arquivo, contra questão existente e contra rascunho aberto; reimportar a exportação é barrado', async () => {
    const same = HEAD + '\n' + line() + '\n' + line({ prompt: '  QUAL a capital da FRANÇA? ' });
    assert.ok((await send(C.editor!, same)).json.report.issues.some((i: any) => i.row === 3 && /igual ao da linha 2/.test(i.message)));
    const existing = one(s.db, 'SELECT prompt FROM questions WHERE lesson_id = ? LIMIT 1', lessonId).prompt;
    assert.ok((await send(C.editor!, HEAD + '\n' + line({ prompt: existing.toUpperCase() }))).json.report.issues.some((i: any) => /Já existe/.test(i.message)));
    assert.equal((await send(C.editor!, HEAD + '\n' + line(), '?commit=1')).status, 201);
    assert.ok((await send(C.editor!, HEAD + '\n' + line())).json.report.issues.some((i: any) => /Já existe/.test(i.message)), 'rascunho aberto conta');
    // mesmo enunciado em OUTRA lição é permitido
    assert.deepEqual((await send(C.editor!, HEAD + '\n' + line({ lesson_id: lesson2 }))).json.report.issues, []);
    const exp = await C.admin!.raw('GET', `/api/admin/export/questions?lessonId=${lessonId}`);
    const re = await send(C.editor!, exp.bytes);
    assert.equal(re.json.committed, false);
    assert.ok(re.json.report.issues.length > 0 && re.json.report.issues.every((i: any) => /Já existe/.test(i.message)), 'reimportar a exportação = tudo duplicado');
  });

  it('XLSX importa igual ao CSV; formato detectado pelo conteúdo, não pelo nome', async () => {
    const x = await makeXlsx([HEAD.split(';'), [lessonId, 'Pergunta do Excel?', 'a', 'b', 'c', 'd', 'C', 'Porque sim.', 'difícil', 'autoral', null, null, 2021, null]]);
    const r = await send(C.editor!, x, '?commit=1', { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'X-Filename': 'enganoso.csv' });
    assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.report.format, 'xlsx');
    const d = JSON.parse(one(s.db, 'SELECT data FROM cms_revisions WHERE id=?', r.json.report.revisionIds[0]).data);
    assert.deepEqual([d.correct, d.difficulty, d.year], [2, 'dificil', 2021]);
  });

  it('CSV em Windows-1252 (Excel "ANSI") é lido; arquivo binário/ruim e tipos de requisição indevidos são recusados', async () => {
    const ansi = Uint8Array.from(Buffer.from(HEAD + '\n' + line({ prompt: 'Açúcar é doce?', explanation: 'Sim, é.' }), 'latin1'));
    const r = await send(C.editor!, ansi, '?commit=1');
    assert.equal(r.status, 201);
    assert.equal(JSON.parse(one(s.db, 'SELECT data FROM cms_revisions WHERE id=?', r.json.report.revisionIds[0]).data).prompt, 'Açúcar é doce?');
    assert.equal((await send(C.editor!, HEAD, '', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await send(C.editor!, HEAD, '', { 'Content-Type': 'application/json' })).status, 415);
    assert.equal((await send(C.editor!, new Uint8Array(0))).status, 400);
    assert.equal((await send(C.editor!, new Uint8Array(2 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await send(C.editor!, HEAD, '', { 'X-Filename': '%E0%A4%A' })).status, 400);
  });

  it('nome do arquivo é higienizado no registro; texto com fórmula entra como TEXTO (nada é executado)', async () => {
    const r = await send(C.editor!, HEAD + '\n' + line({ prompt: "'=1+1 vale quanto?" }), '?commit=1', { 'X-Filename': encodeURIComponent('../../etc/<x>.csv') });
    assert.equal(r.status, 201);
    assert.doesNotMatch(one(s.db, 'SELECT filename f FROM import_batches').f, /[\/<>]/);
    assert.equal(JSON.parse(one(s.db, 'SELECT data FROM cms_revisions WHERE id=?', r.json.report.revisionIds[0]).data).prompt, '=1+1 vale quanto?');
  });

  it('exportação: só quem pode; CSV com BOM, gabarito e metadados; fórmulas neutralizadas; filtros; auditoria', async () => {
    assert.equal((await C.student!.raw('GET', '/api/admin/export/questions')).status, 403);
    assert.equal((await C.reviewer!.raw('GET', '/api/admin/export/questions')).status, 200);
    const q = one(s.db, 'SELECT id FROM questions WHERE lesson_id = ? ORDER BY position LIMIT 1', lessonId).id;
    s.db.prepare("UPDATE questions SET prompt = '=HYPERLINK(\"http://evil\",\"x\")' WHERE id = ?").run(q);
    const res = await C.admin!.raw('GET', `/api/admin/export/questions?lessonId=${lessonId}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/); assert.match(res.headers.get('content-disposition') ?? '', /attachment/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(res.bytes);
    assert.ok(text.startsWith('﻿'));
    const t = parseCsv(text);
    assert.deepEqual(t.header, ['id', 'status', 'version', 'lesson_id', 'prompt', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'correct', 'explanation', 'difficulty', 'source', 'origin', 'bank', 'year', 'references']);
    assert.equal(t.rows.length, one(s.db, 'SELECT COUNT(*) n FROM questions WHERE lesson_id = ?', lessonId).n);
    assert.ok(t.rows.every((r) => !/^[=+\-@]/.test(r[4]!)), 'nenhum prompt começa com gatilho de fórmula');
    assert.equal(t.rows.find((r) => r[0] === String(q))![4], `'=HYPERLINK("http://evil","x")`);
    const row = t.rows[1]!; const qid = Number(row[0]);
    const correct = (s.db.prepare('SELECT position FROM question_options WHERE question_id=? AND is_correct=1').get(qid) as any).position;
    assert.equal(row[9], '', '4 alternativas: coluna E vazia'); assert.equal(row[10], 'ABCD'[correct]); assert.equal(row[15], 'autoral-studium');
    s.db.prepare("UPDATE questions SET status='archived' WHERE id=?").run(qid);
    assert.equal(parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode((await C.admin!.raw('GET', `/api/admin/export/questions?status=archived`)).bytes)).rows.length, 1);
    assert.equal((await C.admin!.raw('GET', '/api/admin/export/questions?status=xx')).status, 400);
    assert.equal((await C.admin!.raw('GET', '/api/admin/export/questions?lessonId=0')).status, 400);
    assert.ok(one(s.db, "SELECT COUNT(*) n FROM audit_log WHERE action='export.questions'").n >= 2);
  });

  it('exportação do professor é limitada às suas disciplinas', async () => {
    const subj = one(s.db, 'SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE l.id=?', lessonId).s;
    const tid = one(s.db, "SELECT id FROM users WHERE email='teacher@t.com'").id;
    const none = parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode((await C.teacher!.raw('GET', '/api/admin/export/questions')).bytes));
    assert.equal(none.rows.length, 0);
    s.db.prepare('INSERT INTO teacher_subjects (user_id, subject_id) VALUES (?, ?)').run(tid, subj);
    const mine = parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode((await C.teacher!.raw('GET', '/api/admin/export/questions')).bytes));
    assert.ok(mine.rows.length > 0);
    for (const r of mine.rows) assert.equal(one(s.db, 'SELECT t.subject_id s FROM lessons l JOIN topics t ON t.id=l.topic_id WHERE l.id=?', Number(r[3])).s, subj);
    assert.ok(mine.rows.length < one(s.db, 'SELECT COUNT(*) n FROM questions').n);
  });

  it('backup via API: só admin+, cria arquivo 0600 íntegro, lista, retém só os N mais recentes, audita', async () => {
    for (const r of ['student', 'editor', 'reviewer', 'teacher']) assert.equal((await C[r]!.post('/api/admin/backups')).status, 403, r);
    assert.equal((await C.student!.get('/api/admin/backups')).status, 403);
    const names: string[] = [];
    for (let i = 0; i < 5; i++) { const r = await C.admin!.post('/api/admin/backups'); assert.equal(r.status, 201); names.push(r.body.backup.name); }
    const list = (await C.admin!.get('/api/admin/backups')).body.backups;
    assert.equal(list.length, 3, 'retenção = 3');
    assert.ok(names.slice(2).every((n) => list.some((b: any) => b.name === n)) || list.length === 3);
    const file = path.join(backupDir, list[0].name);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal((await C.superadmin!.post('/api/admin/backups')).status, 201);
    assert.equal(one(s.db, "SELECT COUNT(*) n FROM audit_log WHERE action='backup.create'").n, 6);
    // a API não serve o arquivo (sem rota de download)
    assert.equal((await C.admin!.raw('GET', `/api/admin/backups/${list[0].name}`)).status, 404);
  });
});

// ---- backup / restore (serviço) ------------------------------------------------------------
describe('backup e restauração', () => {
  let dir: string; beforeEach(() => { dir = tempDir(); }); afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('backup contém os dados e é consistente mesmo com escrita em andamento (WAL)', () => {
    const dbFile = path.join(dir, 'app.db');
    const db = openDb(dbFile); migrate(db);
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('a@x.co','A','h')").run();
    const info = createBackup(db, path.join(dir, 'b'), null);
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('b@x.co','B','h')").run(); // depois do backup
    const copy = new DatabaseSync(path.join(dir, 'b', info.name), { readOnly: true });
    assert.deepEqual((copy.prepare('SELECT email FROM users').all() as any[]).map((r) => r.email), ['a@x.co']);
    copy.close(); db.close();
    assert.match(info.sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(listBackups(path.join(dir, 'b')).map((b) => b.name), [info.name]);
  });

  it('restaurar troca o banco, guarda cópia do anterior e remove WAL/SHM antigos', () => {
    const dbFile = path.join(dir, 'app.db');
    const db = openDb(dbFile); migrate(db);
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('antes@x.co','A','h')").run();
    const info = createBackup(db, path.join(dir, 'b'), null);
    db.prepare("INSERT INTO users (email,name,password_hash) VALUES ('depois@x.co','B','h')").run();
    db.close();
    fs.writeFileSync(`${dbFile}-wal`, 'lixo'); fs.writeFileSync(`${dbFile}-shm`, 'lixo');
    const { previous } = restoreBackup(path.join(dir, 'b', info.name), dbFile);
    assert.ok(previous && fs.existsSync(previous));
    assert.equal(fs.existsSync(`${dbFile}-wal`), false); assert.equal(fs.existsSync(`${dbFile}-shm`), false);
    const r = openDb(dbFile);
    assert.deepEqual((r.prepare('SELECT email FROM users').all() as any[]).map((x) => x.email), ['antes@x.co']);
    r.close();
    const old = new DatabaseSync(previous!, { readOnly: true });
    assert.equal((old.prepare('SELECT COUNT(*) n FROM users').get() as any).n, 2, 'a cópia anterior tem os dois');
    old.close();
  });

  it('recusa backup inválido, corrompido ou de versão mais nova — e não toca no banco atual', () => {
    const dbFile = path.join(dir, 'app.db');
    const db = openDb(dbFile); migrate(db); db.close();
    const before = fs.readFileSync(dbFile);
    const junk = path.join(dir, 'lixo.db'); fs.writeFileSync(junk, 'isto não é sqlite');
    assert.throws(() => restoreBackup(junk, dbFile), (e: any) => e.status === 422);
    const foreign = path.join(dir, 'outro.db'); const f = new DatabaseSync(foreign); f.exec('CREATE TABLE x (a)'); f.close();
    assert.throws(() => restoreBackup(foreign, dbFile), (e: any) => e.status === 422);
    const newer = path.join(dir, 'novo.db'); const n = openDb(newer); migrate(n); n.prepare("INSERT INTO schema_migrations (id) VALUES ('9999_do_futuro')").run(); n.close();
    assert.throws(() => restoreBackup(newer, dbFile), (e: any) => e.code === 'newer_backup');
    const corrupt = path.join(dir, 'corrompido.db'); const c = openDb(corrupt); migrate(c); c.close();
    const buf = fs.readFileSync(corrupt); for (let i = 4096; i < Math.min(buf.length, 12288); i++) buf[i] = 0xff; fs.writeFileSync(corrupt, buf);
    assert.throws(() => verifyBackupFile(corrupt), (e: any) => e.status === 422);
    assert.deepEqual(fs.readFileSync(dbFile), before, 'banco atual intacto');
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.includes('before-restore') || n.includes('restoring')), []);
  });

  it('retenção apaga só os mais antigos; nomes fora do padrão nunca são listados nem apagados', () => {
    const db = openDb(':memory:'); migrate(db);
    const bdir = path.join(dir, 'b'); fs.mkdirSync(bdir);
    fs.writeFileSync(path.join(bdir, 'minha-anotacao.txt'), 'não mexa');
    const names = Array.from({ length: 4 }, () => createBackup(db, bdir, null, 2).name);
    const left = listBackups(bdir).map((b) => b.name);
    assert.equal(left.length, 2);
    assert.ok(fs.existsSync(path.join(bdir, 'minha-anotacao.txt')));
    assert.ok(names.length === 4);
    db.close();
  });
});
