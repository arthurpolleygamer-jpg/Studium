import { Bar } from '../Bar';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AnswerFeedback, AttemptQuestion, AttemptResult, AttemptStart, Mistake, TodayResponse } from '../../../shared/api';
import { ApiError, errorText, get, post } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';
import { isComplete, type InteractionResponse } from '../../../shared/interactions';
import { Interact, SelfGrade, Solution } from '../Interact';
import { QuestionPrompt, QuestionText, RichText } from '../RichText';
import { ReportProblem } from '../Report';
import { Bolt, Check, Close, Flame, GoldStar, Review, Sparks } from '../icons';

const LETTERS = 'ABCDEFGHIJ';
const DIFF = { facil: 'Nível fácil', medio: 'Nível médio', dificil: 'Nível difícil' } as const;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Option({ q, o, i, selected, fb, onPick }: { q: AttemptQuestion; o: AttemptQuestion['options'][number]; i: number; selected: number | null; fb: AnswerFeedback | null; onPick: (p: number) => void }) {
  const correct = fb !== null && o.position === fb.correctPosition; const wrong = fb !== null && o.position === fb.selectedPosition && !fb.correct;
  const on = fb === null && selected === o.position; const cls = correct ? 'opt correct' : wrong ? 'opt wrong' : on ? 'opt on' : 'opt';
  return (
    <button type="button" className={cls} disabled={fb !== null} aria-pressed={fb === null ? on : undefined} data-q={q.id} onClick={() => onPick(o.position)}>
      <span className="opt-letter">{correct ? <Check size={16} /> : wrong ? <Close /> : LETTERS[i]}</span>
      <RichText source={o.label} inline />
      {correct && fb !== null && fb.xpEarned > 0 ? <span className="xp-float" aria-hidden="true">+{fb.xpEarned} XP</span> : null}
      {correct ? <span className="sr-only"> (resposta correta)</span> : wrong ? <span className="sr-only"> (sua resposta, incorreta)</span> : null}
    </button>
  );
}

/** "Ver o que errei": busca só quando a pessoa pede. */
function Mistakes({ attemptId }: { attemptId: number }) {
  const [items, setItems] = useState<Mistake[] | null>(null); const [open, setOpen] = useState(false); const [err, setErr] = useState<string | null>(null);
  function toggle() {
    setOpen(!open); setErr(null);
    if (!open && !items) get<{ items: Mistake[] }>(`/api/attempts/${attemptId}/mistakes`).then((r) => setItems(r.items)).catch((e) => setErr(errorText(e, 'Não foi possível carregar. Tente de novo.')));
  }
  return (
    <>
      <button type="button" className="btn mistakes-btn" aria-expanded={open} onClick={toggle}>{open ? 'Ocultar o que errei' : 'Ver o que errei'}</button>
      {open && err ? <Banner kind="error">{err}</Banner> : null}
      {open && items ? <ol className="mistakes fade">{items.map((m) => (
        <li key={m.questionId} className="card mistake"><QuestionText prompt={m.prompt} image={m.image} />
          <div className="small"><span className="tag-no">Sua resposta:</span> <RichText source={m.selected} inline /></div><div className="small"><span className="tag-ok">Certa:</span> <RichText source={m.correct} inline /></div>
          <div className="muted small explain"><RichText source={m.explanation} breaks /></div><ReportProblem questionId={m.questionId} /></li>
      ))}</ol> : null}
    </>
  );
}

