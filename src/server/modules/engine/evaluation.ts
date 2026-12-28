/**
 * Avaliação do motor contra resultados esperados escritos por pessoas. Quatro medidas SEPARADAS, sem nota geral:
 * extração, estrutura, classificação e duplicidade. Função pura: recebe o que o motor leu e o que era esperado.
 */
import { classify, type Classification, type Dictionary, type Rule, type Settings } from './classify';
import { fieldsOf } from './classifiable';
import { compare, questionPrint } from './duplicates';
import { compareKey } from './normalize';
import type { QuestionContent, RawDocument, Recognition, SectionContent } from './types';

export interface ExpectedQuestion { number: string; kind: QuestionContent['kind']; statement: string; options: string[]; key: string | null; /** nulo = o certo é ficar pendente */ topic: string | null; alsoOk?: string[]; explanation?: string; answer?: string; image?: boolean }
export interface Expected { file: string; review: string; headings: string[]; paragraphs: string[]; tables: string[][][]; formulas: string[]; questions: ExpectedQuestion[]; sections?: { title: string; topic: string | null }[]; duplicates: { a: string; b: string; match: string }[] }
export interface Tally { expected: number; ok: number; wrong: string[] }
export interface Evaluation {
  extraction: { blocks: number; headings: Tally; paragraphs: Tally; tables: Tally; formulas: Tally; lost: string[] };
  structure: { questions: Tally & { extra: string[] }; boundaries: Tally; options: Tally; keys: Tally; /** gabarito que o documento não dá. TEM de ser vazio. */ invented: string[]; explanations: Tally; flagged: number };
  classification: { right: number; wrong: string[]; pendingRight: number; pendingWithCandidate: number; pendingWithout: number; trace: Trace[] };
  duplicates: { expected: number; found: number; missed: string[]; unexpected: string[]; pairs: { a: string; b: string; match: string; score: number; note: string }[] };
}
export interface Trace { item: string; expected: string | null; status: 'suggested' | 'pending'; suggested: string | null; reason: string; candidates: { topic: string; score: number; eliminated: boolean; terms: string[] }[] }

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim(); const tally = (): Tally => ({ expected: 0, ok: 0, wrong: [] }); const cut = (s: string) => (s.length > 90 ? `${s.slice(0, 89)}…` : s);
/** Igual para quem lê: ignora só espaço e tipo de traço ou aspas. Expoente, sinal, acento e número contam. */
const same = (a: string, b: string) => { const n = (s: string) => tidy(s).replace(/[−–—]/g, '-').replace(/[“”]/g, '"').replace(/∆/g, 'Δ').replace(/\s*([=+√/→⇌²³₂-])\s*/g, '$1'); return n(a) === n(b); };
const hit = (t: Tally, ok: boolean, why: string) => { t.expected++; if (ok) t.ok++; else t.wrong.push(why); };

