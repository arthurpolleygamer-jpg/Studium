import { useData } from '../data';
import { useEffect, useState } from 'react';
import type { ExamListItem, ExamsResponse } from '../../../shared/api';
import { errorText, get, post } from '../../shared/http';
import { Link, navigate } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);

function Card({ e, locked }: { e: ExamListItem; locked: boolean }) {
  const [asking, setAsking] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const rules = useRefocus<HTMLDivElement>(asking);
  async function start() {
    setBusy(true); setErr(null);
    try { const { attemptId } = await post<{ attemptId: number }>(`/api/exams/${e.id}/attempts`); navigate(`/simulados/${attemptId}`); } catch (x) { setErr(errorText(x, 'Não foi possível começar. Tente de novo.')); setBusy(false); }
  }
  const last = e.history[0];
  return (
    <section className="card settings" aria-label={e.title}>
      <div><h2 className="card-title">{e.title}</h2><div className="muted small">{e.questionCount > 0 ? `${plural(e.questionCount, 'questão', 'questões')} · ${duration(e.durationMinutes)}` : 'Indisponível agora'}</div></div>
      <p className="muted para">{e.description}</p>
      {e.history.length > 0 ? <ul className="exam-history">{e.history.slice(0, 3).map((h) => <li key={h.attemptId}><Link to={`/simulados/${h.attemptId}`}>{new Date(h.finishedAt).toLocaleDateString('pt-BR')}: {h.correct} de {h.total}</Link></li>)}</ul> : null}
      {err ? <Banner kind="error">{err}</Banner> : null}
      {e.open ? <Link to={`/simulados/${e.open.attemptId}`} className="btn btn-primary">Continuar prova</Link>
        : locked || e.questionCount === 0 ? null
        : !asking ? <button type="button" className={last ? 'btn' : 'btn btn-primary'} onClick={() => setAsking(true)}>{last ? 'Fazer de novo' : 'Começar'}</button>
        : <div className="exam-rules" ref={rules} tabIndex={-1} role="group" aria-label="Antes de começar"><div className="strong">Antes de começar</div>
            <ul className="plain"><li>Você terá {duration(e.durationMinutes)}. O tempo não para, nem se você sair.</li><li>Dá para pular, voltar e mudar respostas até entregar.</li><li>As respostas certas aparecem só no final.</li></ul>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>Começar agora</button><button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>Agora não</button></div>}
    </section>
  );
}

export function Exams() {
  const { data: r, failed } = useData<ExamsResponse>('/api/exams');
  return (
    <>
      <header className="head"><h1 className="title">Simulados</h1></header>
      {!r ? (failed ? <Banner kind="error">Não foi possível carregar os simulados. Tente recarregar a página.</Banner> : <Loading />) : (
        <>
          {r.locked ? <section className="card settings" aria-label="Plano Plus"><div className="strong">Os simulados fazem parte do plano Plus.</div><Link to="/perfil/plano" className="btn btn-primary">Ver planos</Link></section> : null}
          {r.items.length === 0 ? <section className="card"><div className="grow"><div className="card-title">Nenhum simulado por enquanto</div><div className="muted small">Quando a equipe publicar um, ele aparece aqui.</div></div></section> : r.items.map((e) => <Card key={e.id} e={e} locked={r.locked} />)}
        </>
      )}
    </>
  );
}
