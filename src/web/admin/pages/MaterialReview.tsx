import { useEffect, useMemo, useRef, useState } from 'react';
import { errorText, get, post } from '../api';
import { formatDate } from '../labels';
import { BLOCK_LABEL, DOC_STATUS, EVENT, isRunning, RUN_MODE, STAGE, type Event, type Run, type RunDetail, label, MATCH, PART_LABEL, Q_KIND, short, TERM_KIND, type Detail, type Element, type Part, type QuestionContent, type SectionContent, type Structure } from '../materials';
import { Link } from '../router';
import { useSession } from '../session';
import { Banner, Button, Field, Filters, Loading, plural, Select, StatusBadge, TextArea, TextInput } from '../ui';
import { useUnsaved } from '../unsaved';
import { PdfPages } from './PdfPages';

type Tab = 'doc' | 'item' | 'class'; type Act = (path: string, body: object, ok?: string) => Promise<boolean>;
const EDITOR_MODES: [string, string][] = [['structure', 'Reconhecer de novo'], ['classify', 'Classificar de novo'], ['full', 'Reler o arquivo']];

export function MaterialReview({ id }: { id: number }) {
  const { me } = useSession(); const can = me.permissions.includes('sources:manage'); const [d, setD] = useState<Detail | null>(null); const [structure, setStructure] = useState<Structure | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<number | null>(null); const [filter, setFilter] = useState('pending'); const [tab, setTab] = useState<Tab>('item'); const [view, setView] = useState<'pages' | 'text'>('pages'); const [page, setPage] = useState(1); const mayLeave = useRef<() => boolean>(() => true);
  const apply = (r: Detail) => { setD(r); if (r.focus) setSel(r.focus); };
  const load = () => get<Detail>(`/api/admin/sources/${id}`).then(apply, (e) => setErr(errorText(e, 'Não foi possível carregar o material.')));
  useEffect(() => { void load(); void get<Structure>('/api/admin/structure').then(setStructure, () => undefined); }, [id]);
  const running = d ? isRunning(d.source.status) : false; useEffect(() => { if (!running) return; const t = setInterval(() => void load(), 1500); return () => clearInterval(t); }, [running]);
  const list = useMemo(() => (d?.elements ?? []).filter((e) => filter === 'all' || e.status === filter), [d, filter]); const cur = d?.elements.find((e) => e.id === sel) ?? null;
  useEffect(() => { if (d && !cur && list[0]) setSel(list[0].id); }, [d, cur, list]); useEffect(() => { if (cur?.page) setPage(cur.page); }, [cur?.id]);
  if (!d) return err ? <Banner kind="error">{err}</Banner> : <Loading />; const s = d.source; const isPdf = s.format === 'pdf';
  async function call(path: string, body: object, msg?: string): Promise<boolean> { setBusy(true); setErr(null); setOk(null); try { apply(await post<Detail>(path, body)); if (msg) setOk(msg); return true; } catch (e) { setErr(errorText(e, 'Não foi possível concluir.')); return false; } finally { setBusy(false); } }
  const act: Act = (path, body, msg) => call(`/api/admin/elements/${cur!.id}/${path}`, { version: cur!.version, ...body }, msg);
  const go = (n: number) => { if (mayLeave.current()) { setSel(n); setErr(null); setOk(null); } }; const at = list.findIndex((e) => e.id === sel); const count = (st: string) => d.elements.filter((e) => e.status === st).length;
  const locked = !can || s.status === 'rejected' || running;
  return (
    <div className="engine">
      <p className="crumb"><Link to="/admin/materiais">Materiais</Link></p>
      <div className="row between"><h1>{s.title}</h1><StatusBadge status={s.status} label={DOC_STATUS[s.status]} /></div>
      <p className="muted">{s.subject} · {s.filename} · {s.pages ? `${plural(s.pages, 'página', 'páginas')} · ` : ''}{plural(s.counts.questions, 'questão', 'questões')}, {plural(s.counts.sections, 'trecho', 'trechos')} · <a href={`/api/admin/sources/${id}/file`} download>Baixar original</a></p>
      {running ? <Banner kind="info">Processando: {DOC_STATUS[s.status].toLowerCase()}. Esta tela se atualiza sozinha.</Banner> : null}
      {s.error ? <Banner kind="error">{s.error}</Banner> : null}{s.outdated ? <Banner kind="info">Este material foi lido por uma versão anterior do motor. "Reconhecer de novo" usa a atual e preserva o que você já fez.</Banner> : null}
      {[...s.warnings, ...s.flags.map((f) => f.message)].map((w) => <Banner key={w} kind="info">{w}</Banner>)}
      {can && !running ? <details className="tools"><summary>Reprocessar ou rejeitar o material</summary><div className="row actions">{s.status === 'rejected' ? <Button disabled={busy} onClick={() => void call(`/api/admin/sources/${id}/reject`, { reject: false }, 'Material reaberto.')}>Reabrir material</Button> : <>
        {EDITOR_MODES.filter(([m]) => s.status !== 'failed' || m === 'full').map(([m, l]) => <Button key={m} disabled={busy} onClick={() => { if (mayLeave.current()) void call(`/api/admin/sources/${id}/reprocess`, { mode: m }, 'Pronto. Correções e decisões anteriores foram mantidas.'); }}>{l}</Button>)}
        <Button kind="danger" disabled={busy} onClick={() => { if (confirm('Rejeitar o material inteiro? Ele continua guardado e pode ser reaberto.')) void call(`/api/admin/sources/${id}/reject`, { reject: true }, 'Material rejeitado.'); }}>Rejeitar material</Button></>}</div></details> : null}
      {d.runs.length ? <Runs id={id} runs={d.runs} /> : null}
      {err ? <Banner kind="error">{err}</Banner> : null}{ok ? <Banner kind="ok">{ok}</Banner> : null}
      {d.elements.length ? <>
        <Filters label="Itens" value={filter} onChange={(v) => { if (mayLeave.current()) { setFilter(v); setSel(null); } }} items={[['pending', `Para decidir (${count('pending')})`], ['approved', `Aprovados (${count('approved')})`], ['sent', `Viraram rascunho (${count('sent')})`], ['rejected', `Rejeitados (${count('rejected')})`], ['all', `Todos (${d.elements.length})`]]} />
        {list.length === 0 || !cur ? <p className="muted">Nada neste filtro.</p> : <>
          <div className="row item-nav"><Button disabled={at <= 0} onClick={() => go(list[at - 1]!.id)}>Anterior</Button>
            <Select aria-label="Item" name="item" value={String(cur.id)} onChange={(v) => go(Number(v))}>{(at < 0 ? [cur, ...list] : list).map((e) => <option key={e.id} value={e.id}>{label(e)}{e.problems.length && e.status === 'pending' ? ' (pendência)' : ''}: {short(e.kind === 'question' ? (e.data as QuestionContent).statement : (e.data as SectionContent).parts[0]?.text ?? '', 50)}</option>)}</Select>
            <Button disabled={at >= list.length - 1} onClick={() => go(list[at + 1]!.id)}>Próximo</Button></div>
          <div className="chips tabs" role="group" aria-label="Painel">{([['doc', 'Documento'], ['item', 'Conteúdo'], ['class', 'Classificação']] as [Tab, string][]).map(([t, l]) => <button type="button" key={t} className={`chip ${tab === t ? 'on' : ''}`} aria-pressed={tab === t} onClick={() => setTab(t)}>{l}</button>)}</div>
          <div className="panes" data-tab={tab}>
            <section className="pane pane-doc" aria-label="Documento original"><h2 className="panel-title">Documento</h2>
              {isPdf ? <Filters label="Visualização" value={view} onChange={(v) => setView(v as 'pages' | 'text')} items={[['pages', 'Páginas'], ['text', 'Texto lido']]} /> : null}
              {isPdf && view === 'pages' ? <PdfPages sourceId={id} page={page} onPage={setPage} /> : <BlockList d={d} cur={cur} />}</section>
            <section className="pane pane-item" aria-label="Conteúdo reconhecido"><ItemEditor key={`${cur.id}:${cur.version}`} d={d} e={cur} act={act} busy={busy} locked={locked} guard={(f) => { mayLeave.current = f; }} /></section>
            <section className="pane pane-class" aria-label="Classificação e decisão"><Classification key={`${cur.id}:${cur.version}`} e={cur} structure={structure} act={act} busy={busy} locked={locked} subjectId={s.subjectId} mayLeave={() => mayLeave.current()} onNext={() => { const n = list[at + 1] ?? list[at - 1]; if (n) setSel(n.id); }} /></section>
          </div></>}
      </> : !running && s.status !== 'failed' ? <p className="muted">Nada foi reconhecido neste material.</p> : null}
    </div>
  );
}