export function evaluate(doc: RawDocument, r: Recognition, e: Expected, ctx: { dict: Dictionary; rules: readonly Rule[]; settings: Settings; /** id → identificador do assunto */ slugs: ReadonlyMap<number, string> }): Evaluation {
  const body = r.blocks.filter((b) => b.zone === 'body'); const texts = [...body.map((b) => b.text), ...r.elements.flatMap((x) => (x.kind === 'section' ? x.data.parts.map((p) => p.text) : []))]; const allKey = compareKey(body.map((b) => (b.record ? b.raw : b.text)).join(' '));
  const near = (s: string) => { const k = compareKey(s); return texts.find((t) => compareKey(t).includes(k)) ?? ''; };
  const headings = tally(); for (const h of e.headings) hit(headings, r.blocks.some((b) => b.type === 'heading' && same(b.text.replace(/^(?:\d+(?:\.\d+)*\.?|cap[íi]tulo\s+\d+)\s+/i, ''), h)), `título não reconhecido: ${h}`);
  const paragraphs = tally(); const clean = (t: string) => t.replace(/^(?:[-•*–▪]|\d+[.)])\s+/, ''); for (const p of e.paragraphs) hit(paragraphs, texts.some((t) => same(clean(t), p)), `${near(p) ? 'alterado ou grudado' : 'não encontrado'}: ${cut(p)}`);
  const tables = tally(); for (const t of e.tables) hit(tables, body.some((b) => b.cells && JSON.stringify(b.cells) === JSON.stringify(t)), `tabela não reconhecida: ${cut(t[0]!.join(' | '))}`);
  const formulas = tally(); for (const f of e.formulas) hit(formulas, texts.some((t) => same(t, f)), `fórmula diferente: esperado ${f}`);
  const lost: string[] = []; const words = [...e.headings, ...e.paragraphs, ...e.questions.flatMap((q) => [q.statement, ...(q.kind === 'judgment' ? [] : q.options)])].flatMap((s) => compareKey(s).split(' ')).filter((x) => /^\p{L}{3,}$/u.test(x)); for (const x of new Set(words)) if (!` ${allKey} `.includes(` ${x} `) && !allKey.includes(x)) lost.push(x);

  const got = r.elements.flatMap((x) => (x.kind === 'question' ? [{ ...x.data, flags: x.flags, path: x.path }] : [])); const used = new Set<number>(); const pair = new Map<ExpectedQuestion, (typeof got)[number]>();
  for (const q of e.questions) { const words = new Set(compareKey(q.statement).split(' ')); let best = -1; let top = 0.5; got.forEach((g, i) => { if (used.has(i)) return; const w = new Set(compareKey(`${g.statement} ${g.options.map((o) => o.text).join(' ')}`).split(' ')); const s = [...words].filter((x) => w.has(x)).length / words.size + (g.number !== null && Number(g.number) === Number(q.number) ? 0.3 : 0); if (s > top) { top = s; best = i; } }); if (best >= 0) { used.add(best); pair.set(q, got[best]!); } }
  const questions = { ...tally(), extra: got.filter((_, i) => !used.has(i)).map((g) => cut(g.statement)) }; const boundaries = tally(); const options = tally(); const keys = tally(); const explanations = tally(); const invented: string[] = [];
  for (const q of e.questions) {
    const g = pair.get(q); hit(questions, g !== undefined && g.kind === q.kind, `questão ${q.number}: ${g ? `lida como ${g.kind}` : 'não identificada'}`); if (!g) continue;
    hit(boundaries, same(g.statement, q.statement) && !g.leftover, `questão ${q.number}: lido "${cut(tidy(g.statement))}"${g.leftover ? ` e sobrou "${cut(g.leftover)}"` : ''}`);
    q.options.forEach((o, i) => hit(options, g.options.length === q.options.length && same(g.options[i]!.text, o), `questão ${q.number}, alternativa ${i + 1}: ${g.options[i] ? `lido "${cut(g.options[i]!.text)}"` : 'ausente'}`));
    const k = g.correct === null ? null : g.options[g.correct]?.label ?? null; if (q.key !== null) hit(keys, k === q.key, `questão ${q.number}: esperado ${q.key}, lido ${k ?? 'nenhum'}`); else if (k !== null) invented.push(`questão ${q.number}: ${k}`);
    if (q.explanation) hit(explanations, same(g.explanation, q.explanation), `questão ${q.number}: explicação lida "${cut(g.explanation)}"`); if (q.answer) hit(explanations, same(g.answer, q.answer), `questão ${q.number}: resposta lida "${cut(g.answer)}"`);
  }

  const cl: Evaluation['classification'] = { right: 0, wrong: [], pendingRight: 0, pendingWithCandidate: 0, pendingWithout: 0, trace: [] }; const slug = (id: number) => ctx.slugs.get(id) ?? String(id);
  const judge = (item: string, topic: string | null, also: string[], c: Classification) => {
    const s = c.primary === null ? null : slug(c.primary); const ok = topic === null ? [] : [topic, ...also]; if (s !== null) { if (ok.includes(s)) cl.right++; else cl.wrong.push(`${item}: sugeriu ${s}, esperado ${topic ?? 'ficar pendente'}`); } else if (topic === null) cl.pendingRight++; else if (c.candidates.some((x) => !x.eliminated && ok.includes(slug(x.nodeId)))) cl.pendingWithCandidate++; else cl.pendingWithout++;
    cl.trace.push({ item, expected: topic, status: c.status, suggested: s, reason: c.reason, candidates: c.candidates.map((x) => ({ topic: slug(x.nodeId), score: x.score, eliminated: x.eliminated, terms: x.evidence.map((v) => `${v.kind}: ${v.term} (${v.where}, ${v.points})`) })) });
  };
  for (const [q, g] of pair) judge(`questão ${q.number}`, q.topic, q.alsoOk ?? [], classify(fieldsOf('question', g, g.path), ctx.dict, ctx.rules, ctx.settings));
  for (const s of e.sections ?? []) { const x = r.elements.find((y) => y.kind === 'section' && same(y.data.title, s.title)); if (x) judge(`trecho ${s.title}`, s.topic, [], classify(fieldsOf('section', x.data as SectionContent, x.path), ctx.dict, ctx.rules, ctx.settings)); }

  const prints = got.map((g) => questionPrint(g.number ?? '?', g)); const pairs: Evaluation['duplicates']['pairs'] = []; for (let i = 0; i < prints.length; i++) for (let j = i + 1; j < prints.length; j++) { const c = compare(prints[i]!, prints[j]!); if (c) pairs.push({ a: prints[i]!.ref, b: prints[j]!.ref, ...c }); }
  const wanted = (p: { a: string; b: string; match: string }) => e.duplicates.some((d) => d.a === p.a && d.b === p.b && d.match === p.match);
  return {
    extraction: { blocks: doc.blocks.length, headings, paragraphs, tables, formulas, lost }, structure: { questions, boundaries, options, keys, invented, explanations, flagged: got.filter((g) => g.flags.length).length }, classification: cl,
    duplicates: { expected: e.duplicates.length, found: pairs.filter(wanted).length, missed: e.duplicates.filter((d) => !pairs.some((p) => p.a === d.a && p.b === d.b && p.match === d.match)).map((d) => `${d.a} e ${d.b}`), unexpected: pairs.filter((p) => !wanted(p)).map((p) => `${p.a} e ${p.b} (${p.match}, ${p.score})`), pairs },
  };
}
