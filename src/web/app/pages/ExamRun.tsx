import { useEffect, useRef, useState } from 'react';
import { isComplete, type InteractionResponse } from '../../../shared/interactions';
import type { AttemptQuestion, ExamAttemptResponse, ExamResult, ExamSession } from '../../../shared/api';
import { ApiError, errorText, get, post, put } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';
import { Close } from '../icons';
import { Interact } from '../Interact';
import { QuestionPrompt } from '../RichText';
import { ExamResultView } from './ExamResult';
import { Option } from './Quiz';

type Ans = { position: number | null; response?: InteractionResponse | null; flagged: boolean };
const given = (a: Ans | undefined, q?: AttemptQuestion): boolean => !!a && (q?.interaction ? isComplete(q.interaction, a.response ?? null) : a.position !== null || (a.response ?? null) !== null);
export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(s / 3600); const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0'); const ss = String(s % 60).padStart(2, '0'); return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`; };
const WARN = [10, 5, 1]; // minutos em que o leitor de tela avisa

export function ExamRun({ attemptId }: { attemptId: number }) {
  const [r, setR] = useState<ExamAttemptResponse | null>(null); const [err, setErr] = useState<string | null>(null); const [notFound, setNotFound] = useState(false);
  useEffect(() => { get<ExamAttemptResponse>(`/api/exam-attempts/${attemptId}`).then(setR).catch((e) => { if (e instanceof ApiError && e.status === 404) setNotFound(true); else setErr(errorText(e, 'Não foi possível abrir a prova. Tente recarregar a página.')); }); }, [attemptId]);
  if (notFound) return <main className="screen"><h1 className="title">Prova não encontrada</h1><p className="lead">Ela não existe ou não é sua.</p><Link to="/simulados" className="btn btn-primary btn-lg">Ver simulados</Link></main>;
  if (err) return <main className="screen"><Banner kind="error">{err}</Banner><Link to="/simulados" className="btn btn-primary btn-lg">Voltar</Link></main>;
  if (!r) return <main className="screen"><Loading /></main>;
  return r.state === 'finished' ? <ExamResultView r={r.result} /> : <Running s={r.session} onDone={(result) => setR({ state: 'finished', result })} />;
}