/** Versões do processamento: o resultado de cada uma continua consultável. */
function Runs({ id, runs }: { id: number; runs: Run[] }) {
  const [open, setOpen] = useState<RunDetail | null>(null); const [err, setErr] = useState<string | null>(null); const show = (n: number) => { setErr(null); void get<RunDetail>(`/api/admin/sources/${id}/runs/${n}`).then(setOpen, (e) => setErr(errorText(e, 'Não foi possível abrir este processamento.'))); };
  const line = (v: RunDetail['items'][number] | NonNullable<RunDetail['diff'][number]['before']>) => `${v.topic ?? 'sem assunto'}${v.key ? `, gabarito ${v.key}` : ''}`;
  return <details className="tools"><summary>Processamentos deste material ({runs.length})</summary>{err ? <Banner kind="error">{err}</Banner> : null}
    <ul className="runs">{runs.map((r) => <li key={r.id}><div><strong>{r.number}. {RUN_MODE[r.mode]}</strong> <span className="muted small">{formatDate(r.startedAt)}{r.by ? `, por ${r.by}` : ''} · motor {r.engineVersion.replace('engine.', '')} · regras {r.knowledgeVersion} · árvore {r.curriculumVersion}</span>{r.error ? <p className="small">Falhou: {r.error}</p> : null}</div>{r.status === 'done' ? <Button onClick={() => show(r.number)}>Ver resultado</Button> : null}</li>)}</ul>
    {open ? <div className="cand" role="region" aria-label={`Resultado do processamento ${open.run.number}`}><div className="row between"><strong>Processamento {open.run.number}</strong><Button onClick={() => setOpen(null)}>Fechar</Button></div>
      {open.diff.length ? <><h3>O que mudou em relação ao resultado anterior</h3><ul className="problems">{open.diff.map((x, i) => <li key={i}><strong>{x.label}</strong>: {x.change === 'added' ? `novo (${line(x.after!)})` : x.change === 'removed' ? 'deixou de existir' : <>{x.change !== 'text' ? `${line(x.before!)} → ${line(x.after!)}` : 'texto ou gabarito diferente'}{x.change !== 'class' ? <details><summary>Comparar textos</summary><p className="muted small">Antes</p><p className="pre">{x.before!.text}</p><p className="muted small">Depois</p><p className="pre">{x.after!.text}</p></details> : null}</>}</li>)}</ul></> : <p className="muted">{open.run.number === 1 ? 'Primeiro resultado: não há anterior para comparar.' : 'Nada mudou em relação ao resultado anterior.'}</p>}
      <details><summary>Resultado completo ({open.items.length})</summary>{open.items.map((x, i) => <div className="part" key={i}><strong>{x.label}</strong> <span className="muted small">{line(x)}</span><p className="pre small">{x.text}</p><p className="muted small">{x.reason || x.candidates.filter((c) => c.role === 'primary').map((c) => `${c.score.toLocaleString('pt-BR')} pontos: ${c.terms.join(', ')}`).join('')}</p></div>)}</details></div> : null}</details>;
}