function Result({ r, name, lessonTitle, onRetry }: { r: AttemptResult; name: string; lessonTitle: string; onRetry: () => void }) {
  const [today, setToday] = useState<TodayResponse | null>(null);
  useEffect(() => { get<TodayResponse>('/api/today').then(setToday).catch(() => setToday(null)); }, []);
  const title = useRef<HTMLHeadingElement | null>(null); useEffect(() => { title.current?.focus(); }, []);
  const first = name.split(' ')[0];
  return (
    <main className="screen result">
      <div className="center">
        {r.passed ? <div className={r.starsLit.length > 0 ? 'star-wrap lit' : 'star-wrap'}><GoldStar />{r.starsLit.length > 0 ? <Sparks /> : null}</div> : null}
        <div className={`eyebrow ${r.passed ? 'amber' : 'coral'}`}>{r.passed ? 'Lição concluída' : 'Quase lá'}</div>
        <h1 className="display" ref={title} tabIndex={-1}>{r.passed ? `Bom trabalho, ${first}.` : 'Ainda não foi desta vez.'}</h1>
        <p className="lead">{r.passed ? `${lessonTitle}: ${r.correct} de ${r.total} corretas.` : `Você acertou ${r.correct} de ${r.total}. Para avançar, o mínimo é ${r.passPercent}%. Errar faz parte: as questões erradas entram na revisão.`}</p>
      </div>
      <div className="tiles three">
        <div className="stat"><div className="stat-n amber">+{r.xp.total}</div><div className="stat-l">XP ganho</div></div>
        <div className="stat"><div className="stat-n mint">{r.correct}/{r.total}</div><div className="stat-l">Acertos</div></div>
        <div className="stat"><div className="stat-n">{r.percent}%</div><div className="stat-l">Aproveitamento</div></div>
      </div>
      {r.leveledUp ? <div className="card"><div className="grow"><div className="strong">Você subiu para o nível {r.summary.level}</div><div className="muted small">{r.summary.rank}</div></div></div> : null}
      {r.starsLit.map((s) => <div key={s.slug} className="card"><div className="grow"><div className="strong">Estrela acesa: {s.name}</div><div className="muted small">Você concluiu este tópico.</div></div></div>)}
      {r.unlocked.map((s) => <div key={s.slug} className="card"><div className="grow"><div className="strong">Novo tópico liberado: {s.name}</div></div></div>)}
      {today ? (
        <div className="card"><Flame size={28} /><div className="grow"><div className="strong">{today.streak.current > 0 ? `Sequência de ${plural(today.streak.current, 'dia', 'dias')}` : 'Comece sua sequência amanhã'}</div>
          <div className="muted small">{today.daily.reached ? `Meta diária cumprida: ${today.daily.done} de ${today.daily.target} questões` : `Meta diária: ${today.daily.done} de ${today.daily.target} questões`}</div></div></div>
      ) : null}
      {r.mistakeQuestionIds.length > 0 ? <div className="card review"><Review /><div className="grow small">{plural(r.mistakeQuestionIds.length, 'questão errada entrou', 'questões erradas entraram')} na revisão.</div></div> : null}
      {r.mistakeQuestionIds.length > 0 ? <Mistakes attemptId={r.attemptId} /> : null}
      <div className="grow" />
      {r.passed
        ? <Link to="/hoje" className="btn btn-primary btn-lg">Continuar</Link>
        : <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>Tentar de novo</button>}
      <Link to="/trilha" className="btn btn-link">Voltar à trilha</Link>
    </main>
  );
}

