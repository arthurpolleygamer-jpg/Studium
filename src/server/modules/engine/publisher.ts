/** Elemento aprovado → RASCUNHO no CMS. Daí em diante vale o fluxo de sempre: outra pessoa revisa e publica. O motor nunca publica. */
import { transaction, type Db } from '../../db/connection';
import { HttpError, conflict } from '../../http/errors';
import { MAX_OPTIONS, MIN_OPTIONS } from '../../../shared/question-text';
import { recordAudit } from '../admin/audit';
import { createDraftIn, type Actor } from '../cms/revisions';
import { editable, getDocument } from './documents';
import { elementDocument, listElements, viewElement, type ElementView } from './elements';
import { recordEvent } from './history';
import type { QuestionContent, SectionContent } from './types';

/** O texto veio de um arquivo e vai para um campo Markdown: os símbolos precisam aparecer como símbolos ("2*3*4", "a_b"). "R$ 5" já é lido como dinheiro e fica como está. */
export const escapeMd = (t: string): string => t.replace(/([\\`*_[\]<>|~]|\$(?=\S))/g, '\\$1').replace(/^(\s*)([#+-]|\d+[.)])(\s)/gm, (_, a: string, m: string, b: string) => `${a}${/\d/.test(m) ? m.replace(/([.)])$/, '\\$1') : `\\${m}`}${b}`);
const lines = (t: string): string => escapeMd(t).split('\n').join('  \n');

export function questionDraft(q: QuestionContent, doc: { title: string; rights: string; origin: string }, lessonId: number | null, ownBank: number | null): Record<string, unknown> {
  const own = doc.rights === 'own'; const year = /\b(?:19|20)\d{2}\b/.exec(q.source)?.[0];
  return { ...(lessonId ? { lessonId } : {}), prompt: [q.support, q.statement].filter((x) => x.trim()).map(lines).join('\n\n'), explanation: q.explanation ? lines(q.explanation) : '', options: q.options.map((o) => escapeMd(o.text.replace(/\n/g, ' '))), correct: q.correct, source: (q.source || doc.origin || doc.title).slice(0, 200),
    origin: own ? 'authorial' : 'adapted', bankId: own ? ownBank : null, year: year ? Number(year) : null, difficulty: 'medio', referenceIds: [], mediaId: null };
}
export function sectionDraft(s: SectionContent, topicId: number): Record<string, unknown> {
  const blocks: { kind: 'text' | 'example' | 'callout'; body: string; mediaId: null }[] = [];
  for (const p of s.parts) {
    if (!p.text.trim()) continue; const kind = p.type === 'example' ? 'example' : p.type === 'note' || p.type === 'definition' ? 'callout' : 'text'; const rows = p.type === 'table' ? p.text.split('\n').map((r) => r.split(' | ').map(escapeMd)) : null; const w = rows ? Math.max(...rows.map((r) => r.length)) : 0; const row = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => r[i] ?? '').join(' | ')} |`;
    const body = rows ? [row(rows[0]!), row(Array(w).fill('---')), ...rows.slice(1).map(row)].join('\n') : p.type === 'list_item' ? `- ${escapeMd(p.text.replace(/^[-•*–—▪‣◦]\s+/, ''))}` : lines(p.text); const last = blocks[blocks.length - 1];
    if (last && last.kind === kind && kind === 'text' && last.body.length + body.length < 9000) last.body += (p.type === 'list_item' && last.body.split('\n').pop()!.startsWith('- ') ? '\n' : '\n\n') + body; else blocks.push({ kind, body, mediaId: null });
  }
  return { topicId, title: s.title.slice(0, 120), summary: '', xpReward: 20, blocks };
}
/** Por que este elemento ainda não pode virar rascunho (vazio = pode). */
export function sendProblems(e: ElementView): string[] {
  if (e.kind === 'section') return []; const q = e.data as QuestionContent; if (q.kind !== 'objective') return [`O app ainda não tem atividade ${q.kind === 'judgment' ? 'de certo ou errado' : 'discursiva'}. A questão fica guardada, aprovada.`];
  return q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS ? [`O app aceita questões com ${MIN_OPTIONS} ou ${MAX_OPTIONS} alternativas; esta tem ${q.options.length}.`] : [];
}
export function sendToCms(db: Db, actor: Actor, id: number, version: number, lessonId: number | null): ElementView {
  const docId = elementDocument(db, id); if (docId) editable(db, actor, docId); const e = viewElement(db, actor, id); const doc = getDocument(db, actor, e.documentId); if (e.version !== version) throw conflict('stale_version', 'Este elemento mudou enquanto você editava. Recarregue para ver a versão atual.'); if (e.status !== 'approved') throw conflict('not_approved', 'Aprove o elemento antes.');
  const no = sendProblems(e); if (no.length) throw conflict('not_supported', no.join(' ')); if (lessonId !== null && !db.prepare('SELECT 1 FROM lessons WHERE id = ?').get(lessonId)) throw new HttpError(400, 'invalid_lesson', 'Lição não encontrada.');
  const bank = (db.prepare("SELECT id FROM question_banks WHERE slug = 'autoral-studium'").get() as { id: number } | undefined)?.id ?? null; const topic = e.nodes.find((n) => n.role === 'primary')!.nodeId;
  transaction(db, () => {
    const rev = createDraftIn(db, actor, { entityType: e.kind === 'question' ? 'question' : 'lesson', entityId: null, data: e.kind === 'question' ? questionDraft(e.data as QuestionContent, doc, lessonId, bank) : sectionDraft(e.data as SectionContent, topic), note: `Material #${doc.id}${e.page ? `, página ${e.page}` : ''}` });
    db.prepare("UPDATE document_elements SET status = 'sent', revision_id = ?, version = version + 1 WHERE id = ?").run(rev.id, id); recordEvent(db, actor, doc.id, id, 'send', { after: { revision: rev.id } }); recordAudit(db, { actor, action: 'element.send', targetType: 'element', targetId: id, detail: { revisionId: rev.id } });
  }); return listElements(db, actor, e.documentId, id)[0]!;
}