function Running({ s, onDone }: { s: ExamSession; onDone: (r: ExamResult) => void }) {
  const [ans, setAns] = useState<Record<number, Ans>>(() => Object.fromEntries(s.answers.map((a) => [a.questionId, { position: a.position, response: a.response ?? null, flagged: a.flagged }])));
  const [idx, setIdx] = useState(() => { const i = s.answers.findIndex((a) => !given(a)); return i === -1 ? 0 : i; });
  // Tempo restante medido com o relógio monotônico do navegador a partir da hora do servidor: mudar a hora do aparelho não altera nada.
  const base = useRef(performance.now()); const budget = useRef(Date.parse(s.deadlineAt) - Date.parse(s.serverNow)); const [left, setLeft] = useState(budget.current);
  const [say, setSay] = useState(''); const [view, setView] = useState<'question' | 'map'>('question'); const [ending, setEnding] = useState(false); const [endErr, setEndErr] = useState<string | null>(null);
  // O que ainda não chegou ao servidor. Cada questão guarda só o estado mais recente; um envio por vez.
  const pending = useRef(new Map<number, Ans>()); const sending = useRef<Promise<void> | null>(null); const [unsaved, setUnsaved] = useState(false); const over = useRef(false);
  const focus = useRefocus<HTMLElement>(`${view}:${idx}`);

  function flush(): Promise<void> {
    sending.current ??= (async () => {
      try {
        while (pending.current.size > 0) {
          const [q, a] = pending.current.entries().next().value as [number, Ans];
          await put(`/api/exam-attempts/${s.attemptId}/answers`, { questionId: q, ...(given(a, s.questions.find((x) => x.id === q)) ? (a.position !== null ? { position: a.position } : { response: a.response }) : { position: null }), flagged: a.flagged });
          if (pending.current.get(q) === a) pending.current.delete(q); // mudou durante o envio: continua na fila
        }
        setUnsaved(false);
      } catch (e) { if (e instanceof ApiError && e.code === 'exam_over') { pending.current.clear(); void finish(true); } else setUnsaved(true); }
      finally { sending.current = null; }
    })();
    return sending.current;
  }
  function change(q: number, a: Ans) { setAns((m) => ({ ...m, [q]: a })); pending.current.set(q, a); void flush(); }
  async function finish(auto = false) {
    if (over.current) return; over.current = true; setEnding(true); setEndErr(null);
    try {
      if (!auto) { await flush(); if (pending.current.size > 0) throw new ApiError(0, 'network', 'Algumas respostas ainda não foram salvas. Verifique sua internet e tente entregar de novo.'); }
      onDone(await post<ExamResult>(`/api/exam-attempts/${s.attemptId}/finish`));
    } catch (e) { over.current = false; setEnding(false); setEndErr(errorText(e, 'Não foi possível entregar. Tente de novo.')); }
  }
  useEffect(() => {
    let last = budget.current;
    const t = setInterval(() => {
      const now = budget.current - (performance.now() - base.current); setLeft(now);
      const w = WARN.find((m) => last > m * 60_000 && now <= m * 60_000); if (w) setSay(`${w === 1 ? 'Falta 1 minuto' : `Faltam ${w} minutos`}.`);
      last = now; if (now <= 0) { clearInterval(t); void flush().then(() => finish(true)); }
    }, 500);
    // Com a tela apagada o navegador pode pausar o contador: ao voltar, confere a hora com o servidor.
    const resync = () => { if (document.visibilityState !== 'visible') return; get<ExamAttemptResponse>(`/api/exam-attempts/${s.attemptId}`).then((r) => { if (r.state === 'finished') { if (!over.current) { over.current = true; pending.current.clear(); onDone(r.result); } return; } budget.current = Date.parse(r.session.deadlineAt) - Date.parse(r.session.serverNow); base.current = performance.now(); }).catch(() => { /* sem rede: segue com a contagem local; o prazo do servidor continua valendo */ }); };
    document.addEventListener('visibilitychange', resync);
    const retry = () => void flush(); window.addEventListener('online', retry);
    const leave = (e: { preventDefault(): void }) => { if (pending.current.size > 0) e.preventDefault(); }; window.addEventListener('beforeunload', leave);
    return () => { clearInterval(t); window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', resync); window.removeEventListener('beforeunload', leave); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const total = s.questions.length; const q = s.questions[idx]!; const a = ans[q.id] ?? { position: null, flagged: false }; const blank = s.questions.filter((x) => !given(ans[x.id], x)).length; const flagged = s.questions.filter((x) => ans[x.id]?.flagged).length;
  const top = (
    <div className="quiz-top">
      <Link to="/simulados" className="icon-btn" aria-label="Sair da prova (o tempo continua contando)"><Close /></Link>
      <div className="grow small strong exam-title">{s.title}</div>
      <span className={left <= 5 * 60_000 ? 'exam-clock low' : 'exam-clock'} role="timer" aria-label={`Tempo restante: ${clock(left)}`}>{clock(left)}</span><span className="sr-only" role="status">{say}</span>
    </div>
  );
  const problems = <>{unsaved ? <div className="banner banner-error" role="alert">Sua última resposta ainda não foi salva. <button type="button" className="link-btn" onClick={() => void flush()}>Tentar salvar de novo</button></div> : null}{endErr ? <Banner kind="error">{endErr}</Banner> : null}</>;

  if (view === 'map') return (
    <main className="quiz">{top}
      <div className="quiz-body"><h1 className="card-title" ref={focus as { current: HTMLHeadingElement | null }} tabIndex={-1}>Suas respostas</h1>
        <p className="muted small para">{total - blank} de {total} respondidas{flagged > 0 ? ` · ${flagged} para rever` : ''}</p>
        <ol className="exam-map">{s.questions.map((x, i) => { const y = ans[x.id]; const done = given(y, x); return <li key={x.id}><button type="button" className={`exam-cell${done ? ' done' : ''}${y?.flagged ? ' flag' : ''}`} aria-label={`Questão ${i + 1}, ${done ? 'respondida' : 'em branco'}${y?.flagged ? ', para rever' : ''}`} onClick={() => { setIdx(i); setView('question'); }}>{i + 1}</button></li>; })}</ol>
        {problems}
        <div className="card settings" role="group" aria-label="Entregar"><div className="small">{blank > 0 ? `Você deixou ${blank === 1 ? '1 questão' : `${blank} questões`} em branco. ` : ''}Depois de entregar, não dá para mudar.</div>
          <button type="button" className="btn btn-primary" disabled={ending} onClick={() => void finish()}>{ending ? 'Entregando…' : 'Entregar prova'}</button><button type="button" className="btn" disabled={ending} onClick={() => setView('question')}>Voltar às questões</button></div>
      </div>
    </main>
  );
  return (
    <main className="quiz">{top}
      <div className="quiz-body" key={q.id}>
        <div className="row" style={{ justifyContent: 'space-between' }}><span className="pill dark">Questão {idx + 1} de {total}</span>
          <button type="button" className={a.flagged ? 'flag-btn small on' : 'flag-btn small'} aria-pressed={a.flagged} onClick={() => change(q.id, { ...a, flagged: !a.flagged })}>{a.flagged ? 'Marcada para rever' : 'Marcar para rever'}</button></div>
        <QuestionPrompt prompt={q.prompt} image={q.image} level={1} label={`Questão ${idx + 1} de ${total}`} focusRef={focus} />
        {q.aiAssisted ? <p className="muted small">Questão escrita com apoio de IA e revisada por pessoas.</p> : null}
        {q.interaction ? <><Interact q={q} value={a.response ?? null} fb={null} onChange={(response) => change(q.id, { ...a, response })} />{a.response ? <button type="button" className="link-btn small" onClick={() => change(q.id, { ...a, response: null })}>Limpar resposta</button> : null}</> : <div className="opts" role="group" aria-label="Alternativas">{q.options.map((o, i) => <Option key={`${q.id}-${o.position}`} q={q} o={o} i={i} selected={a.position} fb={null} onPick={(p) => change(q.id, { ...a, position: p === a.position ? null : p })} />)}</div>}
        {problems}
      </div>
      <div className="quiz-foot exam-foot"><button type="button" className="btn" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>Anterior</button><button type="button" className="btn" onClick={() => setView('map')}>Respostas</button>
        {idx < total - 1 ? <button type="button" className="btn btn-primary" onClick={() => setIdx(idx + 1)}>Próxima</button> : <button type="button" className="btn btn-primary" onClick={() => setView('map')}>Revisar e entregar</button>}</div>
    </main>
  );
}
