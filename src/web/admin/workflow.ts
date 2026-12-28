/**
 * Quais ações o fluxo editorial oferece a cada pessoa. Lógica PURA (testada em node):
 * espelha as regras do servidor só para esconder botões inúteis. Quem decide é sempre o servidor.
 */
export type RevisionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'superseded' | 'discarded';
export type Action = 'edit' | 'submit' | 'approve' | 'return' | 'publish' | 'discard';

export interface Who { userId: number; permissions: ReadonlySet<string> }
export interface RevLike { status: RevisionStatus; authorId: number | null }

export function availableActions(who: Who, rev: RevLike): Action[] {
  const has = (p: string) => who.permissions.has(p);
  const out: Action[] = [];
  if (rev.status === 'draft' && has('content:draft')) out.push('edit');
  if (rev.status === 'draft' && has('content:submit')) out.push('submit');
  if (rev.status === 'in_review' && has('content:review') && rev.authorId !== who.userId) out.push('approve');
  if ((rev.status === 'in_review' || rev.status === 'approved') && has('content:review')) out.push('return');
  if (rev.status === 'approved' && has('content:publish')) out.push('publish');
  if (rev.status === 'draft' && has('content:draft') && (rev.authorId === who.userId || has('content:publish'))) out.push('discard');
  return out;
}

/** Explica por que "aprovar" não aparece (para a pessoa não achar que é um erro). */
export function approveBlockedReason(who: Who, rev: RevLike): string | null {
  if (rev.status !== 'in_review' || !who.permissions.has('content:review')) return null;
  return rev.authorId === who.userId ? 'Você editou este conteúdo, então outra pessoa precisa aprová-lo.' : null;
}