/** O que foi feito neste item, por quem, com o antes e o depois; e as observações da revisão. */
function History({ id }: { id: number }) {
  const [events, setEvents] = useState<Event[] | null>(null); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null); useEffect(() => { void get<{ events: Event[] }>(`/api/admin/elements/${id}/history`).then((r) => setEvents(r.events), () => setErr('Não foi possível carregar o histórico.')); }, [id]);
  const save = () => { setErr(null); void post<{ events: Event[] }>(`/api/admin/elements/${id}/notes`, { note }).then((r) => { setEvents(r.events); setNote(''); }, (e) => setErr(errorText(e, 'Não foi possível salvar.'))); };
  const FIELD: Record<string, string> = { statement: 'enunciado', support: 'texto de apoio', options: 'alternativas', correct: 'gabarito', answer: 'resposta', explanation: 'explicação', source: 'fonte', leftover: 'texto sem lugar', kind: 'tipo', title: 'título', parts: 'partes', primary: 'assunto', secondary: 'outros assuntos', status: 'estado', decision: 'decisão' };
  const show = (v: any): string => (v === null || v === undefined || v === '' ? 'vazio' : Array.isArray(v) ? (v.length ? v.map((x) => (typeof x === 'object' && x ? `${x.label ? `${x.label}) ` : ''}${x.text ?? ''}` : String(x))).join(' | ') : 'vazio') : v === 'confirmed' ? 'confirmado' : v === 'suggested' ? 'sugerido' : v === 'pending' ? 'pendente' : v === 'same' ? 'repetido' : v === 'different' ? 'diferente' : v === 'approved' ? 'aprovado' : v === 'rejected' ? 'rejeitado' : v === 'sent' ? 'rascunho' : String(v));
  const changes = (e: Event) => Object.keys(FIELD).filter((k) => e.after && k in e.after && JSON.stringify(e.before?.[k]) !== JSON.stringify(e.after[k])); const value = (e: Event, side: any, k: string) => (k === 'correct' ? (side?.correct === null || side?.correct === undefined ? 'vazio' : side.options?.[side.correct]?.label ?? '?') : show(side?.[k]));
  return <details className="tools"><summary>Histórico e observações{events?.length ? ` (${events.length})` : ''}</summary>{err ? <Banner kind="error">{err}</Banner> : null}
    <Field label="Nova observação"><TextArea name="note" rows={2} value={note} maxLength={2000} onChange={setNote} /></Field><Button disabled={!note.trim()} onClick={save}>Guardar observação</Button>
    {events?.length === 0 ? <p className="muted small">Ninguém mexeu neste item ainda.</p> : null}<ul className="runs">{events?.map((e) => <li key={e.id}><div><strong>{EVENT[e.action] ?? e.action}</strong> <span className="muted small">{e.actor ?? 'sistema'}, {formatDate(e.at)}</span>{e.note ? <p>{e.note}</p> : null}{changes(e).length ? <ul className="evidence">{changes(e).map((k) => <li key={k}>{FIELD[k]}: <span className="muted">{value(e, e.before, k)}</span> → {value(e, e.after, k)}</li>)}</ul> : null}</div></li>)}</ul></details>;
}

