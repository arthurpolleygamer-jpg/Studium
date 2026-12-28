import { useEffect, useState } from 'react';
import { ApiError, get, post, put } from '../api';
import { useWho } from '../session';
import { Banner, Button, Field, Loading, Select, Table, TextInput } from '../ui';

interface Source { id: number; title: string; legalKey: string | null; status: 'in_force' | 'repealed' | 'superseded' | null; consolidatedAt: string | null; supersededBy: number | null; verifiedAt: string | null; usable: boolean; problems: string[] }
interface Stale { questionId: number; prompt: string; referenceId: number; referenceTitle: string; problems: string[] }
const STATUS = { in_force: 'Em vigor', repealed: 'Revogada', superseded: 'Substituída' } as const;

export function LegalSources() {
  const who = useWho(); const canEdit = who.permissions.has('content:draft'); const canVerify = who.permissions.has('content:review');
  const [list, setList] = useState<Source[] | null>(null); const [stale, setStale] = useState<Stale[]>([]); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const [title, setTitle] = useState(''); const [url, setUrl] = useState('');
  const [edit, setEdit] = useState<number | null>(null); const [key, setKey] = useState(''); const [status, setStatus] = useState('in_force'); const [date, setDate] = useState(''); const [sup, setSup] = useState('');
  const load = () => Promise.all([get<{ sources: Source[] }>('/api/admin/legal'), get<{ items: Stale[] }>('/api/admin/legal/stale')]).then(([a, b]) => { setList(a.sources); setStale(b.items); }, (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'));
  useEffect(() => { void load(); }, []);
  async function act(fn: () => Promise<unknown>, ok: string) { setErr(null); setMsg(null); try { await fn(); setMsg(ok); setEdit(null); await load(); } catch (e) { setErr(e instanceof ApiError ? (e.details.length ? e.details.map((d) => d.message).join(' ') : e.message) : 'Falhou.'); } }
  if (!list) return err ? <Banner kind="error">{err}</Banner> : <Loading />;
  return (
    <>
      <h1>Fontes legais</h1>
      <Banner kind="info">Uma lei só sustenta conteúdo publicado se alguém informou que está <strong>em vigor</strong>, a <strong>data do texto consolidado</strong> consultado e <strong>outra pessoa</strong> verificou nos últimos 180 dias. Mudar qualquer dado exige nova verificação.</Banner>
      {msg ? <Banner kind="ok">{msg}</Banner> : null}{err ? <Banner kind="error">{err}</Banner> : null}
      {stale.length ? (
        <div className="panel" data-testid="stale"><h2 className="panel-title">Questões publicadas com fonte legal que deixou de servir ({stale.length})</h2>
          <ul>{stale.map((s) => <li key={`${s.questionId}-${s.referenceId}`}>Questão #{s.questionId} “{s.prompt}” — {s.referenceTitle}: {s.problems.join('; ')}</li>)}</ul>
          <p className="muted">Reverifique a fonte, ou arquive a questão em “Conteúdo publicado”.</p></div>
      ) : null}
      {list.length ? <Table label="Fontes legais" head={['Fonte', 'Norma', 'Situação', 'Texto de', 'Uso', 'Ações']} rows={list.map((s) => ({ key: s.id, cells: [s.title, <span className="muted">{s.legalKey ?? '—'}</span>, s.status ? STATUS[s.status] : '—', s.consolidatedAt ?? '—',
        s.usable ? <span className="badge badge-published">Pode ser usada</span> : <span className="badge badge-in_review" title={s.problems.join('; ')}>{s.problems[0] ?? 'Indisponível'}</span>,
        <div className="row">
          {canEdit ? <Button onClick={() => { setEdit(s.id); setKey(s.legalKey ?? ''); setStatus(s.status ?? 'in_force'); setDate(s.consolidatedAt ?? ''); setSup(s.supersededBy ? String(s.supersededBy) : ''); }}>Vigência…</Button> : null}
          {canVerify && s.verifiedAt === null && s.status !== null ? <Button onClick={() => void act(() => post(`/api/admin/references/${s.id}/verify`), 'Verificada.')}>Verificar</Button> : null}
        </div>] }))} /> : null}
      {list.length === 0 ? <p className="muted">Nenhuma fonte legal cadastrada.</p> : null}
      {edit !== null ? (
        <div className="panel"><h2 className="panel-title">Vigência da fonte #{edit}</h2>
          <Field label="Identificador da norma" hint="Minúsculas e hífens, ex.: lei-8112-1990."><TextInput name="legalKey" value={key} onChange={setKey} maxLength={80} /></Field>
          <Field label="Situação"><Select name="legalStatus" value={status} onChange={setStatus}>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Data do texto consolidado consultado" hint="AAAA-MM-DD."><TextInput name="consolidatedAt" value={date} onChange={setDate} maxLength={10} /></Field>
          {status === 'superseded' ? <Field label="Substituída pela fonte nº"><TextInput name="supersededBy" value={sup} onChange={setSup} maxLength={9} /></Field> : null}
          <div className="row"><Button kind="primary" onClick={() => void act(() => put(`/api/admin/references/${edit}/legal`, { legalKey: key.trim(), status, consolidatedAt: date.trim(), ...(status === 'superseded' ? { supersededBy: Number(sup) } : {}) }), 'Dados salvos. Outra pessoa precisa verificar.')}>Salvar</Button><Button onClick={() => setEdit(null)}>Cancelar</Button></div>
        </div>
      ) : null}
      {canEdit ? (
        <div className="panel"><h2 className="panel-title">Cadastrar fonte legal</h2>
          <Field label="Título"><TextInput name="title" value={title} onChange={setTitle} maxLength={300} /></Field>
          <Field label="Endereço (URL oficial)"><TextInput name="url" value={url} onChange={setUrl} /></Field>
          <Button kind="primary" disabled={!title.trim()} onClick={() => void act(async () => { await post('/api/admin/references', { title: title.trim(), kind: 'law', ...(url.trim() ? { url: url.trim() } : {}) }); setTitle(''); setUrl(''); }, 'Cadastrada. Agora informe a vigência.')}>Cadastrar</Button>
        </div>
      ) : null}
    </>
  );
}
