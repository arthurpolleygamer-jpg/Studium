import { useEffect, useState } from 'react';
import { errorText, get, post } from '../api';
import { formatDate, STATUS_LABEL } from '../labels';
import { LessonPreview } from '../LessonPreview';
import { type Structure } from '../materials';
import { PACKAGE_BADGE, PACKAGE_STATUS, SELECTABLE, STATE, SUGGESTED, TYPE, type Detail, type PlanItem, type Problem, type State, type TopicRef } from '../packages';
import { QuestionPreview } from '../QuestionPreview';
import { Link } from '../router';
import { useSession } from '../session';
import { Banner, Button, Filters, Loading, plural, Select, StatusBadge } from '../ui';

export function PackageDetail({ id }: { id: number }) {
  const { me } = useSession(); const can = (p: string) => me.permissions.includes(p); const [d, setD] = useState<Detail | null>(null); const [structure, setStructure] = useState<Structure | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [picked, setPicked] = useState<Set<string>>(new Set()); const [filter, setFilter] = useState('all');
  const suggest = (r: Detail) => { const items = r.plan?.items ?? []; const sel = new Set(items.filter((i) => SUGGESTED.includes(i.state) && (i.type !== 'lesson' || i.topicId !== null)).map((i) => i.contentId)); for (const i of items) if (i.type === 'question' && i.lessonContentId && !i.lessonKnown && !sel.has(i.lessonContentId)) sel.delete(i.contentId); setPicked(sel); };
  const take = (r: Detail) => { setD(r); suggest(r); }; useEffect(() => { void get<Detail>(`/api/admin/packages/${id}`).then(take, (e) => setErr(errorText(e, 'Não foi possível carregar o pacote.'))); void get<Structure>('/api/admin/structure').then(setStructure, () => undefined); }, [id]);
  if (!d) return err ? <Banner kind="error">{err}</Banner> : <Loading />;
  async function call(path: string, body: object, msg: string | ((r: Detail) => string)): Promise<void> { setBusy(true); setErr(null); setOk(null); try { const r = await post<Detail>(`/api/admin/packages/${id}/${path}`, body); take(r); setOk(typeof msg === 'string' ? msg : msg(r)); } catch (e) { setErr(errorText(e, 'Não foi possível concluir.')); } finally { setBusy(false); } }
  const p = d.package; const m = d.manifest; const plan = d.plan; const run = can('import:run'); const items = plan?.items ?? []; const errors = d.problems.filter((x) => x.severity === 'error'); const warnings = d.problems.filter((x) => x.severity === 'warning'); const states = [...new Set(items.map((i) => i.state))]; const shown = items.filter((i) => filter === 'all' || i.state === filter); const done = d.progress.filter((x) => x.revisionId !== null);
  const toggle = (i: PlanItem) => { const s = new Set(picked); if (s.has(i.contentId)) { s.delete(i.contentId); if (i.type === 'lesson') for (const q of items) if (q.lessonContentId === i.contentId && !q.lessonKnown) s.delete(q.contentId); } else { s.add(i.contentId); if (i.lessonContentId && !i.lessonKnown) s.add(i.lessonContentId); } setPicked(s); };
  const noTopic = plan?.topics.filter((t) => t.topicId === null) ?? []; const pickedItems = items.filter((i) => picked.has(i.contentId)); const lost = pickedItems.filter((i) => ['edited', 'older', 'same_version'].includes(i.state)).length;
  const src = (path: string) => `/api/admin/packages/${id}/media?path=${encodeURIComponent(path)}`;
  return (
    <>
      <p className="crumb"><Link to="/admin/pacotes">Pacotes</Link></p>
      <div className="row between"><h1>{m?.name ?? p.filename}</h1><StatusBadge status={PACKAGE_BADGE[p.status]} label={PACKAGE_STATUS[p.status]} /></div>
      {m ? <p>{m.description}</p> : null}
      <p className="muted">{m ? `${m.package_id} ${m.package_version} · ${m.author.name} · ${m.language}${m.rights ? ` · ${m.rights.license}` : ''}` : p.filename} · enviado em {formatDate(p.createdAt)}{p.createdBy ? ` por ${p.createdBy}` : ''}{run ? <> · <a href={`/api/admin/packages/${id}/file`} download>Baixar</a></> : null}</p>
      {p.externalAi ? <Banner kind="info"><strong>{m?.authoring_tool ? `Escrito com ${m.authoring_tool.name}.` : 'Não informa como foi escrito.'}</strong> Aprovar exige confirmar que alguém leu e conferiu.</Banner> : null}
      {err ? <Banner kind="error">{err}</Banner> : null}{ok ? <Banner kind="ok">{ok}</Banner> : null}
      {d.bulk?.failed.length ? <Banner kind="error"><strong>{plural(d.bulk.failed.length, 'item não avançou', 'itens não avançaram')}:</strong><ul>{d.bulk.failed.slice(0, 20).map((f) => <li key={f.revisionId}><Link to={`/admin/revisoes/${f.revisionId}`}>{f.title}</Link>: {f.message}</li>)}</ul></Banner> : null}
      {p.status === 'invalid' ? <Banner kind="error"><strong>Este pacote não pode ser importado.</strong> Corrija os erros abaixo no arquivo e envie de novo. Dica: cole a lista para a IA que o escreveu.</Banner> : null}
      {plan?.blockers.map((b) => <Banner key={b} kind="error">{b}</Banner>)}{plan?.warnings.map((b) => <Banner key={b} kind="info">{b}</Banner>)}
      <Problems title="Erros" list={errors} open /><Problems title="Avisos" list={warnings} />
      {done.length ? <ProgressPanel d={d} busy={busy} can={can} call={call} /> : null}
      {plan && run && plan.topics.length ? <div className="panel"><h2 className="panel-title">Assuntos</h2><p className="muted">Diga a que assunto do STUDIUM corresponde cada assunto do pacote. A escolha vale para as próximas versões.</p>{plan.topics.map((t) => <TopicRow key={`${t.ref}:${t.topicId}`} t={t} structure={structure} busy={busy} canCreate={can('structure:manage')} save={(body) => void call('topics', { ref: t.ref, ...body }, 'Assunto definido.')} />)}</div> : null}
      {items.length ? <div className="panel"><div className="row between"><h2 className="panel-title">Conteúdo do pacote ({items.length})</h2>{plan!.lastVersion ? <span className="muted small">Última versão importada: {plan!.lastVersion}</span> : null}</div>
        <Filters label="Filtrar por situação" value={filter} onChange={setFilter} items={[['all', `Todos (${items.length})`], ...states.map((s): [string, string] => [s, `${STATE[s]} (${items.filter((i) => i.state === s).length})`])]} />
        <ul className="pack">{shown.map((i) => <Item key={i.contentId} i={i} on={picked.has(i.contentId)} toggle={() => toggle(i)} run={run} src={src} lesson={items.find((l) => l.contentId === i.lessonContentId)?.title ?? i.lessonContentId} />)}</ul>
        {run && p.status !== 'invalid' ? <div className="actions-bar">{noTopic.length ? <p className="flag">{plural(noTopic.length, 'assunto ainda não foi definido', 'assuntos ainda não foram definidos')}: as aulas dele ficam de fora até lá.</p> : null}{lost ? <p className="flag">{plural(lost, 'item marcado propõe', 'itens marcados propõem')} trocar algo que pode ser mais novo ou ter sido editado aqui.</p> : null}
          <div className="row"><Button kind="primary" disabled={busy || !picked.size || plan!.blockers.length > 0} onClick={() => void call('import', { contentIds: [...picked] }, (r) => `Pronto: ${plural(r.result!.created, 'rascunho novo', 'rascunhos novos')} e ${plural(r.result!.updated, 'atualização', 'atualizações')}. Nada foi ao ar.`)}>{busy ? 'Aguarde…' : `Importar como rascunho (${picked.size})`}</Button>{p.status === 'review' ? <Button kind="danger" disabled={busy} onClick={() => { if (confirm('Recusar este pacote? Ele continua guardado e pode ser reaberto.')) void call('reject', { reject: true }, 'Pacote recusado.'); }}>Recusar pacote</Button> : null}</div></div> : null}</div> : null}
      {p.status === 'rejected' && run ? <Button disabled={busy} onClick={() => void call('reject', { reject: false }, 'Pacote reaberto.')}>Reabrir pacote</Button> : null}
      {plan?.absent.length ? <div className="panel"><h2 className="panel-title">Não vieram nesta versão ({plan.absent.length})</h2><p className="muted">Estes conteúdos vieram antes neste pacote. Nada acontece com eles: para tirar do ar, arquive em Conteúdo publicado.</p><ul>{plan.absent.map((a) => <li key={a.contentId}>{a.title}</li>)}</ul></div> : null}
    </>
  );
}

