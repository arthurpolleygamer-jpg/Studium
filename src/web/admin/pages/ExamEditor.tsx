import { useEffect, useState } from 'react';
import { ApiError, get, post, put } from '../api';
import { navigate } from '../router';
import { useUnsaved } from '../unsaved';
import { Banner, Button, Field, Loading, TextArea, TextInput } from '../ui';
import { moveItem, toPayload, type ExamForm } from './exam-form';
import type { RevisionDto } from './RevisionList';

interface QItem { id: number; title: string; subject: string; topic: string }
const EMPTY: ExamForm = { title: '', description: '', duration: '60', questionIds: [] };

export function ExamEditor({ revisionId }: { revisionId: number | null }) {
  const [form, setForm] = useState<ExamForm>(EMPTY); const [loading, setLoading] = useState(true);
  const [titles, setTitles] = useState<Record<number, QItem>>({});
  const [q, setQ] = useState(''); const [results, setResults] = useState<QItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState<number | null>(revisionId);
  useEffect(() => {
    void (async () => {
      try {
        if (revisionId !== null) {
          const rev = (await get<{ revision: RevisionDto }>(`/api/admin/revisions/${revisionId}`)).revision;
          if (rev.status !== 'draft' || rev.entityType !== 'exam') throw new ApiError(409, 'not_editable', 'Só rascunhos de simulados podem ser editados.');
          const d = rev.data as Record<string, any>; const ids: number[] = Array.isArray(d['questionIds']) ? d['questionIds'] : [];
          setForm({ title: String(d['title'] ?? ''), description: String(d['description'] ?? ''), duration: String(d['durationMinutes'] ?? '60'), questionIds: ids });
          if (ids.length) {
            const r = await get<{ items: QItem[] }>(`/api/admin/content?entityType=question&limit=200&ids=${ids.join(',')}`);
            setTitles(Object.fromEntries(r.items.map((i) => [i.id, i])));
          }
        }
      } catch (e) { setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'); }
      finally { setLoading(false); }
    })();
  }, [revisionId]);
  const guard = useUnsaved(form, !loading);
  if (loading) return <Loading />;
  const set = <K extends keyof ExamForm>(k: K, v: ExamForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function search() {
    setErr(null);
    try {
      const p = new URLSearchParams({ entityType: 'question', status: 'published', limit: '20' }); if (q.trim()) p.set('q', q.trim());
      setResults((await get<{ items: QItem[] }>(`/api/admin/content?${p}`)).items);
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Busca falhou.'); }
  }
  const add = (it: QItem) => { if (form.questionIds.includes(it.id) || form.questionIds.length >= 200) return; setTitles((t) => ({ ...t, [it.id]: it })); set('questionIds', [...form.questionIds, it.id]); };
  async function save(andSubmit: boolean) {
    setBusy(true); setErr(null);
    try {
      let id = saved;
      if (id === null) { id = (await post<{ revision: RevisionDto }>('/api/admin/revisions', { entityType: 'exam', entityId: null, data: toPayload(form) })).revision.id; setSaved(id); }
      else await put(`/api/admin/revisions/${id}`, { data: toPayload(form) });
      guard.saved();
      if (andSubmit) await post(`/api/admin/revisions/${id}/submit`);
      navigate(`/admin/revisoes/${id}`);
    } catch (e) {
      setErr(e instanceof ApiError ? (e.details.length ? e.details.map((d) => d.message).join(' ') : e.message) : 'Não foi possível salvar.');
    } finally { setBusy(false); }
  }
  return (
    <>
      <h1>{revisionId === null ? 'Novo simulado' : `Editar rascunho #${revisionId}`}</h1>
      {err ? <Banner kind="error">{err}</Banner> : null}
      <Banner kind="info">Simulados passam pela mesma revisão do resto do conteúdo. Depois de publicado, o estudante faz a prova com tempo contado. Editar não muda a prova de quem já começou.</Banner>
      <form className="editor" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void save(false); }}>
        <Field label="Título"><TextInput name="title" value={form.title} onChange={(v) => set('title', v)} maxLength={120} /></Field>
        <Field label="Descrição"><TextArea name="description" value={form.description} onChange={(v) => set('description', v)} rows={3} maxLength={500} /></Field>
        <Field label="Duração (minutos)" hint="Entre 5 e 360."><TextInput name="duration" value={form.duration} onChange={(v) => set('duration', v)} maxLength={3} /></Field>
        <fieldset><legend>Questões do simulado ({form.questionIds.length})</legend>
          {form.questionIds.length === 0 ? <p className="muted">Nenhuma questão escolhida.</p> : (
            <ol className="exam-list">
              {form.questionIds.map((id, i) => (
                <li key={id} className="row">
                  <span className="grow">{titles[id]?.title ?? `Questão #${id}`}</span>
                  <Button disabled={i === 0} onClick={() => set('questionIds', moveItem(form.questionIds, i, -1))}>Subir</Button>
                  <Button disabled={i === form.questionIds.length - 1} onClick={() => set('questionIds', moveItem(form.questionIds, i, 1))}>Descer</Button>
                  <Button kind="danger" onClick={() => set('questionIds', form.questionIds.filter((x) => x !== id))}>Remover</Button>
                </li>
              ))}
            </ol>
          )}
        </fieldset>
        <fieldset><legend>Adicionar questões publicadas</legend>
          <div className="row">
            <input className="input" name="search" placeholder="Buscar pelo enunciado…" value={q} aria-label="Buscar questões"
              onChange={(e: { target: { value: string } }) => setQ(e.target.value)}
              onKeyDown={(e: { key: string; preventDefault(): void }) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
            <Button onClick={() => void search()}>Buscar</Button>
          </div>
          {results === null ? null : results.length === 0 ? <p className="muted">Nenhuma questão publicada encontrada.</p> : (
            <ul className="exam-results">{results.map((it) => (
              <li key={it.id} className="row"><span className="grow">{it.title.length > 100 ? `${it.title.slice(0, 99)}…` : it.title} <span className="muted">· {it.subject}</span></span>
                <Button disabled={form.questionIds.includes(it.id)} onClick={() => add(it)}>{form.questionIds.includes(it.id) ? 'Adicionada' : 'Adicionar'}</Button></li>
            ))}</ul>
          )}
        </fieldset>
        <div className="row editor-actions">
          <Button type="submit" disabled={busy}>Salvar rascunho</Button>
          <Button kind="primary" disabled={busy} onClick={() => void save(true)}>Salvar e enviar para revisão</Button>
          <Button onClick={() => { if (guard.mayLeave()) navigate('/admin/revisoes'); }}>Cancelar</Button>
        </div>
      </form>
    </>
  );
}
