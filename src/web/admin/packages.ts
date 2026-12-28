/** Tipos e nomes das telas de pacotes. */
export type State = 'new' | 'unchanged' | 'update' | 'draft' | 'same_version' | 'older' | 'edited' | 'in_progress' | 'unsupported' | 'invalid';
export interface PackageSummary { id: number; packageId: string | null; name: string; version: string | null; filename: string; size: number; status: 'invalid' | 'review' | 'imported' | 'rejected'; externalAi: boolean; createdBy: string | null; createdAt: string; decidedBy: string | null; decidedAt: string | null }
export interface Problem { severity: 'error' | 'warning'; scope: 'package' | 'item'; code: string; file: string; contentId?: string; field?: string; message: string }
export interface PlanItem { contentId: string; type: string; title: string; file: string; version: string; previousVersion: string | null; state: State; reason: string; entityId: number | null; revisionId: number | null; revisionStatus: string | null; lessonContentId: string | null; lessonKnown: boolean; topicRef: string | null; topicId: number | null; draft: any; pending: string[]; current: any }
export interface TopicRef { ref: string; name: string; topicId: number | null; topic: string | null; how: 'chosen' | 'catalog' | null; suggested: { id: number; name: string } | null; uses: number }
export interface Plan { items: PlanItem[]; topics: TopicRef[]; absent: { contentId: string; title: string; entityId: number | null }[]; blockers: string[]; warnings: string[]; lastVersion: string | null }
export interface Progress { contentId: string; action: string; revisionId: number | null; revisionStatus: string | null; title: string; entityType: string }
export interface Detail { package: PackageSummary; manifest: any; problems: Problem[]; media: { path: string; size: number; mime: string | null; used: boolean }[]; plan: Plan | null; progress: Progress[]; result?: { created: number; updated: number }; bulk?: { done: number; failed: { title: string; revisionId: number; message: string }[] } }

export const PACKAGE_STATUS = { invalid: 'Com erros', review: 'Aguardando decisão', imported: 'Importado', rejected: 'Recusado' } as const;
export const PACKAGE_BADGE = { invalid: 'failed', review: 'needs_review', imported: 'published', rejected: 'rejected' } as const;
export const STATE: Record<State, string> = { new: 'Novo', unchanged: 'Sem mudança', update: 'Atualização', draft: 'Troca o rascunho', same_version: 'Mudou, mesma versão', older: 'Versão antiga', edited: 'Editado aqui', in_progress: 'Em andamento', unsupported: 'Guardado', invalid: 'Com erro' };
export const TYPE: Record<string, string> = { lesson: 'Aula', question: 'Questão', activity: 'Atividade', assessment: 'Avaliação', learning_path: 'Trilha' };
export const SELECTABLE: State[] = ['new', 'update', 'draft', 'same_version', 'older', 'edited']; export const SUGGESTED: State[] = ['new', 'update', 'draft'];
