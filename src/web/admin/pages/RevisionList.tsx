import { useEffect, useState } from 'react';
import { ApiError, get } from '../api';
import { STATUS_LABEL, TYPE_LABEL, formatDate, summarize } from '../labels';
import { Link, navigate, useLocationSearch } from '../router';
import { Banner, Filters, Loading, StatusBadge, Table } from '../ui';
import type { RevisionStatus } from '../workflow';

export interface RevisionDto {
  packageQuestions?: { total: number; missing: number };
  id: number; entityType: 'lesson' | 'question' | 'exam'; entityId: number | null; status: RevisionStatus;
  data: Record<string, unknown>; note: string | null; reviewNote: string | null;
  aiAssisted?: boolean; authorId: number | null; reviewerId: number | null; publisherId: number | null; updatedAt: string; createdAt: string;
}
const STATUSES: RevisionStatus[] = ['draft', 'in_review', 'approved', 'published', 'discarded'];

export function RevisionList() {
  const params = new URLSearchParams(useLocationSearch());
  const status = params.get('status') ?? ''; const type = params.get('entityType') ?? '';
  const [rows, setRows] = useState<RevisionDto[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setRows(null); setErr(null);
    const q = new URLSearchParams(); if (status) q.set('status', status); if (type) q.set('entityType', type); q.set('limit', '100');
    get<{ revisions: RevisionDto[] }>(`/api/admin/revisions?${q}`).then((r) => setRows(r.revisions), (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'));
  }, [status, type]);
  const setFilter = (k: string, v: string) => { const q = new URLSearchParams(location.search); if (v) q.set(k, v); else q.delete(k); navigate(`/admin/revisoes${q.size ? `?${q}` : ''}`); };
  return (
    <>
      <div className="row between"><h1>Revisões</h1><Link to="/admin/questoes/nova" className="btn btn-primary">Nova questão</Link></div>
      <Filters label="Filtrar por situação" value={status} onChange={(v) => setFilter('status', v)} items={[['', 'Todas'], ...STATUSES.map((x): [string, string] => [x, STATUS_LABEL[x]])]} />
      <Filters label="Filtrar por tipo" value={type} onChange={(v) => setFilter('entityType', v)} items={[['', 'Todos os tipos'], ['question', 'Questões'], ['lesson', 'Aulas'], ['exam', 'Simulados']]} />
      {err ? <Banner kind="error">{err}</Banner> : rows === null ? <Loading /> : rows.length === 0 ? <p className="panel muted">{status || type ? 'Nada com esses filtros.' : 'Nenhuma revisão ainda. Comece por “Nova questão”.'}</p> : (
        <Table label="Revisões" title={2} head={['#', 'Tipo', 'Conteúdo', 'Situação', 'Atualizado']} rows={rows.map((r) => ({ key: r.id, cells: [r.id, TYPE_LABEL[r.entityType],
          <Link to={`/admin/revisoes/${r.id}`}>{summarize(r.data)}</Link>, <StatusBadge status={r.status} label={STATUS_LABEL[r.status]} />, formatDate(r.updatedAt)] }))} />
      )}
      {rows !== null && rows.length >= 100 ? <p className="muted">Mostrando as 100 mais recentes. Use os filtros para achar o resto.</p> : null}
    </>
  );
}
