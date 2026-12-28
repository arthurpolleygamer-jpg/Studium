import { Bar } from '../Bar';
import { useEffect, useRef, useState } from 'react';
import type { ExamResult } from '../../../shared/api';
import { Link } from '../../shared/router';
import { Tabs } from '../a11y';
import { ReportProblem } from '../Report';
import { QuestionText, RichText } from '../RichText';

const STATUS = { right: 'Certa', wrong: 'Errada', blank: 'Em branco', annulled: 'Anulada' } as const;
const used = (s: number) => { const m = Math.round(s / 60); return m < 1 ? 'menos de 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export function ExamResultView({ r }: { r: ExamResult }) {
  const missed = r.items.filter((i) => i.status === 'wrong' || i.status === 'blank'); const [tab, setTab] = useState<'missed' | 'all'>(missed.length > 0 ? 'missed' : 'all');
  const title = useRef<HTMLHeadingElement | null>(null); useEffect(() => { title.current?.focus(); }, []);
  const list = (tab === 'missed' ? missed : r.items).map((i) => ({ ...i, n: r.items.indexOf(i) + 1 }));
  return (
    <main className="screen result exam-result">
      <div className="center"><div className="eyebrow violet">{r.title}</div><h1 className="display" ref={title} tabIndex={-1}>{r.correct} de {r.total} corretas</h1>
        <p className="lead">{r.timeout ? 'O tempo acabou e a prova foi entregue com o que você já tinha respondido.' : `Prova entregue em ${used(r.secondsUsed)}.`}</p></div>
      <div className="tiles three"><div className="stat"><div className="stat-n">{r.percent}%</div><div className="stat-l">Acertos</div></div><div className="stat"><div className="stat-n">{r.blank}</div><div className="stat-l">Em branco</div></div><div className="stat"><div className="stat-n amber">+{r.xpEarned}</div><div className="stat-l">XP ganho</div></div></div>
      {r.subjects.length > 0 ? <section className="card settings" aria-label="Por área"><div className="strong">Por área</div>{r.subjects.map((s) => { const p = Math.round((s.correct / s.total) * 100); return <div key={s.name} className="area"><div className="row small" style={{ justifyContent: 'space-between' }}><span>{s.name}</span><span className="muted">{s.correct} de {s.total}</span></div><div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label={`Acertos em ${s.name}`}><Bar pct={p} /></div></div>; })}</section> : null}
      <p className="muted small para exam-note">Contagem simples de acertos. Não é a nota do ENEM, que usa outro cálculo (TRI).{r.annulled > 0 ? ` ${r.annulled === 1 ? '1 questão foi anulada e não contou' : `${r.annulled} questões foram anuladas e não contaram`}.` : ''}{r.items.some((i) => i.status === 'wrong') ? ' As questões que você errou entram na revisão.' : ''}</p>
      <Link to="/simulados" className="btn btn-primary btn-lg">Voltar aos simulados</Link>
      <h2 className="subtitle">Correção</h2>
      <Tabs id="correcao" label="Questões" listClass="tabs" tabClass="tab" value={tab} onChange={setTab} items={[{ value: 'missed', label: `Não acertei (${missed.length})` }, { value: 'all', label: `Todas (${r.items.length})` }]} />
      <div key={tab} className="fade" role="tabpanel" id="correcao-panel" aria-labelledby={`correcao-tab-${tab}`}>
        {list.length === 0 ? <p className="muted">Você acertou todas. Parabéns!</p> : <ol className="mistakes">{list.map((i) => (
          <li key={i.questionId} className="card mistake"><div className="row" style={{ justifyContent: 'space-between' }}><span className="pill dark">Questão {i.n}</span><span className={`small strong st-${i.status}`}>{STATUS[i.status]}</span></div>
            <QuestionText prompt={i.prompt} image={i.image} />
            {i.status === 'wrong' ? <div className="small"><span className="tag-no">Sua resposta:</span> <RichText source={i.selected ?? ''} inline /></div> : null}
            <div className="small"><span className="tag-ok">Certa:</span> <RichText source={i.correct} inline /></div><div className="muted small explain"><RichText source={i.explanation} breaks /></div><ReportProblem questionId={i.questionId} /></li>
        ))}</ol>}
      </div>
    </main>
  );
}