function Problems({ title, list, open = false }: { title: string; list: Problem[]; open?: boolean }) {
  const [copied, setCopied] = useState(false); if (!list.length) return null; const text = list.map((x) => `${x.file}${x.field ? ` (${x.field})` : ''}: ${x.message}`).join('\n');
  return <details className="panel" open={open}><summary><strong>{title} ({list.length})</strong></summary><ul className="problems">{list.slice(0, 200).map((x, i) => <li key={i}><span className="muted small">{x.file}{x.field ? ` · ${x.field}` : ''}</span><br />{x.message}</li>)}</ul>{list.length > 200 ? <p className="muted">E mais {list.length - 200}.</p> : null}<Button onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)}>{copied ? 'Copiado' : 'Copiar lista'}</Button></details>;
}

function TopicRow({ t, structure, busy, canCreate, save }: { t: TopicRef; structure: Structure | null; busy: boolean; canCreate: boolean; save: (b: { topicId?: number; createIn?: number }) => void }) {
  const [edit, setEdit] = useState(t.topicId === null); const [v, setV] = useState(t.suggested ? `t${t.suggested.id}` : '');
  return <div className="topic-row"><div><strong>{t.name}</strong> <span className="muted small">{plural(t.uses, 'aula', 'aulas')}</span>{t.topic ? <div className="small">{t.topic} <span className="muted">({t.how === 'catalog' ? 'pelo código do pacote' : 'escolhido por uma pessoa'})</span></div> : <div className="flag">Sem assunto definido.{t.suggested ? ` Mesmo nome aqui: ${t.suggested.name}.` : ''}</div>}</div>
    {edit ? <div className="row"><Select aria-label={`Assunto para ${t.name}`} value={v} onChange={setV}><option value="">Escolha…</option>{structure?.subjects.map((s) => <optgroup key={s.id} label={s.name}>{canCreate ? <option value={`s${s.id}`}>+ Criar "{t.name}" em {s.name}</option> : null}{s.topics.map((x) => <option key={x.id} value={`t${x.id}`}>{x.name}</option>)}</optgroup>)}</Select><Button kind="primary" disabled={busy || !v} onClick={() => save(v[0] === 't' ? { topicId: Number(v.slice(1)) } : { createIn: Number(v.slice(1)) })}>Definir</Button></div> : <Button onClick={() => setEdit(true)}>Trocar</Button>}</div>;
}

