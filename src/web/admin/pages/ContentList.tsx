import { useEffect, useState } from 'react';
import { ApiError, get, post } from '../api';
import { Link, navigate, useLocationSearch } from '../router';
import { useSession, useWho } from '../session';
import { Banner, Button, Filters, Loading, StatusBadge, Table, plural } from '../ui';

interface Item { entityType: 'lesson' | 'question' | 'exam'; id: number; title: string; status: 'published' | 'archived'; version: number; topic: string; subject: string; openRevisionId: number | null; problemCount?: number }

const PATH = { lesson: 'aulas', question: 'questoes', exam: 'simulados' } as const;
const API = { lesson: 'lessons', question: 'questions', exam: 'exams' } as const;

export function ContentList() {
  const who = useWho(); const isTeacher = useSession().me.user.role === 'teacher'; const sp = new URLSearchParams(useLocationSearch());
  const et = sp.get('entityType'); const type = et === 'lesson' || et === 'exam' ? et : 'question'; const status = sp.get('status') ?? ''; const qParam = sp.get('q') ?? '';
  const [q, setQ] = useState(qParam); const [items, setItems] = useState<Item[] | null>(null); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setQ(qParam); }, [qParam]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setItems(null);
    const p = new URLSearchParams({ entityType: type, limit: '100' }); if (status) p.set('status', status); if (qParam) p.set('q', qParam);
    get<{ items: Item[] }>(`/api/admin/content?${p}`).then((r) => setItems(r.items), (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'));
  }, [type, status, qParam, tick]);
  const go = (patch: Record<string, string>) => { const p = new URLSearchParams(location.search); for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); } navigate(`/admin/conteudo?${p}`); };
  async function edit(it: Item) {
    setErr(null);
    try {
      const r = await post<{ revision: { id: number } }>('/api/admin/revisions', { entityType: it.entityType, entityId: it.id });
      navigate(`/admin/${PATH[it.entityType]}/${r.revision.id}/editar`);
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Não foi possível abrir para edição.'); }
  }
  async function toggle(it: Item) {
    const archiving = it.status === 'published';
    if (!confirm(archiving ? 'Arquivar? Os estudantes deixam de ver este conteúdo.' : 'Restaurar? Os estudantes voltam a ver este conteúdo.')) return;
    setErr(null); setMsg(null);
    try { await post(`/api/admin/${API[it.entityType]}/${it.id}/${archiving ? 'archive' : 'restore'}`); setMsg(archiving ? 'Arquivado.' : 'Restaurado.'); setTick((t) => t + 1); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Falhou.'); }
  }
  const canWrite = who.permissions.has('content:draft'); const canPublish = who.permissions.has('content:publish');
  return (
    <>
      <div className="row between"><h1>Conteúdo publicado</h1>
        {canWrite ? <div className="row">{isTeacher ? null : <Link to="/admin/simulados/novo" className="btn btn-ghost">Novo simulado</Link>}<Link to="/admin/aulas/nova" className="btn btn-ghost">Nova aula</Link><Link to="/admin/questoes/nova" className="btn btn-primary">Nova questão</Link></div> : null}</div>
      <Filters label="Tipo de conteúdo" value={type} onChange={(v) => go({ entityType: v })} items={[['question', 'Questões'], ['lesson', 'Aulas'], ['exam', 'Simulados']]} />
      <Filters label="Situação" value={status} onChange={(v) => go({ status: v })} items={[['', 'Todos'], ['published', 'Publicados'], ['archived', 'Arquivados']]} />
      <form className="row search" role="search" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); go({ q: q.trim() }); }}>
        <input className="input" name="q" placeholder="Buscar pelo texto…" value={q} onChange={(e: { target: { value: string } }) => setQ(e.target.value)} aria-label="Buscar" />
        <Button type="submit">Buscar</Button>
      </form>
      {msg ? <Banner kind="ok">{msg}</Banner> : null}{err ? <Banner kind="error">{err}</Banner> : null}
      {items === null ? <Loading /> : items.length === 0 ? <p className="muted">Nada encontrado.</p> : (
        <Table label="Conteúdo publicado" title={1} head={['#', type === 'lesson' ? 'Aula' : type === 'exam' ? 'Simulado' : 'Enunciado', 'Onde', 'Situação', 'Ações']} rows={items.map((it) => ({ key: it.id, cells: [
          it.id, it.title.length > 90 ? `${it.title.slice(0, 89)}…` : it.title,
          <span className="muted">{it.entityType === 'exam' ? it.topic : `${it.subject} › ${it.topic}`}{it.problemCount ? <> · <strong role="note">{plural(it.problemCount, 'questão', 'questões')} fora do ar</strong></> : null}</span>,
          <StatusBadge status={it.status === 'published' ? 'published' : 'discarded'} label={it.status === 'published' ? `Publicado v${it.version}` : 'Arquivado'} />,
          <div className="row">
            {it.openRevisionId !== null ? <Link to={`/admin/revisoes/${it.openRevisionId}`} className="btn btn-ghost">Ver rascunho em aberto</Link>
              : canWrite ? <Button aria-label={`Editar ${it.title.slice(0, 60)}`} onClick={() => void edit(it)}>Editar</Button> : null}
            {canPublish ? <Button aria-label={`${it.status === 'published' ? 'Arquivar' : 'Restaurar'} ${it.title.slice(0, 60)}`} onClick={() => void toggle(it)}>{it.status === 'published' ? 'Arquivar' : 'Restaurar'}</Button> : null}
          </div>] }))} />
      )}
      {items !== null && items.length >= 100 ? <p className="muted">Mostrando os 100 primeiros. Use a busca para achar o resto.</p> : null}
    </>
  );
}
