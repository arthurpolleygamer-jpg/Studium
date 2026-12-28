/** Que textos de cada elemento entram na classificação, e com que papel. */
import type { Db } from '../../db/connection';
import type { Field } from './classify';
import type { QuestionContent, SectionContent } from './types';

export interface Classifiable { id: number; documentId: number; subjectId: number; fields: Field[] }
export function fieldsOf(kind: string, data: QuestionContent | SectionContent, path: string[]): Field[] {
  const out: Field[] = []; const push = (where: Field['where'], text: string) => { if (text.trim()) out.push({ where, text }); };
  if (kind === 'question') { const q = data as QuestionContent; push('enunciado', q.statement); push('apoio', q.support); push('alternativas', q.kind === 'objective' ? q.options.map((o) => o.text).join(' ; ') : ''); push('explicação', q.explanation); push('título', path.join(' ; ')); }
  else { const s = data as SectionContent; push('título', s.title); push('texto', s.parts.filter((p) => p.type !== 'reference').map((p) => p.text).join('\n')); }
  return out;
}
/** `all`: inclui os que já viraram rascunho (para medir impacto e regressão). */
export function classifiableElements(db: Db, documentId?: number, all = false): Classifiable[] {
  return (db.prepare("SELECT e.id, e.document_id, e.kind, e.path, COALESCE(e.edited, e.recognized) data, d.subject_id FROM document_elements e JOIN source_documents d ON d.id = e.document_id WHERE (e.status IN ('pending', 'approved') OR (? AND e.status = 'sent')) AND (? IS NULL OR e.document_id = ?) ORDER BY e.id").all(all ? 1 : 0, documentId ?? null, documentId ?? null) as Record<string, any>[])
    .map((r) => ({ id: r['id'], documentId: r['document_id'], subjectId: r['subject_id'], fields: fieldsOf(r['kind'], JSON.parse(r['data']), JSON.parse(r['path'])) }));
}

