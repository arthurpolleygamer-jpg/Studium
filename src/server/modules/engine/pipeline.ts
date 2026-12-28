/**
 * O caminho do documento: recebido → na fila → em processamento → extraído → estruturado → classificado → pendente de revisão.
 * Cada etapa grava tudo numa transação e parte do que a anterior gravou: se o servidor cair, retoma da última etapa pronta, sem duplicar.
 */
import { transaction, type Db } from '../../db/connection';
import { classifiableElements, type Classifiable } from './classifiable';
import { classify } from './classify';
import { loadEngine } from './knowledge';
import { fingerprint, PrintIndex, questionPrint, sectionPrint, sha, type Fingerprinted } from './duplicates';
import { finishRun, openRun, recordEvent } from './history';
import { ENGINE_VERSION } from './version';
import { extractIsolated, recognizeIsolated, stopWorkers } from './isolated';
import { compareKey } from './normalize';
import { ExtractError, type ElementDraft, type Flag, type Format, type QuestionContent, type RawBlock, type SectionContent, type StructBlock } from './types';

const now = () => new Date().toISOString();
export const MAX_ATTEMPTS = 3;
interface DocRow { id: number; status: string; format: Format; attempts: number; doc_title: string | null }
const load = (db: Db, id: number) => db.prepare('SELECT id, status, format, attempts, doc_title FROM source_documents WHERE id = ?').get(id) as unknown as DocRow | undefined;
const setStatus = (db: Db, id: number, status: string, error: string | null = null) => db.prepare('UPDATE source_documents SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(status, error, now(), id);

export function loadBlocks(db: Db, id: number, from = 0, to = Number.MAX_SAFE_INTEGER): (StructBlock & { sequence: number })[] {
  return (db.prepare('SELECT b.sequence, b.block_type, b.raw_text, b.normalized_text, b.page_number, b.metadata, p.sequence parent FROM document_blocks b LEFT JOIN document_blocks p ON p.id = b.parent_block_id WHERE b.document_id = ? AND b.sequence BETWEEN ? AND ? ORDER BY b.sequence').all(id, from, to) as Record<string, any>[])
    .map((r) => ({ ...(JSON.parse(r['metadata']) as object), sequence: r['sequence'], type: r['block_type'], raw: r['raw_text'], text: r['normalized_text'], page: r['page_number'], parent: r['parent'] }) as StructBlock & { sequence: number });
}
function saveBlocks(db: Db, id: number, blocks: readonly RawBlock[]): void {
  db.prepare('DELETE FROM document_blocks WHERE document_id = ?').run(id); const ins = db.prepare("INSERT INTO document_blocks (document_id, sequence, block_type, raw_text, normalized_text, page_number, metadata) VALUES (?, ?, 'paragraph', ?, ?, ?, ?)");
  blocks.forEach((b, i) => { const { raw, text, page, ...meta } = b; ins.run(id, i, raw, text, page, JSON.stringify(meta)); });
}

/** Elemento em que uma pessoa mexeu (corrigiu, decidiu, enviou). Reprocessar nunca passa por cima. */
const TOUCHED = "(human = 1 OR status <> 'pending')";
export const touchedCount = (db: Db, id: number): number => (db.prepare(`SELECT COUNT(*) n FROM document_elements WHERE document_id = ? AND ${TOUCHED}`).get(id) as { n: number }).n;
export const printOf = (ref: string, kind: string, data: unknown): Fingerprinted => (kind === 'question' ? questionPrint(ref, data as QuestionContent) : sectionPrint(ref, data as SectionContent));

export function insertElement(db: Db, docId: number, e: ElementDraft, human = 0, base = 0): number {
  return Number(db.prepare('INSERT INTO document_elements (document_id, kind, first_seq, last_seq, page_number, path, recognized, flags, human, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(docId, e.kind, e.first + base, e.last + base, e.page, JSON.stringify(e.path), JSON.stringify(e.data), JSON.stringify(e.flags), human, fingerprint(printOf('', e.kind, e.data))).lastInsertRowid);
}

/** Grava sugestão e candidatos. A escolha de uma pessoa (`confirmed`) nunca é trocada. */
export function classifyElements(db: Db, list: readonly Classifiable[]): void {
  const e = loadEngine(db); const confirmed = db.prepare("SELECT class_status = 'confirmed' c FROM document_elements WHERE id = ?"); const wipe = db.prepare("DELETE FROM element_nodes WHERE element_id = ? AND origin = 'engine'"); const subjectOf = db.prepare('SELECT subject_id s FROM curriculum_nodes WHERE id = ?');
  const ins = db.prepare("INSERT OR IGNORE INTO element_nodes (element_id, node_id, role, origin, score, evidence) VALUES (?, ?, ?, 'engine', ?, ?)"); const upd = db.prepare('UPDATE document_elements SET class_status = ?, class_reason = ? WHERE id = ?');
  for (const el of list) {
    const human = (confirmed.get(el.id) as { c: number }).c === 1; let c = classify(el.fields, e.dict, e.rules, e.settings);
    if (c.primary !== null && (subjectOf.get(c.primary) as { s: number }).s !== el.subjectId) c = { ...c, status: 'pending', reason: 'O assunto mais provável é de outra disciplina, diferente da informada no envio.', primary: null, secondary: [] };
    wipe.run(el.id); for (const k of c.candidates) ins.run(el.id, k.nodeId, human ? (k.eliminated ? 'eliminated' : 'candidate') : k.nodeId === c.primary ? 'primary' : c.secondary.includes(k.nodeId) ? 'secondary' : k.eliminated ? 'eliminated' : 'candidate', k.score, JSON.stringify(k.evidence));
    if (!human) upd.run(c.status, c.reason, el.id);
  }
}

/** Compara com os outros materiais, com o conteúdo do app e com os rascunhos abertos. Decisões já tomadas ficam. */
export function findDuplicates(db: Db, documentId: number, only?: ReadonlySet<number>): void {
  const index = new PrintIndex(); const mine: { id: number; p: Fingerprinted }[] = [];
  for (const r of db.prepare("SELECT id, document_id, kind, COALESCE(edited, recognized) data FROM document_elements WHERE status <> 'rejected' ORDER BY id").all() as { id: number; document_id: number; kind: string; data: string }[]) { const p = printOf(`element:${r.id}`, r.kind, JSON.parse(r.data)); index.add(p); if (r.document_id === documentId && (!only || only.has(r.id))) mine.push({ id: r.id, p }); }
  const sent = new Set((db.prepare('SELECT revision_id r FROM document_elements WHERE revision_id IS NOT NULL').all() as { r: number }[]).map((x) => x.r)); // o rascunho que saiu de um elemento não é "outra" questão
  const fromSent = new Set((db.prepare("SELECT r.entity_type || ':' || r.entity_id k FROM document_elements e JOIN cms_revisions r ON r.id = e.revision_id WHERE r.entity_id IS NOT NULL").all() as { k: string }[]).map((x) => x.k));
  const opts = new Map<number, string[]>(); for (const o of db.prepare('SELECT question_id q, label FROM question_options ORDER BY question_id, position').all() as { q: number; label: string }[]) (opts.get(o.q) ?? opts.set(o.q, []).get(o.q)!).push(o.label);
  const asQ = (statement: string, options: string[]) => ({ statement, options: options.map((text) => ({ label: '', text })) });
  for (const q of db.prepare('SELECT id, prompt FROM questions').all() as { id: number; prompt: string }[]) if (!fromSent.has(`question:${q.id}`)) index.add(questionPrint(`question:${q.id}`, asQ(q.prompt, opts.get(q.id) ?? [])));
  for (const l of db.prepare("SELECT lesson_id id, group_concat(body, char(10)) t FROM (SELECT lesson_id, body FROM lesson_blocks ORDER BY lesson_id, position) GROUP BY lesson_id").all() as { id: number; t: string }[]) if (!fromSent.has(`lesson:${l.id}`) && l.t.trim()) index.add(sectionPrint(`lesson:${l.id}`, { parts: [{ type: 'paragraph', text: l.t }] }));
  for (const r of db.prepare("SELECT id, data FROM cms_revisions WHERE entity_type = 'question' AND status IN ('draft', 'in_review', 'approved') AND entity_id IS NULL").all() as { id: number; data: string }[]) { if (sent.has(r.id)) continue; const d = JSON.parse(r.data) as { prompt?: string; options?: string[] }; if (typeof d.prompt === 'string' && d.prompt) index.add(questionPrint(`revision:${r.id}`, asQ(d.prompt, Array.isArray(d.options) ? d.options.map(String) : []))); }
  const wipe = db.prepare('DELETE FROM element_duplicates WHERE element_id = ? AND decision IS NULL'); const ins = db.prepare('INSERT OR IGNORE INTO element_duplicates (element_id, other_kind, other_id, match, score, note) VALUES (?, ?, ?, ?, ?, ?)');
  for (const m of mine) { wipe.run(m.id); for (const h of index.search(m.p)) { const [k, i] = h.ref.split(':'); ins.run(m.id, k!, Number(i), h.match, h.score, h.note); } }
}

/**
 * O arquivo foi relido e os blocos mudaram de lugar. Os itens em que alguém mexeu são reencontrados pelo TEXTO do começo e do fim;
 * o que não for achado fica como está, com um aviso, em vez de apontar para o lugar errado.
 */
function relocate(db: Db, id: number, kept: { id: number; f: number; l: number }[], old: RawBlock[], fresh: readonly RawBlock[]): void {
  const keys = fresh.map((b) => compareKey(b.text)); const find = (o: RawBlock | undefined, near: number, end: boolean): number | null => { const k = compareKey(o?.text ?? ''); if (!k) return null; const probe = end ? k.slice(-40) : k.slice(0, 40); let best: number | null = null; keys.forEach((x, i) => { if ((x === k || x.includes(probe) || (x.length > 12 && k.includes(x) && (end ? k.endsWith(x) : k.startsWith(x)))) && (best === null || Math.abs(i - near) < Math.abs(best - near))) best = i; }); return best; };
  const up = db.prepare('UPDATE document_elements SET first_seq = ?, last_seq = ?, page_number = ?, flags = ? WHERE id = ?'); const flagsOf = db.prepare('SELECT flags f FROM document_elements WHERE id = ?'); const ratio = fresh.length / Math.max(1, old.length);
  for (const e of kept) {
    const a = find(old[e.f], e.f * ratio, false); const z = find(old[e.l], (a ?? e.f * ratio) + (e.l - e.f), true); const flags = (JSON.parse((flagsOf.get(e.id) as { f: string }).f) as Flag[]).filter((x) => x.code !== 'moved');
    if (a !== null && z !== null && z >= a) up.run(a, z, fresh[a]!.page, JSON.stringify(flags), e.id); else { const at = Math.min(fresh.length - 1, Math.round(e.f * ratio)); up.run(at, at, fresh[at]?.page ?? null, JSON.stringify([...flags, { code: 'moved', message: 'O arquivo foi relido e a posição deste item não foi reencontrada. Confira se há outro igual.' }]), e.id); }
    recordEvent(db, null, id, e.id, 'relocate', { before: { first: e.f, last: e.l }, after: { first: a, last: z } });
  }
}

/** Executa as etapas que faltam. Devolve quando o documento está pronto para revisão ou falhou. */
export async function processDocument(db: Db, id: number): Promise<void> {
  let doc = load(db, id); if (!doc || ['needs_review', 'rejected', 'failed'].includes(doc.status)) return;
  const run = openRun(db, id); if (doc.attempts >= MAX_ATTEMPTS) { finishRun(db, run, id, 'interrompido'); setStatus(db, id, 'failed', `O processamento foi interrompido ${MAX_ATTEMPTS} vezes. Peça um novo processamento ou envie o arquivo em partes.`); return; }
  db.prepare('UPDATE source_documents SET attempts = attempts + 1 WHERE id = ?').run(id);
  try {
    if (['received', 'queued', 'processing'].includes(doc.status)) {
      setStatus(db, id, 'processing'); const bytes = (db.prepare('SELECT data FROM source_documents WHERE id = ?').get(id) as { data: Uint8Array }).data; const raw = await extractIsolated(bytes, doc.format);
      transaction(db, () => {
        const textSha = sha(raw.blocks.map((b) => compareKey(b.text)).join('\n')); const kept = db.prepare(`SELECT id, first_seq f, last_seq l FROM document_elements WHERE document_id = ? AND ${TOUCHED}`).all(id) as { id: number; f: number; l: number }[]; const old = kept.length ? loadBlocks(db, id) : []; saveBlocks(db, id, raw.blocks); relocate(db, id, kept, old, raw.blocks);
        db.prepare('UPDATE source_documents SET pages = ?, doc_title = ?, warnings = ?, text_sha256 = ?, extractor_version = ? WHERE id = ?').run(raw.pages, raw.title?.slice(0, 300) ?? null, JSON.stringify(raw.warnings), textSha, ENGINE_VERSION, id); setStatus(db, id, 'extracted');
      }); doc = load(db, id)!;
    }
    if (doc.status === 'extracted') {
      const blocks = loadBlocks(db, id); const r = await recognizeIsolated(blocks.map(({ sequence: _s, type: _t, parent: _p, ...b }) => b), doc.doc_title);
      transaction(db, () => {
        const ids = new Map((db.prepare('SELECT id, sequence FROM document_blocks WHERE document_id = ?').all(id) as { id: number; sequence: number }[]).map((b) => [b.sequence, b.id])); const up = db.prepare('UPDATE document_blocks SET block_type = ?, parent_block_id = ? WHERE document_id = ? AND sequence = ?');
        r.blocks.forEach((b, i) => up.run(b.type, b.parent === null ? null : ids.get(b.parent)!, id, i));
        db.prepare(`DELETE FROM document_elements WHERE document_id = ? AND NOT ${TOUCHED}`).run(id);
        const kept = db.prepare('SELECT kind, first_seq f, last_seq l FROM document_elements WHERE document_id = ?').all(id) as { kind: string; f: number; l: number }[];
        // questão nova que pisa numa preservada não entra; trecho de conteúdo é identificado pelo bloco em que começa
        for (const e of r.elements) if (!kept.some((k) => k.kind === e.kind && (e.kind === 'question' ? e.first <= k.l && e.last >= k.f : e.first === k.f))) insertElement(db, id, e);
        const same = db.prepare('SELECT o.id FROM source_documents d JOIN source_documents o ON o.text_sha256 = d.text_sha256 AND o.id <> d.id WHERE d.id = ? ORDER BY o.id LIMIT 1').get(id) as { id: number } | undefined;
        const flags = [...r.flags, ...(same ? [{ code: 'same_text', message: `O texto é igual ao do material #${same.id}, enviado em outro arquivo.` }] : []), ...(r.elements.length ? [] : [{ code: 'nothing', message: 'Nenhuma questão ou trecho de conteúdo foi reconhecido neste documento.' }])];
        db.prepare('UPDATE source_documents SET flags = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(flags), id); setStatus(db, id, 'structured');
      }); doc = load(db, id)!;
    }
    if (doc.status === 'structured') { transaction(db, () => { classifyElements(db, classifiableElements(db, id)); setStatus(db, id, 'classified'); }); doc = load(db, id)!; }
    if (doc.status === 'classified') transaction(db, () => { findDuplicates(db, id); setStatus(db, id, 'needs_review'); db.prepare('UPDATE source_documents SET attempts = 0 WHERE id = ?').run(id); finishRun(db, run, id, null); });
  } catch (e) {
    if (e instanceof ExtractError) { transaction(db, () => { finishRun(db, run, id, e.message); setStatus(db, id, 'failed', e.message); }); return; }
    console.error(`[motor] documento ${id}:`, e); finishRun(db, run, id, 'erro interno'); setStatus(db, id, 'failed', 'Erro interno ao processar. O arquivo original está guardado; tente processar de novo.');
  }
}

/** Fila simples, um documento por vez. O estado verdadeiro está no banco; isto é só a ordem de execução. */
export class EngineQueue {
  private waiting: number[] = []; private active: Promise<void> | null = null; private stopped = false; private done = new Map<number, (() => void)[]>();
  constructor(private db: Db) {}
  enqueue(id: number): void { if (this.stopped || this.waiting.includes(id)) return; this.waiting.push(id); this.active ??= this.run(); }
  private async run(): Promise<void> {
    await Promise.resolve();
    while (this.waiting.length && !this.stopped) { const id = this.waiting[0]!; try { await processDocument(this.db, id); } catch (e) { if (!this.stopped) console.error('[motor]', e); } this.waiting.shift(); this.done.get(id)?.forEach((f) => f()); this.done.delete(id); }
    this.active = null;
  }
  /** Espera o documento ficar pronto, até `ms`. */
  settled(id: number, ms: number): Promise<void> { if (!this.waiting.includes(id)) return Promise.resolve(); return new Promise((r) => { const t = setTimeout(r, ms); (this.done.get(id) ?? this.done.set(id, []).get(id)!).push(() => { clearTimeout(t); r(); }); }); }
  async idle(): Promise<void> { while (this.active) await this.active; }
  /** Na partida do servidor: retoma o que ficou pela metade. */
  resume(): number { const l = this.db.prepare("SELECT id FROM source_documents WHERE status IN ('received', 'queued', 'processing', 'extracted', 'structured', 'classified') ORDER BY id").all() as { id: number }[]; l.forEach((d) => this.enqueue(d.id)); return l.length; }
  stop(): void { this.stopped = true; this.waiting = []; stopWorkers(); }
}
const queues = new WeakMap<Db, EngineQueue>();
export const engineQueue = (db: Db): EngineQueue => queues.get(db) ?? queues.set(db, new EngineQueue(db)).get(db)!;
