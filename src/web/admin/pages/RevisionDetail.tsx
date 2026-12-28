import { useEffect, useState } from 'react';
import { ApiError, get, post } from '../api';
import { DIFFICULTY_LABEL, ORIGIN_LABEL, STATUS_LABEL, TYPE_LABEL, formatDate } from '../labels';
import { Link, navigate } from '../router';
import { useWho } from '../session';
import { Banner, Button, Field, Loading, StatusBadge, TextArea } from '../ui';
import { approveBlockedReason, availableActions, type Action } from '../workflow';
import { QuestionPreview } from '../QuestionPreview';
import { Markdown } from '../../shared/Markdown';
import type { RevisionDto } from './RevisionList';

function QuestionView({ d }: { d: Record<string, any> }) {
  const opts: string[] = Array.isArray(d['options']) ? d['options'] : [];
  return (
    <div className="panel">
      <QuestionPreview prompt={String(d['prompt'] ?? '')} options={opts.map(String)} correct={Number(d['correct'])} explanation={String(d['explanation'] ?? '')} mediaId={typeof d['mediaId'] === 'number' ? d['mediaId'] : null} />
      <dl className="meta">
        <dt>Dificuldade</dt><dd>{DIFFICULTY_LABEL[d['difficulty'] as keyof typeof DIFFICULTY_LABEL] ?? '—'}</dd>
        <dt>Origem</dt><dd>{ORIGIN_LABEL[d['origin'] as keyof typeof ORIGIN_LABEL] ?? '—'}</dd>
        <dt>Fonte</dt><dd>{String(d['source'] ?? '—')}</dd>
        <dt>Ano</dt><dd>{d['year'] ?? '—'}</dd>
      </dl>
    </div>
  );
}

function ExamView({ d }: { d: Record<string, any> }) {
  const ids: number[] = Array.isArray(d['questionIds']) ? d['questionIds'] : [];
  const [titles, setTitles] = useState<Record<number, string>>({});
  useEffect(() => {
    if (ids.length === 0) return;
    get<{ items: { id: number; title: string }[] }>(`/api/admin/content?entityType=question&limit=200&ids=${ids.join(',')}`)
      .then((r) => setTitles(Object.fromEntries(r.items.map((i) => [i.id, i.title]))), () => undefined);
  }, [ids.join(',')]);
  return (
    <div className="panel">
      <h2 className="panel-title">{String(d['title'] ?? '')}</h2><p>{String(d['description'] ?? '')}</p>
      <dl className="meta"><dt>Duração</dt><dd>{d['durationMinutes'] ?? '—'} min</dd><dt>Questões</dt><dd>{ids.length}</dd></dl>
      <ol>{ids.map((id) => <li key={id}>{titles[id] ?? `Questão #${id}`}</li>)}</ol>
      <p className="muted">Depois de publicado, aparece em “Simulados” para quem estuda para o mesmo objetivo.</p>
    </div>
  );
}

