import { useEffect, useState } from 'react';
import { ApiError, errorText, get } from '../api';
import { formatDate } from '../labels';
import { DOC_STATUS, FORMATS, isRunning, mimeOf, RIGHTS, type Source, type Structure } from '../materials';
import { Link, navigate } from '../router';
import { useSession } from '../session';
import { Banner, Button, Field, Loading, plural, Select, StatusBadge, Table, TextInput } from '../ui';

export function Materials() {
  const { me } = useSession(); const canSend = me.permissions.includes('sources:manage'); const [list, setList] = useState<Source[] | null>(null); const [structure, setStructure] = useState<Structure | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null); const [title, setTitle] = useState(''); const [subject, setSubject] = useState(''); const [rights, setRights] = useState('own'); const [note, setNote] = useState(''); const [origin, setOrigin] = useState('');
  const load = () => get<{ sources: Source[] }>('/api/admin/sources').then((r) => setList(r.sources), (e) => setErr(errorText(e, 'Não foi possível carregar os materiais.')));
  useEffect(() => { void load(); void get<Structure>('/api/admin/structure').then(setStructure, () => undefined); }, []);
  const running = list?.some((s) => isRunning(s.status)); useEffect(() => { if (!running) return; const t = setInterval(() => void load(), 2500); return () => clearInterval(t); }, [running]);
  async function send() {
    if (!file) return; setBusy(true); setErr(null);
    try {
      const q = new URLSearchParams({ title: title.trim(), subjectId: subject, rights, rightsNote: note.trim(), origin: origin.trim() });
      const r = await fetch(`/api/admin/sources?${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': mimeOf(file.name), 'X-Filename': encodeURIComponent(file.name) }, body: file }); const j = await r.json().catch(() => null);
      if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? 'error', j?.error?.message ?? 'Falha no envio.'); navigate(`/admin/materiais/${j.source.id}`);
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Falha no envio. Verifique a conexão.'); } finally { setBusy(false); }
  }
  const ready = file && title.trim() && subject && (rights === 'own' || note.trim());
  return (
    <>
      <h1>Materiais</h1>
      <p className="muted">Envie um arquivo e o sistema separa questões, alternativas, gabaritos e trechos de conteúdo. Nada vai ao ar: você confere cada item, e o que for aprovado vira rascunho.</p>
      {err ? <Banner kind="error">{err}</Banner> : null}
      {canSend ? <div className="panel"><h2 className="panel-title">Enviar material</h2>
        <Field label="Arquivo" hint="PDF com texto selecionável (até 25 MB), Word, TXT, Markdown, CSV ou JSON (até 5 MB)."><input type="file" name="file" accept={FORMATS} onChange={(e: { target: { files: FileList | null } }) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 120)); }} /></Field>
        <div className="grid2"><Field label="Título"><TextInput name="title" value={title} maxLength={120} onChange={setTitle} /></Field>
          <Field label="Disciplina"><Select name="subject" value={subject} onChange={setSubject}><option value="">Escolha…</option>{structure?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Direitos de uso"><Select name="rights" value={rights} onChange={setRights}>{RIGHTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Origem (opcional)" hint="Livro, prova, site ou autor."><TextInput name="origin" value={origin} maxLength={300} onChange={setOrigin} /></Field></div>
        {rights !== 'own' ? <Field label="Licença ou autorização"><TextInput name="note" value={note} maxLength={300} onChange={setNote} /></Field> : null}
        <Button kind="primary" disabled={!ready || busy} onClick={() => void send()}>{busy ? 'Enviando…' : 'Enviar e processar'}</Button></div> : null}
      {!list ? <Loading /> : list.length === 0 ? <p className="muted">Nenhum material enviado ainda.</p> :
        <Table label="Materiais enviados" title={0} head={['Material', 'Estado', 'Conteúdo', 'Para decidir', 'Enviado']} rows={list.map((s) => ({ key: s.id, cells: [
          <><Link to={`/admin/materiais/${s.id}`}>{s.title}</Link><div className="muted small">{s.subject} · {s.filename}</div></>, <StatusBadge status={s.status} label={DOC_STATUS[s.status]} />,
          s.counts.total ? [s.counts.questions ? plural(s.counts.questions, 'questão', 'questões') : '', s.counts.sections ? plural(s.counts.sections, 'trecho', 'trechos') : ''].filter(Boolean).join(', ') : '—', s.counts.total ? String(s.counts.pending) : '—', formatDate(s.createdAt)] }))} />}
    </>
  );
}
