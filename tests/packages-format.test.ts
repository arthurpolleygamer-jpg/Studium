/** Formato .studium: leitura segura, validação e conversão. Sem banco. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import JSZip from 'jszip';
import { checkPackage } from '../src/server/modules/packages/check';
import { lessonDraft, questionDraft, unsupportedQuestion } from '../src/server/modules/packages/convert';
import { buildPackage, examplePackage } from '../src/server/modules/packages/guide';
import { openPackage } from '../src/server/modules/packages/reader';
import { publicSchemas } from '../src/server/modules/packages/schema';
import { files, lesson, pack, question, zip, type Spec } from './pack-builder';

const DOCS = path.join(import.meta.dirname, '../docs/pacote');
const check = async (s: Spec = {}) => checkPackage(await openPackage(await pack(s))); const errs = (c: Awaited<ReturnType<typeof check>>) => c.problems.filter((p) => p.severity === 'error').map((p) => p.code); const warns = (c: Awaited<ReturnType<typeof check>>) => c.problems.filter((p) => p.severity === 'warning').map((p) => p.code);
const item = (c: Awaited<ReturnType<typeof check>>, id: string) => c.items.find((i) => i.contentId === id)!; const b = (type: string, data: unknown, o: object = {}) => ({ block_id: 'bx', type, data, ...o });

describe('pacote: leitura do arquivo', () => {
  it('abre um pacote correto sem nenhum problema', async () => { const c = await check(); assert.deepEqual(c.problems, []); assert.equal(c.ok, true); assert.deepEqual(c.items.map((i) => [i.contentId, i.type, i.valid]), [['l1', 'lesson', true], ['q1', 'question', true]]); });
  it('recusa o que não é ZIP, ZIP truncado, executável, HTML e SVG', async () => {
    await assert.rejects(openPackage(new TextEncoder().encode('oi')), /ZIP|pacote/i); const ok = await pack(); await assert.rejects(openPackage(ok.slice(0, ok.length - 60)));
    for (const p of ['media/x.exe', 'media/run.js', 'lessons/a.html', 'x.sh']) await assert.rejects(openPackage(await zip({ ...files({}), [p]: 'x' })), /./, p);
  });
  it('recusa caminho que sai da pasta, caminho absoluto e barra invertida', async () => {
    // o JSZip limpa "../" ao ler: o nome cru é trocado direto nos bytes, como faria um arquivo malicioso
    const swap = async (from: string, to: string) => { assert.equal(from.length, to.length); const z = Buffer.from(await zip({ ...files({ checksums: false }), [from]: '{}' })); let i = z.indexOf(from); let n = 0; while (i >= 0) { z.write(to, i, 'latin1'); n++; i = z.indexOf(from, i + 1); } assert.ok(n >= 2); return new Uint8Array(z); };
    for (const [f, t] of [['references/ab.json', '../ferences/a.json'], ['references/ab.json', '/eferences/ab.json'], ['references/ab.json', 'references\\ab.json'], ['references/ab.json', 'referen/../ab.json']] as const) await assert.rejects(swap(f, t).then(openPackage), /./, t);
  });
  it('recusa dois arquivos com o mesmo nome dentro do ZIP e atalho (link simbólico)', async () => {
    const z = Buffer.from(await zip({ ...files({ checksums: false }), 'references/aa.json': '{}', 'references/bb.json': '{}' })); let i = z.indexOf('references/bb.json'); while (i >= 0) { z.write('references/aa.json', i, 'latin1'); i = z.indexOf('references/bb.json', i + 1); } await assert.rejects(openPackage(new Uint8Array(z)), /mesmo nome|repetid/i);
    const j = new JSZip(); for (const [k, v] of Object.entries(files({ checksums: false }))) j.file(k, v); j.file('references/atalho.json', '/etc/passwd', { unixPermissions: 0o120777 }); await assert.rejects(j.generateAsync({ type: 'uint8array', platform: 'UNIX' }).then(openPackage), /atalho|simb/i);
  });
  it('recusa bomba de compressão e JSON grande demais sem estourar a memória', async () => { const big = new Uint8Array(90 * 1024 * 1024); const t = Date.now(); await assert.rejects(zip({ ...files({}), 'media/images/a.png': big }).then(openPackage)); assert.ok(Date.now() - t < 20_000); await assert.rejects(zip({ ...files({}), 'references/a.json': `"${'a'.repeat(2.2 * 1024 * 1024)}"` }).then(openPackage)); });
  it('ZIP que mente sobre o tamanho: para no tamanho declarado, sem encher a memória', async () => {
    const z = Buffer.from(await zip({ ...files({ checksums: false }), 'media/images/a.png': new Uint8Array(300 * 1024 * 1024) })); const name = 'media/images/a.png'; const real = 300 * 1024 * 1024; let hit = 0; for (let i = z.indexOf(name); i >= 0; i = z.indexOf(name, i + 1)) for (const back of [8, 22]) if (z.readUInt32LE(i - back) === real) { z.writeUInt32LE(1000, i - back); hit++; }
    assert.ok(hit >= 1); const before = process.memoryUsage().arrayBuffers; await assert.rejects(openPackage(new Uint8Array(z)), /corrompido/); assert.ok(process.memoryUsage().arrayBuffers - before < 60 * 1024 * 1024, 'não pode expandir os 300 MB');
  });
  it('ignora lixo do sistema operacional, mas avisa', async () => { const c = await check({ files: { '__MACOSX/._manifest.json': 'x', '.DS_Store': 'x' }, checksums: false }); assert.equal(c.ok, true); assert.equal(warns(c).filter((x) => x === 'junk').length, 2); });
  it('texto que não é UTF-8 é recusado, em vez de virar caractere trocado', async () => { await assert.rejects(zip({ ...files({}), 'lessons/9.json': new Uint8Array([0x7b, 0xe9, 0x7d]) }).then(openPackage), /UTF-8/); });
});

describe('pacote: validação', () => {
  it('manifesto: ausente, dentro de pasta, malformado, outro formato, outra família de versão', async () => {
    const f = files({}); const { 'manifest.json': m, ...rest } = f; const of = async (x: Record<string, string | Uint8Array>) => checkPackage(await openPackage(await zip(x)));
    assert.deepEqual(errs(await of(rest)), ['manifest_missing']); const nested = await of(Object.fromEntries(Object.entries(f).map(([k, v]) => [`curso/${k}`, v]))); assert.match(nested.problems[0]!.message, /Compacte o conteúdo da pasta/);
    assert.deepEqual(errs(await of({ ...f, 'manifest.json': '{"a":' })), ['invalid_json']); assert.ok(errs(await check({ manifest: { format: 'outro' } })).includes('manifest_invalid')); assert.deepEqual(errs(await check({ manifest: { format_version: '2.0.0' } })), ['format_version']); assert.ok(m);
    const newer = await check({ manifest: { format_version: '1.4.0', novidade: 1 } }); assert.equal(newer.ok, true); assert.ok(warns(newer).includes('newer_format') && warns(newer).includes('unknown_field'));
  });
  it('identificador repetido, ausente, contagem errada e checksum errado bloqueiam o pacote inteiro', async () => {
    for (const [s, code] of [[{ questions: [question('q1', 'l1'), question('q1', 'l1')] }, 'duplicate_id'], [{ questions: [question('l1', 'l1')] }, 'duplicate_id'], [{ lessons: [lesson('l1', { content_id: undefined })], questions: [] }, 'missing_id'], [{ manifest: { counts: { lessons: 5, questions: 1 } } }, 'count_mismatch'], [{ files: { 'integrity/checksums.json': { algorithm: 'sha256', files: { 'lessons/0.json': '0'.repeat(64) } } } }, 'checksum_mismatch'], [{ files: { 'integrity/checksums.json': { algorithm: 'sha256', files: { 'lessons/sumiu.json': '0'.repeat(64) } } } }, 'checksum_missing_file']] as [Spec, string][]) { const c = await check(s); assert.equal(c.ok, false, code); assert.ok(errs(c).includes(code), `${code}: ${errs(c)}`); }
  });
  it('estrutura com laço ou pai inexistente bloqueia', async () => { assert.equal((await check({ nodes: [{ node_id: 'pct', name: 'A', parent_id: 'x' }, { node_id: 'x', name: 'B', parent_id: 'pct' }] })).ok, false); assert.equal((await check({ nodes: [{ node_id: 'pct', name: 'A', parent_id: 'nada' }] })).ok, false); });
  it('erro num item não derruba os outros', async () => { const c = await check({ questions: [question('q1', 'l1'), question('q2', 'l1', { answer: { type: 'single_choice', correct_option_ids: ['z'] } })] }); assert.equal(c.ok, true); assert.equal(item(c, 'q1').valid, true); assert.equal(item(c, 'q2').valid, false); });
  it('gabarito: inexistente, ausente é pendência, duas certas, de outro tipo, alternativas repetidas ou sem alternativas', async () => {
    const bad = async (o: object) => !item(await check({ questions: [question('q', 'l1', o as Record<string, unknown>)] }), 'q').valid;
    assert.ok(await bad({ answer: { type: 'single_choice', correct_option_ids: ['z'] } })); assert.ok(await bad({ answer: { type: 'single_choice', correct_option_ids: ['a', 'b'] } })); assert.ok(await bad({ answer: { type: 'numeric', value: 3 } })); assert.ok(await bad({ options: [] })); assert.ok(await bad({ options: undefined }));
    assert.ok(await bad({ options: [{ option_id: 'a', text: 'x' }, { option_id: 'a', text: 'y' }, { option_id: 'b', text: 'z' }, { option_id: 'c', text: 'w' }] })); assert.ok(await bad({ options: ['20', '20', '25', '40'].map((text, i) => ({ option_id: 'abcd'[i], text })) }));
    const c = await check({ questions: [question('q', 'l1', { answer: undefined })] }); assert.equal(item(c, 'q').valid, true); assert.ok(c.problems.some((p) => p.contentId === 'q' && /gabarito/i.test(p.message)), 'questão sem gabarito precisa ser avisada');
  });
  it('os outros oito tipos são conferidos por dentro', async () => {
    const it1 = (i: string, t: string) => ({ item_id: i, text: t }); const base = { options: undefined }; const st = (text: string) => ({ statement: { blocks: [{ block_id: 'e', type: 'paragraph', data: { text } }] } });
    const good: Record<string, object> = { multiple_select: { options: question('x', null).options, answer: { type: 'multiple_select', correct_option_ids: ['a', 'b'] } }, true_false: { ...base, answer: { type: 'true_false', value: false } }, short_answer: { ...base, answer: { type: 'short_answer', accepted: ['vinte'] } }, numeric: { ...base, answer: { type: 'numeric', value: 20, tolerance: 0.1 } }, essay: { ...base, answer: { type: 'essay', expected: 'Argumento central.' } }, matching: { ...base, left: [it1('1', 'a'), it1('2', 'b')], right: [it1('x', 'c'), it1('y', 'd')], answer: { type: 'matching', pairs: [{ left_id: '1', right_id: 'x' }, { left_id: '2', right_id: 'y' }] } }, ordering: { ...base, items: [it1('1', 'a'), it1('2', 'b')], answer: { type: 'ordering', ordered_ids: ['2', '1'] } }, fill_blank: { ...base, ...st('A capital é {{c}}.'), answer: { type: 'fill_blank', blanks: [{ blank_id: 'c', accepted: ['Brasília'] }] } } };
    const wrong: Record<string, object> = { multiple_select: { answer: { type: 'multiple_select', correct_option_ids: ['a', 'z'] } }, matching: { answer: { type: 'matching', pairs: [{ left_id: '1', right_id: 'nada' }] } }, ordering: { answer: { type: 'ordering', ordered_ids: ['1'] } }, fill_blank: { answer: { type: 'fill_blank', blanks: [{ blank_id: 'outra', accepted: ['x'] }] } }, numeric: { answer: { type: 'numeric', value: 'vinte' } }, true_false: { answer: { type: 'true_false', value: 'sim' } }, short_answer: { answer: { type: 'short_answer', accepted: [] } } };
    for (const [t, o] of Object.entries(good)) { const c = await check({ questions: [question('q', 'l1', { question_type: t, ...o })] }); assert.deepEqual(c.problems.filter((p) => p.severity === 'error'), [], t); assert.ok(unsupportedQuestion(item(c, 'q').data as any), t); if (wrong[t]) assert.equal(item(await check({ questions: [question('q', 'l1', { question_type: t, ...o, ...wrong[t] })] }), 'q').valid, false, `${t} errado`); }
    assert.equal(item(await check({ questions: [question('q', 'l1', { question_type: 'inventado' })] }), 'q').valid, false);
  });
  it('blocos: tipo errado é erro; desconhecido é guardado e avisado; imagem ausente e identificador repetido são erro', async () => {
    const one = async (...blocks: object[]) => item(await check({ lessons: [lesson('l1', { blocks })] }), 'l1');
    assert.equal((await one(b('heading', { text: '' }))).valid, false); assert.equal((await one(b('image', { file: 'media/images/nao.png', alt: 'x' }))).valid, false); assert.equal((await one(b('paragraph', { text: 'a' }), b('paragraph', { text: 'b' }))).valid, false); assert.equal((await one(b('video', { title: 'x', url: 'http://x.com/v' }))).valid, false);
    const u = await one(b('hologram', { x: 1 })); assert.equal(u.valid, true); assert.ok(u.problems.some((p) => p.code === 'unknown_block')); assert.deepEqual((u.source as any).blocks[0].data, { x: 1 }, 'os dados originais continuam guardados');
  });
  it('imagem disfarçada (extensão png com outro conteúdo) é erro', async () => { const c = await check({ lessons: [lesson('l1', { blocks: [b('image', { file: 'media/images/a.png', alt: 'x' })] })], files: { 'media/images/a.png': 'GIF89a não sou png' } }); assert.equal(item(c, 'l1').valid, false); const svg = await check({ lessons: [lesson('l1', { blocks: [b('image', { file: 'media/images/a.svg', alt: 'x' })] })], files: { 'media/images/a.svg': '<svg onload="alert(1)"/>' } }); assert.equal(item(svg, 'l1').valid, false); });
  it('a impressão do conteúdo ignora a versão e a ordem dos campos, e muda com qualquer texto', async () => { const h = async (o: object) => item(await check({ lessons: [lesson('l1', o as any)] }), 'l1').hash; const a = await h({}); assert.equal(await h({ content_version: '2.0.0' }), a); assert.notEqual(await h({ title: 'Outro título' }), a); });
});

describe('pacote: conversão para o editor do STUDIUM', () => {
  it('todos os tipos de bloco viram blocos existentes, sem perder texto', () => {
    const d = lessonDraft(lesson('l1', { blocks: [['heading', { text: 'Título', level: 2 }], ['paragraph', { text: 'Parágrafo.' }], ['list', { ordered: true, items: ['um', 'dois'] }], ['table', { headers: ['A', 'B'], rows: [['1', '2|3']] }], ['formula', { notation: 'latex', expression: 'x^2' }], ['quote', { text: 'Citação', source: 'Fonte' }], ['code', { language: 'js', code: 'a < b' }], ['example', { title: 'Ex', body: 'Corpo do exemplo' }], ['callout', { variant: 'tip', body: 'Dica boa' }], ['image', { file: 'media/images/a.png', alt: 'desc', caption: 'Legenda' }], ['video', { title: 'Vídeo', url: 'https://x.com/v' }], ['divider', undefined], ['paragraph', { text: 'Fim.' }]].map(([type, data], i) => ({ block_id: `b${i}`, type, ...(data ? { data } : {}) })) }));
    assert.ok(d.blocks.every((x) => ['text', 'example', 'callout', 'image'].includes(x.kind))); const all = d.blocks.map((x) => x.body).join('\n'); for (const t of ['Título', 'Parágrafo.', '1. um', '2. dois', 'x^2', 'Citação', 'Fonte', 'a < b', 'Corpo do exemplo', 'Dica boa', 'Legenda', 'https://x.com/v', 'Fim.']) assert.ok(all.includes(t), t); assert.equal(d.blocks.find((x) => x.kind === 'image')!.image, 'media/images/a.png');
  });
  it('bloco desconhecido deixa marca visível, que impede publicar', () => { const d = lessonDraft(lesson('l1', { blocks: [b('hologram', { x: 1 })] })); assert.match(d.blocks.map((x) => x.body).join(), /\[\[não suportado: .*hologram/); });
  it('questão: gabarito pela identidade da alternativa, não pela posição; sem gabarito não inventa', () => { const o = question('q', null); const q = questionDraft({ ...o, options: [...o.options].reverse() }, 'Curso'); assert.equal(q.options[q.correct!], '20'); assert.equal(questionDraft({ ...o, answer: undefined }, 'Curso').correct ?? null, null); });
});

describe('pacote: documentação pública', () => {
  it('os esquemas publicados estão em dia com o código', () => { const want = publicSchemas(); const dir = path.join(DOCS, 'schemas'); assert.deepEqual(fs.readdirSync(dir).sort(), Object.keys(want).map((k) => `${k}.schema.json`).sort()); for (const [k, v] of Object.entries(want)) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, `${k}.schema.json`), 'utf8')), JSON.parse(JSON.stringify(v)), `rode npm run package:schemas (${k})`); });
  it('o exemplo passa sem erro nem aviso, e compactar duas vezes dá o mesmo arquivo', async () => { const a = await examplePackage(); assert.deepEqual(checkPackage(await openPackage(a)).problems, []); assert.deepEqual(await buildPackage(path.join(DOCS, 'exemplo')), a); });
  it('os trechos JSON da especificação são válidos de verdade', async () => { const md = fs.readFileSync(path.join(DOCS, 'ESPECIFICACAO.md'), 'utf8'); const js = [...md.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!)); const l = js.find((x) => x.content_type === 'lesson'); const q = js.find((x) => x.content_type === 'question'); const man = js.find((x) => x.format); const st = js.find((x) => x.nodes); const c = await check({ manifest: man, lessons: [l], questions: [q, { ...q, content_id: 'questao-002' }], nodes: st.nodes }); assert.deepEqual(c.problems, []); });
});