export function RevisionDetail({ id }: { id: number }) {
  const who = useWho();
  const [rev, setRev] = useState<RevisionDto | null>(null); const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [reason, setReason] = useState(''); const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<string | null>(null); const [aiRead, setAiRead] = useState(false);
  const load = () => get<{ revision: RevisionDto }>(`/api/admin/revisions/${id}`).then((r) => setRev(r.revision), (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.'));
  useEffect(() => { void load(); }, [id]);
  if (err && !rev) return <Banner kind="error">{err}</Banner>;
  if (!rev) return <Loading />;

  const actions = availableActions(who, rev); const blocked = approveBlockedReason(who, rev);
  async function run(a: Exclude<Action, 'edit'>, label: string, body?: unknown) {
    setBusy(true); setErr(null); setDone(null);
    try { const r = await post<{ revision: RevisionDto }>(`/api/admin/revisions/${id}/${a}`, body); setRev(r.revision); setDone(label); setAsking(false); setReason(''); }
    catch (e) { setErr(e instanceof ApiError ? (e.details[0] ? `${e.message} ${e.details.map((x) => x.message).join(' ')}` : e.message) : 'Falhou.'); }
    finally { setBusy(false); }
  }
  const has = (a: Action) => actions.includes(a);
  return (
    <>
      <p><Link to="/admin/revisoes">← Revisões</Link></p>
      <div className="row between">
        <h1>{TYPE_LABEL[rev.entityType]} #{rev.id}</h1>
        <StatusBadge status={rev.status} label={STATUS_LABEL[rev.status]} />
      </div>
      {rev.aiAssisted ? <Banner kind="info"><strong>Gerado com ajuda de IA.</strong> Nada aqui foi escrito ou conferido por uma pessoa até você revisar. Confira fatos, gabarito, explicação e, se citar lei, a fonte e a vigência.</Banner> : null}
      <p className="muted">Atualizado em {formatDate(rev.updatedAt)}{rev.entityId ? ` · altera o conteúdo publicado #${rev.entityId}` : ' · conteúdo novo'}</p>
      {rev.status === 'draft' && rev.reviewNote ? <Banner kind="info"><strong>Devolvido para ajuste:</strong> {rev.reviewNote}</Banner> : null}
      {done ? <Banner kind="ok">{done}</Banner> : null}
      {err ? <Banner kind="error">{err}</Banner> : null}
      {rev.entityType === 'exam' ? <ExamView d={rev.data} /> : rev.entityType === 'question' ? <QuestionView d={rev.data} /> : (
        <div className="panel"><h2 className="panel-title">{String(rev.data['title'] ?? '')}</h2><p>{String(rev.data['summary'] ?? '')}</p>
          {(Array.isArray(rev.data['blocks']) ? rev.data['blocks'] : []).map((b: any, i: number) => (
            <div key={i} className={`block block-kind-${b.kind}`}>
              <span className="tag">{({ text: 'Texto', example: 'Exemplo', callout: 'Destaque', image: 'Imagem' } as Record<string, string>)[b.kind] ?? b.kind}</span>
              {b.kind === 'image' && b.mediaId ? <img className="thumb" src={`/api/media/${b.mediaId}`} alt="" /> : null}
              <Markdown source={String(b.body ?? '')} />
            </div>
          ))}</div>
      )}
      {blocked ? <p className="muted">{blocked}</p> : null}
      <div className="row actions">
        {has('edit') ? <Link to={`/admin/${rev.entityType === 'lesson' ? 'aulas' : rev.entityType === 'exam' ? 'simulados' : 'questoes'}/${rev.id}/editar`} className="btn btn-ghost">Editar</Link> : null}
        {has('submit') ? <Button kind="primary" disabled={busy} onClick={() => void run('submit', 'Enviado para revisão.')}>Enviar para revisão</Button> : null}
        {has('approve') && rev.aiAssisted ? <label className="check"><input type="checkbox" name="aiRead" checked={aiRead} onChange={(e: { target: { checked: boolean } }) => setAiRead(e.target.checked)} /> Li e conferi todo o conteúdo gerado por IA</label> : null}
        {has('approve') ? <Button kind="primary" disabled={busy || (rev.aiAssisted === true && !aiRead)} onClick={() => void run('approve', 'Aprovado.', rev.aiAssisted ? { confirmAiReview: true } : undefined)}>Aprovar</Button> : null}
        {has('publish') ? <Button kind="primary" disabled={busy} onClick={() => { if (confirm('Publicar agora? Os estudantes passam a ver esta versão.')) void run('publish', 'Publicado. Já está disponível para os estudantes.'); }}>Publicar</Button> : null}
        {has('return') ? <Button disabled={busy} onClick={() => setAsking(true)}>Devolver para ajuste</Button> : null}
        {has('discard') ? <Button kind="danger" disabled={busy} onClick={() => { if (confirm('Descartar este rascunho? Isso não pode ser desfeito.')) void run('discard', 'Rascunho descartado.').then(() => navigate('/admin/revisoes')); }}>Descartar</Button> : null}
      </div>
      {asking ? (
        <div className="panel">
          <Field label="Motivo da devolução" hint="O autor verá este texto."><TextArea value={reason} onChange={setReason} rows={3} maxLength={1000} name="reason" /></Field>
          <div className="row"><Button kind="primary" disabled={busy || !reason.trim()} onClick={() => void run('return', 'Devolvido ao autor.', { reason })}>Devolver</Button><Button onClick={() => setAsking(false)}>Cancelar</Button></div>
        </div>
      ) : null}
    </>
  );
}