function BlockList({ d, cur }: { d: Detail; cur: Element }) {
  const box = useRef<HTMLDivElement | null>(null); useEffect(() => { const el = box.current?.querySelector<HTMLElement>('[data-in="1"]'); if (el && box.current) box.current.scrollTop = el.offsetTop - box.current.offsetTop - 8; }, [cur.id]);
  let page: number | null = null;
  return <div className="doc-text" ref={box} tabIndex={0} role="region" aria-label="Texto extraído do documento">{d.blocks.map((b) => { const turn = b.page !== page; page = b.page; const mine = b.sequence >= cur.first && b.sequence <= cur.last; return <div key={b.sequence}>{turn && b.page ? <p className="muted small page-mark">Página {b.page}</p> : null}<div className={`blk blk-${b.type}`} data-in={mine ? 1 : 0}><span className="muted small">{BLOCK_LABEL[b.type] ?? b.type}</span><div>{b.raw}</div></div></div>; })}</div>;
}

function ItemEditor({ d, e, act, busy, locked, guard }: { d: Detail; e: Element; act: Act; busy: boolean; locked: boolean; guard: (f: () => boolean) => void }) {
  const [data, setData] = useState(e.data); const un = useUnsaved(data, true); useEffect(() => { guard(un.mayLeave); return () => guard(() => true); }, []); const off = locked || e.status !== 'pending'; const dirty = JSON.stringify(data) !== JSON.stringify(e.data); const [at, setAt] = useState('');
  const inside = d.blocks.filter((b) => b.sequence > e.first && b.sequence <= e.last && !['header', 'footer', 'page_number'].includes(b.type)); const same = d.elements.filter((x) => x.kind === e.kind).sort((a, b) => a.first - b.first); const next = same[same.findIndex((x) => x.id === e.id) + 1];
  return (
    <>
      <div className="row between"><h2 className="panel-title">{label(e)}</h2><span className="row"><StatusBadge status={e.stage === 'published' ? 'published' : e.stage === 'rejected' || e.stage === 'returned' ? 'rejected' : e.stage === 'awaiting_review' ? 'pending' : 'approved'} label={STAGE[e.stage]} />{e.edited ? <span className="badge">Corrigido</span> : null}</span></div>
      {e.path.length ? <p className="muted small">{e.path.join(' › ')}</p> : null}{e.reason ? <Banner kind="info">Motivo da rejeição: {e.reason}</Banner> : null}
      {e.flags.map((f) => <p key={f.code} className="flag">{f.message}</p>)}
      <fieldset className="plain" disabled={off}>{e.kind === 'question' ? <QuestionForm q={data as QuestionContent} set={setData} /> : <SectionForm s={data as SectionContent} set={setData} />}</fieldset>
      {!off ? <><div className="row actions"><Button kind="primary" disabled={busy || !dirty} onClick={() => { un.saved(); void act('edit', { data }, 'Correção salva.'); }}>Salvar correção</Button>{dirty ? <Button disabled={busy} onClick={() => setData(e.data)}>Descartar alterações</Button> : null}{e.edited && !dirty ? <Button disabled={busy} onClick={() => { if (confirm('Voltar ao que foi lido do documento? A sua correção será desfeita.')) void act('restore', {}, 'Voltou ao texto lido do documento.'); }}>Voltar ao texto lido</Button> : null}</div>
        {!dirty && (inside.length > 0 || next) ? <details className="tools"><summary>Separar ou unir</summary>{e.edited ? <p className="muted">Separar e unir releem o documento. Volte ao texto lido antes.</p> : <>
          {inside.length ? <div className="row"><Select aria-label="Onde começa a segunda parte" value={at} onChange={setAt}><option value="">A segunda parte começa em…</option>{inside.map((b) => <option key={b.sequence} value={b.sequence}>{short(b.text, 70)}</option>)}</Select><Button disabled={busy || !at} onClick={() => void act('split', { at: Number(at) }, 'Item separado em dois.')}>Separar</Button></div> : null}
          {next && next.status === 'pending' ? <p><Button disabled={busy} onClick={() => void act('merge', { withId: next.id, withVersion: next.version }, 'Itens unidos.')}>Unir com o próximo: {short(label(next), 40)}</Button></p> : null}</>}</details> : null}</> : null}
    </>
  );
}

