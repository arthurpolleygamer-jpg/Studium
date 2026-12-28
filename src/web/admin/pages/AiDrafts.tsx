import { useEffect, useState } from 'react';
import { ApiError, get, post } from '../api';
import { DIFFICULTY_LABEL, formatDate } from '../labels';
import { Link } from '../router';
import { Banner, Button, Field, Loading, Select, Table, TextArea, TextInput } from '../ui';

interface Structure { subjects: { name: string; topics: { name: string; lessons: { id: number; title: string; status: string }[] }[] }[] }
interface Legal { id: number; title: string; usable: boolean; consolidatedAt: string | null }
interface Job { id: number; lessonId: number | null; provider: string; sandbox: boolean; status: string; created: number; rejected: number; error: string | null; createdAt: string }
interface Status { enabled: boolean; sandbox: boolean | null; provider: string | null }
interface Result { jobId: number; sandbox: boolean; created: number[]; rejected: { index: number; reasons: string[] }[] }

export function AiDrafts() {
  const [st, setSt] = useState<Status | null>(null); const [structure, setStructure] = useState<Structure | null>(null); const [laws, setLaws] = useState<Legal[]>([]); const [jobs, setJobs] = useState<Job[]>([]);
  const [lessonId, setLessonId] = useState(''); const [count, setCount] = useState('3'); const [difficulty, setDifficulty] = useState('medio'); const [instructions, setInstructions] = useState(''); const [legalId, setLegalId] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [res, setRes] = useState<Result | null>(null);
  const loadJobs = () => get<{ jobs: Job[] }>('/api/admin/ai/jobs?limit=20').then((r) => setJobs(r.jobs), () => undefined);
  useEffect(() => {
    void (async () => {
      try {
        const [s, str, l] = await Promise.all([get<Status>('/api/admin/ai/status'), get<Structure>('/api/admin/structure'), get<{ sources: Legal[] }>('/api/admin/legal')]);
        setSt(s); setStructure(str); setLaws(l.sources.filter((x) => x.usable)); void loadJobs();
      } catch (e) { setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'); }
    })();
  }, []);
  if (!st || !structure) return err ? <Banner kind="error">{err}</Banner> : <Loading />;
  async function generate() {
    setBusy(true); setErr(null); setRes(null);
    try {
      const r = await post<Result>('/api/admin/ai/question-drafts', { lessonId: Number(lessonId), count: Number(count), difficulty, ...(instructions.trim() ? { instructions: instructions.trim() } : {}), ...(legalId ? { legalReferenceId: Number(legalId) } : {}) });
      setRes(r); void loadJobs();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Não foi possível gerar agora.'); void loadJobs(); }
    finally { setBusy(false); }
  }
  return (
    <>
      <h1>Gerar rascunhos com IA</h1>
      <Banner kind="info">A IA só cria <strong>rascunhos</strong>. Nada é publicado sem a revisão de outra pessoa, que precisa confirmar que leu tudo. A IA pode errar fatos, gabaritos e citações de lei.</Banner>
      {!st.enabled ? <Banner kind="error">A IA ainda não está configurada neste ambiente.</Banner> : null}
      {st.enabled && st.sandbox ? <Banner kind="error">Provedor de TESTE: os rascunhos são texto de marcação e o sistema recusa aprová-los ou publicá-los.</Banner> : null}
      {err ? <Banner kind="error">{err}</Banner> : null}
      <form className="editor" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void generate(); }}>
        <Field label="Lição de apoio" hint="O material da lição é o único conteúdo que a IA recebe.">
          <Select name="lessonId" value={lessonId} onChange={setLessonId}>
            <option value="">Selecione…</option>
            {structure.subjects.flatMap((s) => s.topics.filter((t) => t.lessons.some((l) => l.status === 'published')).map((t) => (
              <optgroup key={`${s.name}-${t.name}`} label={`${s.name} › ${t.name}`}>{t.lessons.filter((l) => l.status === 'published').map((l) => <option key={l.id} value={String(l.id)}>{l.title}</option>)}</optgroup>
            )))}
          </Select>
        </Field>
        <div className="grid2">
          <Field label="Quantidade (1 a 5)"><TextInput name="count" value={count} onChange={setCount} maxLength={1} /></Field>
          <Field label="Dificuldade"><Select name="difficulty" value={difficulty} onChange={setDifficulty}>{Object.entries(DIFFICULTY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        </div>
        <Field label="Fonte legal (opcional)" hint="Só aparecem fontes vigentes, com texto datado e verificadas recentemente. Sem fonte, a IA é instruída a não escrever sobre texto de lei.">
          <Select name="legalId" value={legalId} onChange={setLegalId}><option value="">Nenhuma</option>{laws.map((l) => <option key={l.id} value={String(l.id)}>{l.title} (texto de {l.consolidatedAt})</option>)}</Select>
        </Field>
        <Field label="Observação (opcional)" hint="Até 300 caracteres. É tratada como dado, não como ordem."><TextArea name="instructions" value={instructions} onChange={setInstructions} rows={2} maxLength={300} /></Field>
        <div className="row"><Button type="submit" kind="primary" disabled={busy || !st.enabled || !lessonId}>{busy ? 'Gerando…' : 'Gerar rascunhos'}</Button></div>
      </form>
      {res ? (
        <div className="panel" data-testid="ai-result">
          <h2 className="panel-title">{res.created.length} rascunho(s) criado(s)</h2>
          <ul>{res.created.map((id) => <li key={id}><Link to={`/admin/revisoes/${id}`}>Rascunho #{id}</Link></li>)}</ul>
          {res.rejected.length ? <><h2 className="panel-title">{res.rejected.length} descartado(s)</h2><ul>{res.rejected.map((r) => <li key={r.index}>Item {r.index + 1}: {r.reasons.join(' ')}</li>)}</ul></> : null}
        </div>
      ) : null}
      <h2>Gerações recentes</h2>
      {jobs.length === 0 ? <p className="muted">Nenhuma ainda.</p> : (
        <Table label="Gerações recentes" title={3} head={['#', 'Quando', 'Provedor', 'Situação', 'Criados', 'Descartados']} rows={jobs.map((j) => ({ key: j.id, cells: [j.id, formatDate(j.createdAt), `${j.provider}${j.sandbox ? ' (teste)' : ''}`,
          j.status === 'succeeded' ? 'Concluída' : j.status === 'failed' ? `Falhou${j.error ? ` (${j.error})` : ''}` : 'Em andamento', j.created, j.rejected] }))} />
      )}
    </>
  );
}