const tone = (s: State) => (s === 'invalid' || s === 'edited' || s === 'older' ? 'failed' : s === 'in_progress' || s === 'same_version' ? 'needs_review' : s === 'unchanged' || s === 'unsupported' ? 'archived' : 'published');
function Item({ i, on, toggle, run, src, lesson }: { i: PlanItem; on: boolean; toggle: () => void; run: boolean; src: (p: string) => string; lesson: string | null }) {
  const [open, setOpen] = useState(false); const free = SELECTABLE.includes(i.state) && (i.type !== 'lesson' || i.topicId !== null);
  return <li><div className="pack-head">{run ? <input type="checkbox" checked={on} disabled={!free} onChange={toggle} aria-label={`Importar ${i.title}`} /> : null}<div className="pack-title"><strong>{i.title}</strong><div className="muted small">{TYPE[i.type]} · {i.version}{i.previousVersion && i.previousVersion !== i.version ? ` (aqui: ${i.previousVersion})` : ''}{lesson ? ` · aula: ${lesson}` : ''}</div></div><StatusBadge status={tone(i.state)} label={STATE[i.state]} />{i.draft ? <Button aria-expanded={open} aria-label={`${open ? 'Fechar' : 'Ver'} ${i.title}`} onClick={() => setOpen(!open)}>{open ? 'Fechar' : 'Ver'}</Button> : null}</div>
    {i.reason ? <p className="small muted">{i.reason}</p> : null}{i.pending.length ? <ul className="problems small">{i.pending.map((x) => <li key={x}>{x}</li>)}</ul> : null}
    {open && i.draft ? <div className={i.current ? 'compare' : ''}>{i.current ? <div className="panel"><p><span className="tag">Como está hoje</span></p><View type={i.type} d={i.current} src={src} /></div> : null}<div className="panel">{i.current ? <p><span className="tag">Como vem no pacote</span></p> : null}<View type={i.type} d={i.draft} src={src} /></div></div> : null}</li>;
}
function View({ type, d, src }: { type: string; d: any; src: (p: string) => string }) {
  return type === 'lesson' ? <LessonPreview title={d.title} summary={d.summary} blocks={d.blocks ?? []} imageSrc={src} /> : <QuestionPreview prompt={d.prompt ?? ''} options={d.options ?? []} correct={typeof d.correct === 'number' ? d.correct : -1} explanation={d.explanation ?? ''} mediaId={d.mediaId ?? null} imageSrc={d.image ? src(d.image.path) : undefined} />;
}

