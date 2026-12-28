import { Bar } from '../Bar';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReviewFeedback, ReviewQueue } from '../../../shared/api';
import { errorText, get, post } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';
import { isComplete, type InteractionResponse } from '../../../shared/interactions';
import { Interact, Solution } from '../Interact';
import { QuestionPrompt, RichText } from '../RichText';
import { ReportProblem } from '../Report';
import { Bolt, Review as ReviewIcon } from '../icons';
import { Option } from './Quiz';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const when = (days: number) => (days <= 1 ? 'amanhã' : `em ${days} dias`);

export function Review() {
  const [q, setQ] = useState<ReviewQueue | null>(null); const [err, setErr] = useState<string | null>(null);
  const [idx, setIdx] = useState(0); const [sel, setSel] = useState<number | null>(null); const [resp, setResp] = useState<InteractionResponse | null>(null); const [fb, setFb] = useState<ReviewFeedback | null>(null);
  const [busy, setBusy] = useState(false); const [fbErr, setFbErr] = useState<string | null>(null);
  const [right, setRight] = useState(0); const [xp, setXp] = useState(0); const [round, setRound] = useState(0);
  const shownAt = useRef(Date.now()); const sheet = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true; setQ(null); setErr(null); setIdx(0); setSel(null); setResp(null); setFb(null); setRight(0); setXp(0);
    get<ReviewQueue>('/api/review').then((r) => { if (live) { setQ(r); shownAt.current = Date.now(); } })
      .catch((e) => { if (live) setErr(errorText(e, 'Não foi possível carregar a sua revisão. Tente recarregar a página.')); });
    return () => { live = false; };
  }, [round]);
  const prompt = useRefocus<HTMLElement>(`${round}:${idx}`);
  useLayoutEffect(() => { if (fb) sheet.current?.focus(); }, [fb]); // antes da pintura: o foco nunca fica perdido

  if (err) return <Banner kind="error">{err}</Banner>;
  if (!q) return <Loading />;
  const total = q.items.length; const item = q.items[idx];

  const header = (
    <header className="head"><h1 className="title">Revisão</h1>
      {q.dueCount > 0 ? <span className="chip chip-review" role="img" aria-label={`${plural(q.dueCount, 'questão pendente', 'questões pendentes')}`}>{q.dueCount} hoje</span> : null}
    </header>
  );

  if (total === 0) return (
    <>{header}
      <section className="card" aria-label="Nada para revisar"><ReviewIcon /><div className="grow"><div className="card-title">Nada para revisar agora</div>
        <div className="muted small">As questões que você errar ou estudar voltam aqui no momento certo para fixar na memória.</div></div></section>
      <Link to="/trilha" className="btn btn-primary btn-lg">Ir para a trilha</Link>
    </>
  );

  if (!item) {
    const left = q.dueCount - total;
    return (
      <>{header}
        <section className="card" aria-label="Revisão concluída" ref={prompt} tabIndex={-1}><div className="grow"><div className="eyebrow violet">Revisão concluída</div>
          <div className="card-title">{right} de {total} {total === 1 ? 'correta' : 'corretas'}</div>
          <div className="muted small">{xp > 0 ? `+${xp} XP · ` : ''}Cada questão volta quando a sua memória precisar dela.</div></div></section>
        {left > 0 ? <><p className="muted small">Ainda há {plural(left, 'questão pendente', 'questões pendentes')}.</p><button type="button" className="btn btn-primary btn-lg" onClick={() => setRound((n) => n + 1)}>Revisar mais</button></> : null}
        <Link to="/hoje" className={left > 0 ? 'btn btn-link' : 'btn btn-primary btn-lg'}>Voltar para Hoje</Link>
      </>
    );
  }

  const ready = item.question.interaction ? isComplete(item.question.interaction, resp) : sel !== null;
  async function check() {
    if (!ready || !item) return;
    setBusy(true); setFbErr(null);
    try {
      const r = await post<ReviewFeedback>('/api/review/answers', { questionId: item.question.id, ...(item.question.interaction ? { response: resp } : { position: sel }), elapsedMs: Math.min(3_600_000, Date.now() - shownAt.current) });
      setFb(r); if (r.correct) setRight((n) => n + 1); setXp((n) => n + r.xpEarned);
    } catch (e) { setFbErr(errorText(e, 'Não foi possível verificar a resposta. Tente de novo.')); } finally { setBusy(false); }
  }
  const next = () => { setIdx(idx + 1); setSel(null); setResp(null); setFb(null); shownAt.current = Date.now(); };
  const done = idx + (fb ? 1 : 0);

  return (
    <>{header}
      <div className="steps"><div className="track cyan" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Progresso da revisão"><Bar pct={(done / total) * 100} /></div><span className="muted small strong">{idx + 1} de {total}</span></div>
      <section key={item.question.id} className="card review-card enter" aria-label="Questão de revisão">
        <div className="row"><span className="pill dark"><span className="dot-lt" />{item.topicName}</span><span className="muted small">Memória: ~{item.stabilityDays.toLocaleString('pt-BR')} {item.stabilityDays === 1 ? 'dia' : 'dias'}</span></div>
        <QuestionPrompt prompt={item.question.prompt} image={item.question.image} level={2} label={`Questão ${idx + 1} de ${total}`} focusRef={prompt} />
        {item.question.aiAssisted ? <p className="muted small">Questão escrita com apoio de IA e revisada por pessoas.</p> : null}
        {item.question.interaction ? <Interact q={item.question} value={resp} fb={fb} onChange={setResp} /> : <div className="opts" role="group" aria-label="Alternativas">
          {item.question.options.map((o, i) => <Option key={`${item.question.id}-${o.position}`} q={item.question} o={o} i={i} selected={sel} fb={fb} onPick={setSel} />)}
        </div>}
      </section>
      {fbErr ? <Banner kind="error">{fbErr}</Banner> : null}
      {!fb ? <button type="button" className="btn btn-primary btn-lg" disabled={!ready || busy} onClick={() => void check()}>Verificar</button> : (
        <div className={`sheet inline ${fb.correct ? 'ok' : 'no'}`} ref={sheet} tabIndex={-1} role="status" aria-live="polite">
          <div className="sheet-head"><div className="sheet-title">{fb.correct ? 'Correto!' : 'Quase. Veja o porquê'}</div>{fb.xpEarned > 0 ? <span className="chip chip-xp small"><Bolt />+{fb.xpEarned} XP</span> : null}</div>
          <Solution fb={fb} /><div className="small explain"><RichText source={fb.explanation} breaks /></div>
          <p className="small strong" style={{ margin: 0 }}>Esta questão volta {when(fb.intervalDays)}.</p>
          <button type="button" className="btn btn-lg sheet-btn" onClick={next}>{idx === total - 1 ? 'Concluir revisão' : 'Continuar'}</button>
          <ReportProblem questionId={item.question.id} />
        </div>
      )}
    </>
  );
}