export function Quiz({ lessonId, name }: { lessonId: number; name: string }) {
  const [att, setAtt] = useState<AttemptStart | null>(null); const [err, setErr] = useState<string | null>(null);
  const [idx, setIdx] = useState(0); const [sel, setSel] = useState<number | null>(null); const [resp, setResp] = useState<InteractionResponse | null>(null); const [fb, setFb] = useState<AnswerFeedback | null>(null);
  const [busy, setBusy] = useState(false); const [fbErr, setFbErr] = useState<string | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null); const [round, setRound] = useState(0);
  const shownAt = useRef(Date.now()); const sheet = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true; setAtt(null); setErr(null); setResult(null); setSel(null); setResp(null); setFb(null);
    post<AttemptStart>(`/api/lessons/${lessonId}/attempts`).then((a) => {
      if (!live) return;
      const done = new Set(a.answered.filter((x) => !x.pending).map((x) => x.questionId)); const first = a.questions.findIndex((q) => !done.has(q.id));
      setAtt(a); setIdx(first === -1 ? a.questions.length : first); const open = a.answered.find((x) => x.pending && x.questionId === a.questions[first]?.id); if (open) { setResp(open.response ?? null); setFb(open); } // discursiva entregue, falta a autoavaliação
       shownAt.current = Date.now();
    }).catch((e) => { if (live) setErr(e instanceof ApiError && (e.status === 409 || e.status === 404) ? e.message : errorText(e, 'Não foi possível iniciar a lição. Tente de novo.')); });
    return () => { live = false; };
  }, [lessonId, round]);
  const prompt = useRefocus<HTMLElement>(`${round}:${att?.attemptId ?? 0}:${idx}`);
  useLayoutEffect(() => { if (fb) sheet.current?.focus(); }, [fb]); // antes da pintura: o foco nunca fica perdido

  async function finish(a: AttemptStart) {
    setBusy(true); setFbErr(null);
    try { setResult(await post<AttemptResult>(`/api/attempts/${a.attemptId}/finish`)); } catch (e) { setFbErr(errorText(e, 'Não foi possível concluir a lição. Tente de novo.')); } finally { setBusy(false); }
  }
  // Tentativa retomada em que tudo já foi respondido: conclui direto.
  useEffect(() => { if (att && !result && idx >= att.questions.length && !busy && !fbErr) void finish(att); }, [att, idx]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <main className="screen"><Banner kind="error">{err}</Banner><Link to={`/licao/${lessonId}`} className="btn btn-primary btn-lg">Voltar</Link></main>;
  if (!att) return <main className="screen"><Loading /></main>;
  if (result) return <Result r={result} name={name} lessonTitle={att.lesson.title} onRetry={() => setRound((n) => n + 1)} />;
  const q = att.questions[idx];
  if (!q) return <main className="screen">{fbErr ? <><Banner kind="error">{fbErr}</Banner><button type="button" className="btn btn-primary btn-lg" onClick={() => void finish(att)}>Tentar de novo</button></> : <Loading />}</main>;

  const ready = q.interaction ? isComplete(q.interaction, resp) : sel !== null;
  const total = att.questions.length; const last = idx === total - 1;
  async function check() {
    if (!ready || !att || !q) return;
    setBusy(true); setFbErr(null);
    try { setFb(await post<AnswerFeedback>(`/api/attempts/${att.attemptId}/answers`, { questionId: q.id, ...(q.interaction ? { response: resp } : { position: sel }), elapsedMs: Math.min(3_600_000, Date.now() - shownAt.current) })); }
    catch (e) { setFbErr(errorText(e, 'Não foi possível verificar a resposta. Tente de novo.')); } finally { setBusy(false); }
  }
  async function grade(correct: boolean) {
    if (!att || !q) return; setBusy(true); setFbErr(null);
    try { setFb(await post<AnswerFeedback>(`/api/attempts/${att.attemptId}/self-grade`, { questionId: q.id, correct })); } catch (e) { setFbErr(errorText(e, 'Não foi possível registrar. Tente de novo.')); } finally { setBusy(false); }
  }
  function next() { if (!att) return; if (last) { void finish(att); return; } setIdx(idx + 1); setSel(null); setResp(null); setFb(null); shownAt.current = Date.now(); }

  return (
    <main className="quiz">
      <div className="quiz-top">
        <Link to="/trilha" className="icon-btn" aria-label="Sair da lição (seu progresso fica salvo)"><Close /></Link>
        <div className="track thick" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={idx + (fb ? 1 : 0)} aria-label="Progresso da lição"><Bar pct={((idx + (fb ? 1 : 0)) / total) * 100} /></div>
        <span className="muted small strong">{idx + 1}/{total}</span>
      </div>
      <div className="quiz-body" key={q.id}>
        <div className="row"><span className="pill dark"><span className="dot-lt" />{att.lesson.topicName}</span><span className="muted small">{DIFF[q.difficulty]}</span></div>
        <QuestionPrompt prompt={q.prompt} image={q.image} level={1} label={`Questão ${idx + 1} de ${total}`} focusRef={prompt} />
        {q.aiAssisted ? <p className="muted small">Questão escrita com apoio de IA e revisada por pessoas.</p> : null}
        {q.interaction ? <Interact q={q} value={resp} fb={fb} onChange={setResp} /> : <div className="opts" role="group" aria-label="Alternativas">
          {q.options.map((o, i) => <Option key={`${q.id}-${o.position}`} q={q} o={o} i={i} selected={sel} fb={fb} onPick={setSel} />)}
        </div>}
      </div>
      {fbErr ? <div className="quiz-foot"><Banner kind="error">{fbErr}</Banner></div> : null}
      {!fb ? (
        <div className="quiz-foot"><button type="button" className="btn btn-primary btn-lg" disabled={!ready || busy} onClick={() => void check()}>Verificar</button></div>
      ) : (
        <div className={`sheet ${fb.correct || fb.pending ? 'ok' : 'no'}`} ref={sheet} tabIndex={-1} role="status" aria-live="polite">
          <div className="sheet-head"><div className="sheet-title">{fb.pending ? 'Compare com o modelo' : fb.solution?.format === 'open_text' ? (fb.correct ? 'Muito bem!' : 'Anotado') : fb.correct ? 'Correto!' : 'Quase. Veja o porquê'}</div>{fb.xpEarned > 0 ? <span className="chip chip-xp small"><Bolt />+{fb.xpEarned} XP</span> : null}</div>
          <Solution fb={fb} /><SelfGrade fb={fb} busy={busy} onGrade={(ok) => void grade(ok)} />
          {fb.pending ? null : <div className="small explain"><RichText source={fb.explanation} breaks /></div>}
          {fb.correct || fb.solution?.format === 'open_text' ? null : <p className="small strong" style={{ margin: 0 }}>Esta questão volta na sua revisão.</p>}
          {fb.pending ? null : <button type="button" className="btn btn-lg sheet-btn" disabled={busy} onClick={next}>{last ? 'Ver resultado' : fb.correct ? 'Continuar' : 'Entendi'}</button>}
          <ReportProblem questionId={q.id} />
        </div>
      )}
    </main>
  );
}