/** Do rascunho à publicação, em lote. Cada item passa pelas mesmas regras do botão individual. */
function ProgressPanel({ d, busy, can, call }: { d: Detail; busy: boolean; can: (p: string) => boolean; call: (path: string, body: object, msg: (r: Detail) => string) => Promise<void> }) {
  const [read, setRead] = useState(false); const list = d.progress.filter((x) => x.revisionId !== null); const of = (s: string) => list.filter((x) => x.revisionStatus === s).map((x) => x.revisionId!); const count = (s: string) => of(s).length; const order = ['draft', 'in_review', 'approved', 'published', 'superseded', 'discarded'];
  const go = (action: string, ids: number[], word: [string, string]) => void call('advance', { action, revisionIds: ids, confirmAiReview: read }, (r) => `${plural(r.bulk!.done, word[0], word[1])}.`);
  return <div className="panel"><h2 className="panel-title">Andamento</h2><p>{order.filter((s) => count(s)).map((s) => `${count(s)} ${STATUS_LABEL[s as keyof typeof STATUS_LABEL].toLowerCase()}`).join(' · ')}</p>
    <div className="row">{can('content:submit') && count('draft') ? <Button kind="primary" disabled={busy} onClick={() => go('submit', of('draft'), ['enviado para revisão', 'enviados para revisão'])}>Enviar {count('draft')} para revisão</Button> : null}
      {can('content:publish') && count('approved') ? <Button kind="primary" disabled={busy} onClick={() => { if (confirm(`Publicar ${count('approved')}? Os estudantes passam a ver.`)) go('publish', of('approved'), ['publicado', 'publicados']); }}>Publicar {plural(count('approved'), 'aprovado', 'aprovados')}</Button> : null}</div>
    {can('content:review') && count('in_review') ? <div className="approve"><p className="muted">Quem importou não aprova: outra pessoa confere. Leia cada item em "Ver", no conteúdo do pacote, antes de aprovar.</p><label className="check"><input type="checkbox" name="read" checked={read} onChange={(e: { target: { checked: boolean } }) => setRead(e.target.checked)} /> Li e conferi os {count('in_review')} itens em revisão, inclusive gabaritos e explicações</label><Button kind="primary" disabled={busy || !read} onClick={() => go('approve', of('in_review'), ['aprovado', 'aprovados'])}>Aprovar {count('in_review')}</Button></div> : null}
    <details><summary>Ver item por item ({list.length})</summary><ul className="runs">{list.map((x) => <li key={x.contentId}><div><Link to={`/admin/revisoes/${x.revisionId}`}>{x.title}</Link> <span className="muted small">{TYPE[x.entityType]}</span></div><StatusBadge status={x.revisionStatus!} label={STATUS_LABEL[x.revisionStatus as keyof typeof STATUS_LABEL]} /></li>)}</ul></details></div>;
}