function QuestionForm({ q, set }: { q: QuestionContent; set: (q: QuestionContent) => void }) {
  const up = (p: Partial<QuestionContent>) => set({ ...q, ...p }); const opt = (i: number, text: string) => up({ options: q.options.map((o, k) => (k === i ? { ...o, text } : o)) }); const relabel = (o: { text: string }[]) => o.map((x, i) => ({ label: String.fromCharCode(65 + i), text: x.text }));
  const kind = (k: QuestionContent['kind']) => up(k === 'judgment' ? { kind: k, options: [{ label: 'C', text: 'Certo' }, { label: 'E', text: 'Errado' }], correct: null } : k === 'discursive' ? { kind: k, options: [], correct: null } : { kind: k, options: q.kind === 'objective' ? q.options : relabel(['', '', '', ''].map((text) => ({ text }))), correct: null });
  const remove = (i: number) => up({ options: relabel(q.options.filter((_, k) => k !== i)), correct: q.correct === null || q.correct === i ? null : q.correct > i ? q.correct - 1 : q.correct });
  return (
    <>
      <div className="grid2"><Field label="Tipo"><Select name="kind" value={q.kind} onChange={(v) => kind(v as QuestionContent['kind'])}>{Object.entries(Q_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Fonte"><TextInput name="source" value={q.source} maxLength={300} onChange={(source) => up({ source })} /></Field></div>
      {q.support ? <Field label="Texto de apoio"><TextArea name="support" rows={5} value={q.support} onChange={(support) => up({ support })} /></Field> : null}
      <Field label="Enunciado"><TextArea name="statement" rows={6} value={q.statement} onChange={(statement) => up({ statement })} /></Field>
      {q.kind !== 'discursive' ? <fieldset className="options-edit"><legend>{q.kind === 'objective' ? 'Alternativas: marque a correta' : 'Gabarito'}</legend>
        {q.options.map((o, i) => <div className="row" key={i}><label className="pick"><input type="radio" name="correct" checked={q.correct === i} onChange={() => up({ correct: i })} aria-label={`${o.label} é a correta`} /><span className="letter">{o.label}</span></label>{q.kind === 'objective' ? <><TextArea rows={o.text.length > 60 ? 3 : 1} aria-label={`Alternativa ${o.label}`} value={o.text} onChange={(t) => opt(i, t)} /><button type="button" className="btn btn-ghost btn-sm" aria-label={`Remover alternativa ${o.label}`} onClick={() => remove(i)}>Remover</button></> : <span>{o.text}</span>}</div>)}
        {q.correct === null ? <p className="flag">O documento não informa o gabarito com segurança. Marque a correta.</p> : null}{q.kind === 'objective' && q.options.length < 10 ? <Button onClick={() => up({ options: relabel([...q.options, { text: '' }]) })}>Incluir alternativa</Button> : null}</fieldset>
        : <Field label="Resposta esperada"><TextArea name="answer" rows={3} value={q.answer} onChange={(answer) => up({ answer })} /></Field>}
      <Field label="Explicação"><TextArea name="explanation" rows={3} value={q.explanation} onChange={(explanation) => up({ explanation })} /></Field>
      {q.leftover ? <Field label="Texto sem lugar" hint="Copie para o campo certo e apague daqui."><TextArea name="leftover" rows={3} value={q.leftover} onChange={(leftover) => up({ leftover })} /></Field> : null}
    </>
  );
}

function SectionForm({ s, set }: { s: SectionContent; set: (s: SectionContent) => void }) {
  const parts = (p: Part[]) => set({ ...s, parts: p }); const move = (i: number, by: number) => { const p = [...s.parts]; const [x] = p.splice(i, 1); p.splice(i + by, 0, x!); parts(p); };
  return (
    <>
      <Field label="Título"><TextInput name="title" value={s.title} maxLength={200} onChange={(title) => set({ ...s, title })} /></Field>
      {s.parts.map((p, i) => <div className="part" key={i}><div className="row between"><Select aria-label={`Tipo da parte ${i + 1}`} value={p.type} onChange={(type) => parts(s.parts.map((x, k) => (k === i ? { ...x, type } : x)))}>{Object.entries(PART_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <span className="row"><button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} aria-label={`Subir parte ${i + 1}`} onClick={() => move(i, -1)}>↑</button><button type="button" className="btn btn-ghost btn-sm" disabled={i === s.parts.length - 1} aria-label={`Descer parte ${i + 1}`} onClick={() => move(i, 1)}>↓</button><button type="button" className="btn btn-ghost btn-sm" aria-label={`Remover parte ${i + 1}`} onClick={() => parts(s.parts.filter((_, k) => k !== i))}>Remover</button></span></div>
        <TextArea aria-label={`Texto da parte ${i + 1}`} rows={Math.min(8, Math.max(2, Math.ceil(p.text.length / 60), p.text.split('\n').length + 1))} value={p.text} onChange={(text) => parts(s.parts.map((x, k) => (k === i ? { ...x, text } : x)))} /></div>)}
    </>
  );
}

function Classification({ e, structure, act, busy, locked, subjectId, mayLeave, onNext }: { e: Element; structure: Structure | null; act: Act; busy: boolean; locked: boolean; subjectId: number; mayLeave: () => boolean; onNext: () => void }) {
  const primary = e.nodes.find((n) => n.role === 'primary'); const second = e.nodes.filter((n) => n.role === 'secondary'); const rest = e.nodes.filter((n) => n.role === 'candidate' && n.score > 0); const out = e.nodes.filter((n) => n.role === 'eliminated'); const off = locked || e.status !== 'pending' || busy; const [pick, setPick] = useState(''); const [reason, setReason] = useState(''); const [lesson, setLesson] = useState('');
  const save = (p: number, extra: number[], msg: string) => { if (mayLeave()) void act('classification', { primary: p, secondary: extra.filter((x) => x !== p) }, msg); }; const ids = second.map((n) => n.nodeId); const subjects = structure ? [...structure.subjects].sort((a, b) => Number(b.id === subjectId) - Number(a.id === subjectId)) : []; const lessons = structure?.subjects.flatMap((s) => s.topics).find((t) => t.id === primary?.nodeId)?.lessons ?? [];
  const evidence = (n: Element['nodes'][number]) => n.evidence.length ? <ul className="evidence">{n.evidence.map((x, i) => <li key={i}>{x.kind === 'exclusion' ? 'Exclusão' : TERM_KIND[x.kind]}: <strong>{x.term}</strong> <span className="muted">({x.where}{x.points ? `, ${x.points.toLocaleString('pt-BR')} pt` : ''}{x.approved ? '' : ', termo não conferido'})</span></li>)}</ul> : null;
  const strong = e.duplicates.filter((x) => x.match === 'identical' || x.match === 'equivalent' || x.decision === 'same'); const weak = e.duplicates.filter((x) => !strong.includes(x));
  const dup = (x: Element['duplicates'][number]) => <div className="cand" key={x.id}><strong>{MATCH[x.match]}</strong> <span className="muted small">{x.kind === 'element' ? <Link to={`/admin/materiais/${x.documentId}`}>material #{x.documentId}</Link> : x.kind === 'revision' ? <Link to={`/admin/revisoes/${x.otherId}`}>rascunho #{x.otherId}</Link> : x.kind === 'question' ? `questão #${x.otherId} do app` : `aula #${x.otherId} do app`}</span><p className="small">{short(x.text, 160)}</p><p className="muted small">{x.note}</p>
    {off ? (x.decision ? <p className="small">{x.decision === 'same' ? 'Marcado como repetido.' : 'Marcado como diferente.'}</p> : null) : <div className="chips" role="group" aria-label="É a mesma coisa?">{([['different', 'É diferente'], ['same', 'É repetido']] as const).map(([v, l]) => <button type="button" key={v} className={`chip ${x.decision === v ? 'on' : ''}`} aria-pressed={x.decision === v} onClick={() => { if (mayLeave()) void act('duplicate', { duplicateId: x.id, decision: x.decision === v ? null : v }); }}>{l}</button>)}</div>}</div>;
  const card = (n: Element['nodes'][number], actions: boolean) => <div className="cand" key={n.nodeId}><strong>{n.name}</strong><div className="muted small">{n.path}{n.score ? ` · ${n.score.toLocaleString('pt-BR')} pontos` : ''}</div>{evidence(n)}{actions && !off ? <div className="row"><Button onClick={() => save(n.nodeId, ids, 'Assunto principal definido.')}>Usar como principal</Button>{primary && n.role !== 'secondary' ? <Button onClick={() => save(primary.nodeId, [...ids, n.nodeId], 'Assunto associado.')}>Também trata disto</Button> : null}{n.role === 'secondary' && primary ? <Button onClick={() => save(primary.nodeId, ids.filter((x) => x !== n.nodeId), 'Associação removida.')}>Remover</Button> : null}</div> : null}</div>;
  return (
    <>
      <h2 className="panel-title">Assunto</h2>
      {primary ? <><p className="muted small">{e.classStatus === 'suggested' ? 'Sugestão do sistema. Aprovar o item confirma.' : 'Definido por uma pessoa.'}</p>{card(primary, false)}</> : <p className="flag">Pendente. {e.classReason}</p>}
      {second.length ? <><h3>Também trata de</h3>{second.map((n) => card(n, true))}</> : null}
      {!off ? <div className="row"><Select aria-label="Escolher assunto na árvore" name="topic" value={pick} onChange={setPick}><option value="">Escolher na árvore…</option>{subjects.map((s) => <optgroup key={s.id} label={s.name}>{s.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}</Select>{pick ? <><Button onClick={() => save(Number(pick), ids, 'Assunto principal definido.')}>Usar como principal</Button>{primary ? <Button onClick={() => save(primary.nodeId, [...ids, Number(pick)], 'Assunto associado.')}>Também trata disto</Button> : null}</> : null}</div> : null}
      {rest.length ? <details open={!primary}><summary>Outros candidatos ({rest.length})</summary>{rest.map((n) => card(n, true))}</details> : null}{out.length ? <details><summary>Eliminados por exclusão ({out.length})</summary>{out.map((n) => card(n, true))}</details> : null}
      {strong.length ? <><h3>Repetição para decidir</h3>{strong.map(dup)}</> : null}
      <h2 className="panel-title decide">Decisão</h2>
      {e.status === 'pending' ? <>{e.problems.length ? <ul className="problems">{e.problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="muted small">Sem pendências.</p>}
        {!locked ? <><Button kind="primary" disabled={off || e.problems.length > 0} onClick={() => { if (mayLeave()) void act('decision', { action: 'approve' }, 'Item aprovado.').then((k) => { if (k) onNext(); }); }}>Aprovar</Button>
          <details className="tools"><summary>Rejeitar</summary><Field label="Motivo"><TextInput name="reason" value={reason} maxLength={300} onChange={setReason} /></Field><Button kind="danger" disabled={off || !reason.trim()} onClick={() => { if (mayLeave()) void act('decision', { action: 'reject', reason }, 'Item rejeitado.').then((k) => { if (k) onNext(); }); }}>Rejeitar item</Button></details></> : null}</> : null}
      {e.status === 'approved' ? <>{e.sendProblems.length ? <p className="flag">{e.sendProblems.join(' ')}</p> : !locked ? <>{e.kind === 'question' ? <Field label="Lição" hint={lessons.length ? 'Pode ser definida depois, no rascunho.' : 'Este assunto ainda não tem lição. O rascunho fica sem lição até existir uma.'}><Select name="lesson" value={lesson} onChange={setLesson}><option value="">Definir depois</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</Select></Field> : null}<Button kind="primary" disabled={busy} onClick={() => void act('send', { lessonId: lesson ? Number(lesson) : null }, 'Rascunho criado. Agora ele segue a revisão de sempre.')}>Transformar em rascunho</Button></> : null}{!locked ? <p><Button disabled={busy} onClick={() => void act('decision', { action: 'reopen' }, 'Item reaberto.')}>Reabrir</Button></p> : null}</> : null}
      {e.status === 'rejected' && !locked ? <Button disabled={busy} onClick={() => void act('decision', { action: 'reopen' }, 'Item reaberto.')}>Reabrir</Button> : null}{e.revision ? <p><Link to={`/admin/revisoes/${e.revision.id}`}>Abrir o rascunho em Revisões</Link></p> : null}
      {e.stage === 'returned' ? <><p className="flag">O rascunho foi descartado em Revisões. Reabra o item para corrigir e enviar de novo.</p>{!locked ? <Button disabled={busy} onClick={() => void act('decision', { action: 'reopen' }, 'Item reaberto.')}>Reabrir</Button> : null}</> : null}
      {e.decidedBy && e.status !== 'pending' ? <p className="muted small">Decisão de {e.decidedBy}, em {formatDate(e.decidedAt)}.</p> : null}
      {weak.length ? <details><summary>Textos parecidos ({weak.length})</summary>{weak.map(dup)}</details> : null}
      <History id={e.id} />
    </>
  );
}
