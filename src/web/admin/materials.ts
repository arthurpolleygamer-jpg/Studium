/** Tipos e nomes em português das telas de materiais. */
export interface Flag { code: string; message: string }
export type DocStatus = 'received' | 'queued' | 'processing' | 'extracted' | 'structured' | 'classified' | 'needs_review' | 'approved' | 'published' | 'rejected' | 'failed';
export type Stage = 'auto_classified' | 'awaiting_review' | 'reviewed' | 'approved' | 'in_cms' | 'published' | 'returned' | 'rejected';
export const STAGE: Record<Stage, string> = { auto_classified: 'Classificado automaticamente', awaiting_review: 'Aguardando revisão', reviewed: 'Revisado', approved: 'Aprovado', in_cms: 'Rascunho no CMS', published: 'Publicado', returned: 'Devolvido pelo CMS', rejected: 'Rejeitado' };
export interface Run { id: number; number: number; mode: 'full' | 'structure' | 'classify'; engineVersion: string; knowledgeVersion: number; curriculumVersion: number; by: string | null; startedAt: string; finishedAt: string | null; status: string; error: string | null }
export interface ItemView { text: string; topic: string | null; classStatus: string; key: string | null; reason: string }
export interface RunDetail { run: Run; diff: { change: 'added' | 'removed' | 'text' | 'class' | 'both'; label: string; before: ItemView | null; after: ItemView | null }[]; items: (ItemView & { label: string; status: string; candidates: { name: string; role: string; score: number; terms: string[] }[] })[] }
export interface Event { id: number; elementId: number; action: string; note: string; before: any; after: any; actor: string | null; at: string }
export const RUN_MODE = { full: 'Leitura do arquivo', structure: 'Novo reconhecimento', classify: 'Nova classificação' } as const;
export const EVENT: Record<string, string> = { note: 'Observação', edit: 'Corrigiu', restore: 'Voltou ao texto lido', split: 'Separou', merge: 'Uniu', classify: 'Mudou o assunto', duplicate: 'Decidiu sobre repetição', approve: 'Aprovou', reject: 'Rejeitou', reopen: 'Reabriu', send: 'Transformou em rascunho', relocate: 'Reposicionado após nova leitura' };
export interface Counts { total: number; questions: number; sections: number; pending: number; approved: number; rejected: number; sent: number; published: number; unclassified: number }
export interface Source { id: number; title: string; subjectId: number; subject: string; filename: string; format: string; size: number; sha256: string; rights: string; rightsNote: string; origin: string; status: DocStatus; error: string | null; version: number; pages: number | null; warnings: string[]; flags: Flag[]; outdated: boolean; createdBy: string | null; createdAt: string; counts: Counts }
export interface Block { sequence: number; type: string; raw: string; text: string; page: number | null; parent: number | null; ops: string[]; level: number | null }
export interface QuestionContent { number: string | null; kind: 'objective' | 'judgment' | 'discursive'; support: string; statement: string; options: { label: string; text: string }[]; correct: number | null; answer: string; explanation: string; source: string; leftover: string }
export interface Part { type: string; text: string }
export interface SectionContent { title: string; path: string[]; parts: Part[] }
export interface Evidence { kind: string; term: string; where: string; points: number; approved: boolean }
export interface NodeLink { nodeId: number; name: string; path: string; role: 'primary' | 'secondary' | 'candidate' | 'eliminated'; origin: 'engine' | 'human'; score: number; evidence: Evidence[] }
export interface Duplicate { id: number; kind: 'element' | 'question' | 'lesson' | 'revision'; otherId: number; documentId: number | null; match: 'identical' | 'equivalent' | 'similar' | 'excerpt'; score: number; note: string; text: string; decision: 'same' | 'different' | null }
export interface Element { id: number; kind: 'question' | 'section'; first: number; last: number; page: number | null; path: string[]; data: QuestionContent | SectionContent; edited: boolean; flags: Flag[]; status: 'pending' | 'approved' | 'rejected' | 'sent'; reason: string | null; stage: Stage; decidedBy: string | null; decidedAt: string | null; classStatus: 'suggested' | 'pending' | 'confirmed'; classReason: string; nodes: NodeLink[]; duplicates: Duplicate[]; problems: string[]; sendProblems: string[]; revision: { id: number; status: string } | null; version: number }
export interface Detail { source: Source; blocks: Block[]; elements: Element[]; runs: Run[]; focus?: number }
export interface Structure { subjects: { id: number; name: string; topics: { id: number; name: string; lessons: { id: number; title: string; status: string }[] }[] }[] }

export const DOC_STATUS: Record<DocStatus, string> = { received: 'Recebido', queued: 'Na fila', processing: 'Em processamento', extracted: 'Extraído', structured: 'Estruturado', classified: 'Classificado', needs_review: 'Pendente de revisão', approved: 'Aprovado', published: 'Publicado', rejected: 'Rejeitado', failed: 'Falha no processamento' };
export const isRunning = (s: DocStatus): boolean => ['received', 'queued', 'processing', 'extracted', 'structured', 'classified'].includes(s);
export const EL_STATUS = { pending: 'Para decidir', approved: 'Aprovado', rejected: 'Rejeitado', sent: 'Virou rascunho' } as const;
export const Q_KIND = { objective: 'Objetiva', judgment: 'Certo ou errado', discursive: 'Discursiva' } as const;
export const PART_LABEL: Record<string, string> = { paragraph: 'Parágrafo', list_item: 'Item de lista', table: 'Tabela', formula: 'Fórmula', definition: 'Definição', example: 'Exemplo', note: 'Observação', reference: 'Referência' };
export const BLOCK_LABEL: Record<string, string> = { ...PART_LABEL, heading: 'Título', question: 'Questão', option: 'Alternativa', answer_key: 'Gabarito', explanation: 'Explicação', source: 'Fonte', shared_text: 'Texto de apoio', header: 'Cabeçalho', footer: 'Rodapé', page_number: 'Número de página', record: 'Linha da planilha' };
export const TERM_KIND: Record<string, string> = { keyword: 'Palavra-chave', synonym: 'Sinônimo', expression: 'Expressão', ambiguous: 'Ambíguo', exclusion: 'Exclusão', rule: 'Regra' };
export const MATCH: Record<Duplicate['match'], string> = { identical: 'Idêntico', equivalent: 'Equivalente', similar: 'Parecido', excerpt: 'Trecho repetido' };
export const RIGHTS: [string, string][] = [['own', 'Material próprio'], ['licensed', 'Licenciado'], ['public_domain', 'Domínio público'], ['authorized', 'Uso autorizado']];
export const FORMATS = '.pdf,.docx,.txt,.md,.csv,.json';
const MIME: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown', csv: 'text/csv', json: 'application/json' };
export const mimeOf = (name: string): string => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
export const short = (t: string, n = 80): string => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
export const label = (e: Element): string => (e.kind === 'question' ? `Questão ${(e.data as QuestionContent).number ?? 's/ número'}` : (e.data as SectionContent).title || 'Trecho sem título');
