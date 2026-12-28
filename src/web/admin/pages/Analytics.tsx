import { useEffect, useState } from 'react';
import { ApiError, get } from '../api';
import { Banner, Loading } from '../ui';

type Metric<T = number> = { status: 'ok'; value: T } | { status: 'no_data'; reason: 'no_students_activity' | 'insufficient_cohort' | 'no_eligible_students' };
interface Rate { rate: number; cohort: number }
interface Data {
  asOf: string; definitions: Record<string, string>; students: number;
  dau: Metric; wau: Metric; mau: Metric; stickiness: Metric<Rate>; activation7: Metric<Rate>;
  retention: { d1: Metric<Rate>; d7: Metric<Rate>; d30: Metric<Rate> }; churn14: Metric<Rate>;
  dailyActive: { day: string; users: number }[] | null;
}

const REASON = { no_students_activity: 'Ainda não há respostas de estudantes.', insufficient_cohort: 'Base pequena demais (mínimo de 10 estudantes) para mostrar uma taxa.', no_eligible_students: 'Ainda não há estudantes com tempo de uso suficiente para esta medida.' } as const;

function Card({ title, m, hint }: { title: string; m: Metric | Metric<Rate>; hint?: string }) {
  if (m.status === 'no_data') return <div className="card" data-testid={`metric-${title}`}><span className="card-title">{title}</span><strong className="card-value muted">Sem dados</strong><span className="muted">{REASON[m.reason]}</span></div>;
  const v = m.value;
  return (
    <div className="card" data-testid={`metric-${title}`}><span className="card-title">{title}</span>
      <strong className="card-value">{typeof v === 'number' ? v : `${v.rate.toLocaleString('pt-BR')}%`}</strong>
      <span className="muted">{typeof v === 'number' ? hint : `base: ${v.cohort} estudantes`}</span></div>
  );
}

export function Analytics() {
  const [d, setD] = useState<Data | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get<Data>('/api/admin/analytics').then(setD, (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.')); }, []);
  if (err) return <Banner kind="error">{err}</Banner>;
  if (!d) return <Loading />;
  const max = Math.max(1, ...(d.dailyActive ?? []).map((x) => x.users));
  return (
    <>
      <h1>Indicadores de uso</h1>
      <p className="muted">Posição em {d.asOf} (UTC) · {d.students} estudante(s) cadastrado(s). Só números agregados; nada por aluno.</p>
      <h2>Estudantes ativos</h2>
      <div className="grid">
        <Card title="Hoje (DAU)" m={d.dau} hint="responderam hoje" /><Card title="7 dias (WAU)" m={d.wau} hint="responderam na semana" />
        <Card title="30 dias (MAU)" m={d.mau} hint="responderam no mês" /><Card title="Hábito (DAU/MAU)" m={d.stickiness} />
      </div>
      {d.dailyActive ? (
        <div className="panel"><h3 className="panel-title">Ativos por dia (30 dias)</h3>
          <svg viewBox="0 0 300 70" width="100%" role="img" aria-label="Estudantes ativos por dia nos últimos 30 dias">
            {d.dailyActive.map((x, i) => <rect key={x.day} x={i * 10 + 1} width={8} y={64 - (x.users / max) * 60} height={Math.max(1, (x.users / max) * 60)} fill="var(--accent)"><title>{x.day}: {x.users}</title></rect>)}
          </svg>
        </div>
      ) : null}
      <h2>Retenção e abandono</h2>
      <div className="grid">
        <Card title="Retenção D1" m={d.retention.d1} /><Card title="Retenção D7" m={d.retention.d7} /><Card title="Retenção D30" m={d.retention.d30} />
        <Card title="Abandono (14 dias)" m={d.churn14} /><Card title="Ativação (7 dias)" m={d.activation7} />
      </div>
      <h2>Como lemos os números</h2>
      <ul>{Object.values(d.definitions).map((t) => <li key={t}>{t}</li>)}</ul>
    </>
  );
}
