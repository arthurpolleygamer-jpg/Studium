/** Motor: extração, normalização e reconhecimento (sem banco). Todo material daqui é inventado para teste. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import JSZip from 'jszip';
import { detectFormat, extractRaw } from '../src/server/modules/engine/extract';
import { extractIsolated } from '../src/server/modules/engine/isolated';
import { compareKey, joinLines, normalizeLine } from '../src/server/modules/engine/normalize';
import { parseKeyPairs, recognize, recognizeSpan, splitInlineOptions } from '../src/server/modules/engine/recognize';
import { decodeText } from '../src/server/modules/engine/text-parts';
import { ExtractError, type Format, type QuestionContent, type SectionContent } from '../src/server/modules/engine/types';

const enc = (s: string) => new TextEncoder().encode(s);
const read = async (s: string | Uint8Array, f: Format = 'txt') => { const d = await extractRaw(typeof s === 'string' ? enc(s) : s, f); return { ...recognize(d.blocks, d.title), doc: d }; };
type R = Awaited<ReturnType<typeof read>>;
const qs = (r: R) => r.elements.filter((e) => e.kind === 'question').map((e) => ({ ...(e.data as QuestionContent), flags: e.flags.map((f) => f.code), path: e.path }));
const secs = (r: R) => r.elements.filter((e) => e.kind === 'section').map((e) => e.data as SectionContent);
const fixture = (n: string) => new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, 'fixtures/engine', n)));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const docx = async (body: string, extra: Record<string, string> = {}) => { const z = new JSZip(); z.file('word/document.xml', `<w:document ${W}><w:body>${body}</w:body></w:document>`); for (const [k, v] of Object.entries(extra)) z.file(k, v); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }); };
const par = (t: string, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

describe('normalização sem perda', () => {
  it('limpa espaço, invisíveis e ligaduras e NÃO toca em x², ½, H₂O, ≤', () => {
    assert.deepEqual(normalizeLine('  e\u0301  ﬁm\u200B \u00A0de  x² + ½ ≤ H₂O '), { text: 'é fim de x² + ½ ≤ H₂O', ops: ['caracteres', 'caracteres-invisiveis', 'ligaduras', 'espacos'] });
  });
  it('hífen de quebra: o próprio documento decide; sem prova, junta e registra que não confirmou', () => {
    assert.equal(joinLines('a conca-', 'vidade da', false, new Set(['concavidade'])).text, 'a concavidade da');
    assert.equal(joinLines('o guarda-', 'chuva', false, new Set(['guarda-chuva'])).text, 'o guarda-chuva');
    assert.deepEqual(joinLines('a conca-', 'vidade', false, new Set()).ops, ['hifen-de-quebra-sem-confirmacao']);
    assert.equal(joinLines('de 5 -', '3 = 2', false, new Set()).text, 'de 5 - 3 = 2', 'sinal de menos não é hífen');
  });
  it('comparação ignora acento e pontuação, mas não números nem sinais', () => { assert.equal(compareKey('Função, É!'), compareKey('funcao e')); assert.notEqual(compareKey('juros de 2%'), compareKey('juros de 3%')); assert.notEqual(compareKey('x² + 1'), compareKey('x + 1')); });
  it('o texto bruto fica guardado ao lado do normalizado', async () => { const r = await read('Uma  linha   com espaços\ne outra linha.'); assert.equal(r.blocks[0]!.raw, 'Uma  linha   com espaços\ne outra linha.'); assert.equal(r.blocks[0]!.text, 'Uma linha com espaços e outra linha.'); });
});

describe('questões', () => {
  it('vários estilos de numeração e de alternativa', async () => {
    for (const [start, fmt] of [['QUESTÃO 7', 'A)'], ['Questão 7 -', 'a)'], ['Exercício 7:', '(A)'], ['7.', 'A.'], ['7)', '[A]'], ['07 -', 'A -']] as const) {
      const o = ['um', 'dois', 'três', 'quatro'].map((t, i) => `${fmt.replace(/a/i, (c) => String.fromCharCode(c.charCodeAt(0) + i))} ${t}`).join('\n'); const q = qs(await read(`${start} Qual é o valor?\n${o}`));
      assert.equal(q.length, 1, start + fmt); assert.equal(Number(q[0]!.number), 7); assert.equal(q[0]!.statement, 'Qual é o valor?', start); assert.deepEqual(q[0]!.options.map((x) => `${x.label}${x.text}`), ['Aum', 'Bdois', 'Ctrês', 'Dquatro'], start + fmt); assert.equal(q[0]!.correct, null, 'sem gabarito no texto, não inventa');
    }
  });
  it('letra sem pontuação (A texto) só vale em sequência; "A casa" no meio do texto não vira alternativa', async () => {
    const q = qs(await read('QUESTÃO 1\nObserve.\nA casa caiu ontem e ninguém viu.\nO que ocorreu?\nA nada\nB pouco\nC muito\nD tudo\nE sempre'));
    assert.deepEqual(q[0]!.options.map((o) => o.text), ['nada', 'pouco', 'muito', 'tudo', 'sempre']); assert.match(q[0]!.statement, /A casa caiu ontem/);
  });
  it('alternativas na mesma linha, e continuação em outra linha', async () => {
    assert.deepEqual(splitInlineOptions('Some: a) 1 b) 2 c) 3 d) 4'), ['Some:', 'a) 1', 'b) 2', 'c) 3', 'd) 4']); assert.equal(splitInlineOptions('ver item a) e item c)'), null);
    const q = qs(await read('1. Quanto?\nA) um texto que\ncontinua aqui\nB) dois\nC) três\nD) quatro')); assert.equal(q[0]!.options[0]!.text, 'um texto que continua aqui');
  });
  it('alíneas de lei e "E. coli" NÃO são alternativas', async () => {
    const r = await read('2.1 Requisitos\n\nSão requisitos do ato:\na) competência;\nb) finalidade;\nc) forma;\nd) motivo.\n\nA bactéria E. coli vive no intestino e não é uma alternativa de questão.'); assert.equal(qs(r).length, 0); assert.equal(secs(r)[0]!.parts.filter((p) => p.type === 'list_item').length, 4);
  });
  it('gabarito: junto, marcado, em tabela, por extenso; letra inexistente, conflito e anulada viram aviso', async () => {
    const o = '\nA) um\nB) dois\nC) três\nD) quatro'; const one = async (s: string) => qs(await read(s))[0]!;
    assert.equal((await one(`1. X?${o}\nGabarito: C`)).correct, 2); assert.equal((await one(`1. X?${o}\nResposta: letra B`)).correct, 1); assert.equal((await one('1. X?\nA) um\nB) dois (correta)\nC) três\nD) quatro')).correct, 1);
    const bad = await one(`1. X?${o}\nGabarito: E`); assert.equal(bad.correct, null); assert.deepEqual(bad.flags, ['key_mismatch']);
    const two = await one(`1. X?${o}\nGabarito: B\n\nGABARITO\n1. C`); assert.equal(two.correct, null); assert.deepEqual(two.flags, ['key_conflict']);
    const nul = await one(`1. X?${o}\n\nGABARITO\n1. ANULADA`); assert.equal(nul.correct, null); assert.deepEqual(nul.flags, ['annulled']);
  });
  it('número repetido (provas de línguas): o gabarito não é associado a nenhuma', async () => {
    const o = '\nA) um\nB) dois\nC) três\nD) quatro\n\n'; const q = qs(await read(`QUESTÃO 1\nInglês?${o}QUESTÃO 1\nEspanhol?${o}GABARITO\n1. C`)); assert.deepEqual(q.map((x) => x.correct), [null, null]); assert.ok(q.every((x) => x.flags.includes('ambiguous_key')));
  });
  it('numeração que recomeça por capítulo usa o gabarito do próprio capítulo', async () => {
    const o = '\nA) um\nB) dois\nC) três\nD) quatro\n\n'; const q = qs(await read(`QUESTÃO 1\nPrimeira?${o}GABARITO\n1. A\n\nQUESTÃO 1\nSegunda?${o}GABARITO\n1. D`)); assert.deepEqual(q.map((x) => x.correct), [0, 3]);
  });
  it('gabarito citando questão que não existe avisa no documento', async () => assert.equal((await read('1. X?\nA) um\nB) dois\nC) três\nD) quatro\n\nGABARITO\n1. A\n9. B')).flags[0]!.code, 'orphan_key'));
  it('"Resposta: A fotossíntese…" é resposta escrita, não a letra A', async () => { const q = qs(await read('EXERCÍCIOS\n\n1. Explique o processo.\nResposta: A fotossíntese converte luz em energia.'))[0]!; assert.equal(q.kind, 'discursive'); assert.equal(q.answer, 'A fotossíntese converte luz em energia.'); assert.equal(q.correct, null); });
  it('negrito numa só alternativa é PISTA, nunca gabarito', async () => { const q = qs(await read('**QUESTÃO 1**\n\nQuanto?\n\nA) um\n\n**B) dois**\n\nC) três\n\nD) quatro', 'md'))[0]!; assert.equal(q.correct, null); assert.ok(q.flags.includes('bold_option')); });
  it('certo ou errado, texto de apoio, fonte, comentário e texto solto', async () => {
    const r = await read('Texto para as questões 1 e 2.\nA loja vende a prazo, com juros de 2% ao mês, sem entrada e sem outras taxas para o cliente.\n\n1. (MODELO 2099) Quanto custa?\nA) um\nB) dois\nC) três\nD) quatro\nGabarito: A\nComentário: basta somar.\n\n2. Julgue: a taxa é mensal.\n( ) Certo ( ) Errado\nGabarito: Certo\n\n3. Outra?\nA) um\nB) dois\nC) três\nD) quatro\n\nTexto perdido.'); const [a, b, c] = qs(r);
    assert.equal(a!.source, 'MODELO 2099'); assert.equal(a!.explanation, 'basta somar.'); assert.match(a!.support, /loja vende/); assert.match(b!.support, /loja vende/); assert.equal(c!.support, ''); assert.deepEqual([b!.kind, b!.correct, b!.statement], ['judgment', 0, 'Julgue: a taxa é mensal.']); assert.equal(c!.leftover, 'Texto perdido.'); assert.ok(c!.flags.includes('leftover'));
  });
  it('gabarito comentado no fim alimenta gabarito e explicação', async () => { const o = '\nA) um\nB) dois\nC) três\nD) quatro\n\n'; const q = qs(await read(`QUESTÃO 1\nX?${o}QUESTÃO 2\nY?${o}GABARITO COMENTADO\n\n1. B. Comentário: porque sim.\n\nSegundo parágrafo.\n\n2. D. Outra razão.`)); assert.deepEqual(q.map((x) => [x.correct, x.explanation]), [[1, 'porque sim.\nSegundo parágrafo.'], [3, 'Outra razão.']]); });
  it('alternativa perdida (A, B, D, E ou A, C, D, E) nunca passa em silêncio', async () => { for (const l of ['ABDE', 'ACDE', 'BCDE']) { const q = qs(await read(`QUESTÃO 1\nQuanto?\n${[...l].map((x) => `${x}) opção ${x}`).join('\n')}\nGabarito: D`))[0]!; assert.deepEqual(q.options.map((o) => o.label), [...l], l); assert.ok(q.flags.includes('missing_option'), l); assert.equal(q.options[q.correct!]!.label, 'D'); } });
  it('gabarito perdido no meio do texto (questões grudadas): nenhum é associado', () => { const b = (text: string) => ({ kind: 'text' as const, raw: text, text, ops: [], page: 1, level: null, bold: false, gap: false, zone: 'body' as const }); const r = recognizeSpan([b('1. Primeira? GAB: B 2-) Segunda?'), b('A) um'), b('B) dois'), b('C) três'), b('D) quatro'), b('Gabarito: C')]); assert.equal(r.data.correct, null); assert.ok(r.flags.some((f) => f.code === 'embedded_key')); });
  it('pares número-letra só valem se o texto for quase só isso', () => { assert.equal(parseKeyPairs('1-A 2-B 3. C')!.size, 3); assert.equal(parseKeyPairs('Em 5 a 7 dias a planta cresce'), null); });
  it('nenhum texto do documento some: todo bloco do corpo aparece em algum elemento, título ou gabarito', async () => {
    const r = await read(fs.readFileSync(path.join(import.meta.dirname, 'fixtures/engine/misto.txt'), 'utf8')); const all = compareKey(JSON.stringify(r.elements.map((e) => [e.path, e.data])) + r.blocks.filter((b) => ['heading', 'answer_key', 'question', 'option'].includes(b.type)).map((b) => b.text).join(' ')) + ' comentario'; // o rótulo "Comentário:" vira o campo
    for (const b of r.blocks) if (b.zone === 'body') for (const w of compareKey(b.text).split(' ')) assert.ok(all.includes(w), `sumiu "${w}" (${b.type})`);
  });
  it('uma questão relida sozinha (separar/unir) dá o mesmo resultado', async () => { const d = await extractRaw(enc('1. X?\nA) um\nB) dois\nC) três\nD) quatro\nGabarito: D'), 'txt'); assert.equal(recognizeSpan(d.blocks).data.correct, 3); });
});

describe('estrutura do material', () => {
  it('hierarquia, definição, exemplo, observação, fórmula, tabela e referência, com o caminho de títulos', async () => {
    const r = await read('CAPÍTULO 2 - Juros\n\n2.1 Conceito\n\nJuros são chamados simples quando incidem sobre o capital.\n\nExemplo: 2% de 100 é 2.\n\nObs.: use a mesma unidade.\n\nM = C(1 + i t)\n\n2.1.1 Detalhe\n\nTexto suficiente para virar um trecho próprio do material.\n\nReferências\nSILVA, João. Matemática. São Paulo: Modelo, 2010.');
    assert.deepEqual(secs(r)[0]!.parts.map((p) => p.type), ['definition', 'example', 'note', 'formula']); assert.deepEqual(secs(r)[0]!.path, ['CAPÍTULO 2 - Juros']); assert.equal(secs(r)[1]!.title, 'Detalhe'); assert.equal(secs(r)[2]!.parts[0]!.type, 'reference');
    const h = r.blocks.findIndex((b) => b.text.startsWith('2.1.1')); assert.equal(r.blocks[h + 1]!.parent, h);
  });
  it('Markdown: título, tabela, negrito e código intacto', async () => { const r = await read('# Lista\n\n| x | y |\n|---|---|\n| 1 | **2** |\n\n```\nif (a  <  b) {}\n```\n\ntexto **forte**', 'md'); const p = secs(r)[0]!.parts; assert.equal(p[0]!.text, 'x | y\n1 | 2'); assert.ok(p.some((x) => x.text === 'texto forte')); assert.ok(r.blocks.some((b) => b.raw === 'if (a  <  b) {}')); });
});

describe('PDF', () => {
  it('duas colunas, cabeçalho e rodapé, expoente, índice, tabela, hífen de quebra e gabarito em tabela', async () => {
    const r = await read(fixture('duas-colunas.pdf'), 'pdf'); const q = qs(r); assert.equal(r.doc.pages, 3); assert.equal(r.doc.title, 'Funções do 2º grau');
    assert.deepEqual(q.map((x) => x.number), ['1', '2', '3', '4', '5', '6', '7', '8']); assert.ok(q.every((x) => x.options.length === 5 && x.statement.startsWith('Considere uma função') && x.statement.endsWith('função?'))); assert.deepEqual(q.map((x) => x.correct), [0, 1, 2, 3, 4, 0, null, 1]); assert.deepEqual(q[6]!.flags, ['annulled']);
    const s = secs(r).map((x) => x.parts.map((p) => p.text).join('\n')).join('\n'); assert.match(s, /ax² \+ bx \+ c/); assert.match(s, /H₂O/); assert.match(s, /concavidade/); assert.match(s, /x \| f\(x\) \| sinal\n0 \| 3 \| positivo/); assert.doesNotMatch(s, /Material de teste|CURSO MODELO/); assert.ok(r.blocks.filter((b) => b.zone !== 'body').length >= 6, 'cabeçalho e rodapé continuam guardados');
    assert.equal(r.elements.find((e) => e.kind === 'question')!.page, 2);
  });
  it('prova de 60 questões parecidas: alternativa no topo da página não é confundida com cabeçalho repetido', async () => { const q = qs(await read(fixture('prova-60.pdf'), 'pdf')); assert.equal(q.length, 60); assert.deepEqual(q.filter((x) => x.options.length !== 5 || x.correct !== Number(x.number) % 5 || x.flags.length).map((x) => x.number), []); });
  it('a mesma alternativa ("Nenhuma das anteriores") na mesma altura de várias páginas continua sendo alternativa', async () => { const q = qs(await read(fixture('topo-igual.pdf'), 'pdf')); assert.deepEqual(q.map((x) => x.options.map((o) => o.label).join('')), ['ABCDE', 'ABCDE', 'ABCDE']); });
  it('digitalizado, corrompido e disfarçado são recusados com motivo', async () => { await assert.rejects(extractRaw(fixture('digitalizado.pdf'), 'pdf'), /digitalizado/); await assert.rejects(extractRaw(enc('%PDF-1.4 lixo'), 'pdf'), /inválido ou corrompido/); assert.equal(detectFormat(enc('%PDF-1.4'), 'a.txt'), null); assert.equal(detectFormat(enc('texto'), 'a.pdf'), null); });
  it('leitura que passa do tempo é encerrada sem travar o app', async () => { await assert.rejects(extractIsolated(fixture('duas-colunas.pdf'), 'pdf', 5), /demorou demais/); assert.equal((await extractIsolated(fixture('duas-colunas.pdf'), 'pdf')).pages, 3); });
});

describe('Word', () => {
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%2)"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`; const num = (l: number) => `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="1"/></w:numPr>`;
  it('numeração automática (que não está no texto) é recuperada: questões e alternativas', async () => {
    const q = (n: string) => par(`Quanto é ${n}?`, num(0)) + ['um', 'dois', 'três', 'quatro'].map((t) => par(t, num(1))).join(''); const r = qs(await read(await docx(q('x') + q('y') + par('GABARITO') + par('1. B') + par('2. D'), { 'word/numbering.xml': numbering }), 'docx'));
    assert.deepEqual(r.map((x) => [x.number, x.statement, x.options.length, x.correct]), [['1', 'Quanto é x?', 4, 1], ['2', 'Quanto é y?', 4, 3]]);
  });
  it('títulos por estilo, expoente, equação, texto apagado fora, tabela e aviso de imagem', async () => {
    const r = await read(await docx(par('Juros', '<w:pStyle w:val="T1"/>') + `<w:p><w:r><w:t>Área: 5 m</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r><w:del><w:r><w:delText>APAGADO</w:delText></w:r></w:del><w:r><w:drawing/></w:r></w:p><w:p><m:oMath><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:r><m:t>=c</m:t></m:r></m:oMath></w:p><w:tbl><w:tr><w:tc>${par('x')}</w:tc><w:tc>${par('y')}</w:tc></w:tr></w:tbl>`, { 'word/styles.xml': `<w:styles ${W}><w:style w:styleId="T1"><w:name w:val="heading 1"/></w:style></w:styles>` }), 'docx');
    const t = r.blocks.map((b) => b.text); assert.equal(r.blocks[0]!.type, 'heading'); assert.ok(t.includes('Área: 5 m²')); assert.ok(t.includes('(a+b)/2=c')); assert.ok(t.includes('x | y')); assert.ok(!t.join().includes('APAGADO')); assert.match(r.doc.warnings[0]!, /imagem/); assert.ok(r.elements[0]!.flags.some((f) => f.code === 'image'));
  });
  it('recusa macro, DTD, caminho malicioso, zip corrompido e bomba de descompactação', async () => {
    await assert.rejects(read(await docx(par('x'), { 'word/vbaProject.bin': 'x' }), 'docx'), /macros/); const z = new JSZip(); z.file('word/document.xml', '<!DOCTYPE a [<!ENTITY b "c">]><w:document/>'); await assert.rejects(read(await z.generateAsync({ type: 'uint8array' }), 'docx'), ExtractError);
    await assert.rejects(read(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), 'docx'), /corrompido/); await assert.rejects(read(await docx(par('a'.repeat(31 * 1024 * 1024))), 'docx'), /grande demais/); const w = new JSZip(); w.file('xl/workbook.xml', '<a/>'); await assert.rejects(read(await w.generateAsync({ type: 'uint8array' }), 'docx'), /não parece/);
  });
});

describe('CSV, JSON e texto', () => {
  it('CSV: colunas em português ou inglês; gabarito em número é ambíguo e não é escolhido', async () => {
    const q = qs(await read('enunciado;alternativa_a;alternativa_b;alternativa_c;alternativa_d;gabarito\nQuanto?;1;2;3;4;C\nE agora?;1;2;3;4;2\nTexto?;um;dois;três;quatro;três\n', 'csv')); assert.deepEqual(q.map((x) => x.correct), [2, null, 2]); assert.deepEqual(q[1]!.flags, ['key_format']);
  });
  it('CSV sem enunciado entra como tabela, com aviso', async () => { const r = await read('ano;valor\n2020;5\n', 'csv'); assert.match(r.doc.warnings[0]!, /tabela/); assert.equal(secs(r)[0]!.parts[0]!.type, 'table'); });
  it('JSON: questões e seções; estrutura desconhecida é recusada com explicação', async () => { const r = await read(JSON.stringify({ titulo: 'Lista', secoes: [{ titulo: 'Juros', texto: 'Juros são definidos como a remuneração do capital.' }], questoes: [{ enunciado: 'X?', alternativas: ['1', '2', '3', '4'], gabarito: 'B' }] }), 'json'); assert.equal(qs(r)[0]!.correct, 1); assert.equal(secs(r)[0]!.title, 'Juros'); await assert.rejects(read('{"a":1}', 'json'), /estrutura esperada/); await assert.rejects(read('{', 'json'), /malformado/); });
  it('codificações: UTF-8 com BOM, windows-1252 e UTF-16; binário é recusado', () => { assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0xc3, 0xa9])), 'é'); assert.equal(decodeText(new Uint8Array([0xe9])), 'é'); assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0xe9, 0])), 'é'); assert.throws(() => decodeText(new Uint8Array([97, 0, 98])), /binário/); });
  it('mesma entrada, mesmo resultado; vazio é recusado', async () => { const f = fixture('duas-colunas.pdf'); const s = (r: R) => JSON.stringify([r.blocks, r.elements]); assert.equal(s(await read(f, 'pdf')), s(await read(f, 'pdf'))); await assert.rejects(read('  \n '), /Não foi encontrado texto/); });
  it('padrões não travam com texto hostil', async () => { const t = Date.now(); for (const s of ['1. ' + 'a) '.repeat(5000), 'Texto ' + 'questão '.repeat(8000), '(' + 'A 2019 '.repeat(8000), 'é '.repeat(40_000), '1-A '.repeat(8000), '( ) certo '.repeat(3000)]) await read(s); assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms`); });
});
