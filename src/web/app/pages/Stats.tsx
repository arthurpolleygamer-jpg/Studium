import { Bar } from '../Bar';
import { useState } from 'react';
import type { ActivityResponse, MasteryResponse, MasteryState } from '../../../shared/api';
import { useData } from '../data';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { Tabs } from '../a11y';
import { Back } from '../icons';

const STATE_LABEL: Record<MasteryState, string> = { consolidado: 'Consolidado', em_desenvolvimento: 'Em desenvolvimento', fragil: 'Frágil', sem_evidencia: 'Sem dados ainda' };
const STATE_COLOR: Record<MasteryState, string> = { consolidado: '#3DDC97', em_desenvolvimento: '#FFC24B', fragil: '#FF6B7A', sem_evidencia: '#6E74A6' };
const fmt = (n: number) => n.toLocaleString('pt-BR');
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const LETTER = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']; // índice = getUTCDay

function Chart({ a }: { a: ActivityResponse }) {
  const W = 340, H = 140, n = a.days.length, gap = n > 10 ? 2 : 10, bw = (W - gap * (n - 1)) / n; const max = Math.max(1, ...a.days.map((d) => d.answers));
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="chart" role="img" aria-label={`Questões respondidas por dia, de ${dm(a.days[0]!.date)} a ${dm(a.days[n - 1]!.date)}`}>
      {a.days.map((d, i) => {
        const h = d.answers === 0 ? 3 : Math.max(6, (d.answers / max) * H); const x = i * (bw + gap); const today = i === n - 1;
        return <g key={d.date}><rect data-day={d.date} data-answers={d.answers} x={x} y={H - h} width={bw} height={h} rx={Math.min(6, bw / 2)} fill={d.answers === 0 ? '#2C3160' : today ? '#8E82FF' : '#6A5AF9'} />
          {n <= 7 ? <text x={x + bw / 2} y={H + 16} textAnchor="middle" fontSize="11" fill="#A3A8CF">{LETTER[new Date(`${d.date}T12:00:00Z`).getUTCDay()]}</text> : null}</g>;
      })}
    </svg>
  );
}

export function Stats() {
  const [range, setRange] = useState<7 | 30>(7);
  const activity = useData<ActivityResponse>(`/api/me/activity?days=${range}`); const mastery = useData<MasteryResponse>('/api/mastery'); const act = activity.data; const m = mastery.data;
  const err = (activity.failed && !act) || (mastery.failed && !m) ? 'Não foi possível carregar as estatísticas. Tente recarregar a página.' : null;

  const bySubject = new Map<string, { name: string; answers: number; correct: number }>();
  for (const t of m?.topics ?? []) { const s = bySubject.get(t.subjectSlug) ?? { name: t.subjectName, answers: 0, correct: 0 }; s.answers += t.evidence.answers - t.evidence.repeatsIgnored; s.correct += t.evidence.correct; bySubject.set(t.subjectSlug, s); }
  const areas = [...bySubject.values()].sort((a, b) => (b.answers ? b.correct / b.answers : -1) - (a.answers ? a.correct / a.answers : -1));
  const total = act ? act.days.reduce((s, d) => s + d.answers, 0) : 0;
  return (
    <>
      <div className="row"><Link to="/perfil" className="icon-btn" aria-label="Voltar ao perfil"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Estatísticas</h1></div>
      {err ? <Banner kind="error">{err}</Banner> : null}
      <Tabs id="periodo" label="Período" listClass="subjects" tabClass="subject" value={range === 7 ? '7' : '30'} onChange={(v) => setRange(v === '7' ? 7 : 30)} items={[{ value: '7', label: 'Semana' }, { value: '30', label: 'Mês' }]} />
      <div key={range} className="fade" role="tabpanel" id="periodo-panel" aria-labelledby={`periodo-tab-${range}`}><section className="card stat-card" aria-label="Questões por dia">
        <div className="row" style={{ justifyContent: 'space-between' }}><div className="strong">Questões por dia</div><div className="muted small">{act ? `Total: ${fmt(total)}` : ''}</div></div>
        {act ? (total === 0 ? <p className="muted small">Você ainda não respondeu questões neste período.</p> : <Chart a={act} />) : <Loading />}
      </section></div>
      <section className="card stat-card" aria-label="Acertos por área">
        <div className="strong">Acertos por área</div><div className="muted small">Considerando todas as suas respostas.</div>
        {!m ? <Loading /> : areas.map((a) => {
          const pct = a.answers > 0 ? Math.round((a.correct / a.answers) * 100) : null;
          return (
            <div key={a.name} className="area"><div className="row" style={{ justifyContent: 'space-between' }}><span>{a.name}</span><span className="strong">{pct === null ? 'sem dados' : `${pct}%`}</span></div>
              <div className="track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0} aria-label={`Acertos em ${a.name}`}><Bar pct={pct ?? 0} color={pct !== null && pct < 50 ? '#FF6B7A' : pct !== null && pct < 70 ? '#FFC24B' : '#3DDC97'} /></div>
              <div className="muted small">{a.answers === 0 ? 'Responda questões para ver o seu desempenho.' : `${a.correct} de ${a.answers} respostas corretas`}</div></div>
          );
        })}
      </section>
      {m ? (
        <section className="card stat-card" aria-label="Domínio dos tópicos">
          <div className="strong">Domínio dos tópicos</div><div className="muted small">Estimativa conservadora, calculada só com o que você respondeu.</div>
          {(Object.keys(STATE_LABEL) as MasteryState[]).map((s) => <div key={s} className="row"><span className="state-dot" style={{ background: STATE_COLOR[s] }} /><span className="grow">{STATE_LABEL[s]}</span><span className="strong">{m.summary[s]}</span></div>)}
        </section>
      ) : null}
    </>
  );
}
