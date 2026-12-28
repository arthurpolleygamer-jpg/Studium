/**
 * Indicadores de produto (13.0). Tudo é CALCULADO sob demanda a partir de `answer_events`
 * (registro único, só de acréscimo e idempotente por UNIQUE(source, source_id)) e `users` — não há
 * tabela de métricas gravada, então não existe segunda fonte de verdade que possa divergir.
 *
 * Definições (fixas, documentadas em docs e na interface):
 *  - estudante = papel `student` (equipe nunca entra nas métricas);
 *  - ATIVO = respondeu ≥ 1 questão (lição ou revisão) no período; abrir o app não conta;
 *  - dia = `local_date` da resposta (já no fuso do aluno);
 *  - retenção Dn = respondeu no dia (primeira resposta + n); só entram alunos cuja janela já fechou;
 *  - ABANDONO = sem nenhuma resposta nos últimos 14 dias (inclui hoje), entre quem já tinha ≥ 14 dias de uso;
 *  - ativação = respondeu em até 7 dias após o cadastro (data do cadastro em UTC: aproximação de ≤ 1 dia).
 *
 * Privacidade: só agregados, nunca linhas por aluno. Taxas com denominador < MIN_COHORT (10)
 * devolvem `no_data` em vez de um número — nem zero, nem uma taxa de 1 ou 2 pessoas.
 */
import type { Db } from '../../db/connection';

export const MIN_COHORT = 10;
export const CHURN_DAYS = 14;

export type Metric<T = number> =
  | { status: 'ok'; value: T }
  | { status: 'no_data'; reason: 'no_students_activity' | 'insufficient_cohort' | 'no_eligible_students' };

export interface Rate { rate: number; /** denominador; só aparece quando ≥ MIN_COHORT */ cohort: number }
export interface Analytics {
  asOf: string;
  definitions: Record<string, string>;
  students: number;
  dau: Metric; wau: Metric; mau: Metric;
  stickiness: Metric<Rate>;
  activation7: Metric<Rate>;
  retention: { d1: Metric<Rate>; d7: Metric<Rate>; d30: Metric<Rate> };
  churn14: Metric<Rate>;
  dailyActive: { day: string; users: number }[] | null;
}

export const DEFINITIONS = {
  active: 'Estudante ativo = respondeu pelo menos uma questão no período (lição ou revisão).',
  retention: 'Retenção Dn = % dos estudantes que voltaram a responder exatamente n dias depois da primeira resposta (só quem já completou a janela).',
  churn14: 'Abandono = % dos estudantes com pelo menos 14 dias de uso que não responderam nenhuma questão nos últimos 14 dias.',
  activation7: 'Ativação = % dos cadastros (com 7+ dias) que responderam uma questão em até 7 dias.',
  minCohort: `Taxas só aparecem com pelo menos ${MIN_COHORT} estudantes na base; abaixo disso mostramos "sem dados".`,
};

export const addDays = (iso: string, n: number): string => {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};

const noData = (reason: 'no_students_activity' | 'insufficient_cohort' | 'no_eligible_students'): Metric<never> => ({ status: 'no_data', reason });
function rate(num: number, den: number): Metric<Rate> {
  if (den === 0) return noData('no_eligible_students'); // ninguém completou a janela ainda
  if (den < MIN_COHORT) return noData('insufficient_cohort');
  return { status: 'ok', value: { rate: Math.round((num / den) * 1000) / 10, cohort: den } };
}

export function getAnalytics(db: Db, now: Date): Analytics {
  const asOf = now.toISOString().slice(0, 10);
  const n = (sql: string, ...a: (string | number)[]) => (db.prepare(sql).get(...a) as { n: number }).n;
  const students = n("SELECT COUNT(*) n FROM users WHERE role = 'student'");
  const base = `FROM answer_events e JOIN users u ON u.id = e.user_id AND u.role = 'student'`;
  const withActivity = n(`SELECT COUNT(DISTINCT e.user_id) n ${base}`);
  const out: Analytics = {
    asOf, definitions: DEFINITIONS, students,
    dau: noData('no_students_activity'), wau: noData('no_students_activity'), mau: noData('no_students_activity'),
    stickiness: noData('no_eligible_students'), activation7: noData('no_eligible_students'),
    retention: { d1: noData('no_eligible_students'), d7: noData('no_eligible_students'), d30: noData('no_eligible_students') },
    churn14: noData('no_eligible_students'), dailyActive: null,
  };
  const activeSince = (from: string) => n(`SELECT COUNT(DISTINCT e.user_id) n ${base} WHERE e.local_date BETWEEN ? AND ?`, from, asOf);

  if (withActivity > 0) {
    const dau = activeSince(asOf); const wau = activeSince(addDays(asOf, -6)); const mau = activeSince(addDays(asOf, -29));
    out.dau = { status: 'ok', value: dau }; out.wau = { status: 'ok', value: wau }; out.mau = { status: 'ok', value: mau };
    out.stickiness = rate(dau, mau);
    const series = db.prepare(`SELECT e.local_date day, COUNT(DISTINCT e.user_id) users ${base} WHERE e.local_date BETWEEN ? AND ? GROUP BY e.local_date`)
      .all(addDays(asOf, -29), asOf) as { day: string; users: number }[];
    const byDay = new Map(series.map((r) => [r.day, r.users]));
    out.dailyActive = Array.from({ length: 30 }, (_, i) => { const day = addDays(asOf, i - 29); return { day, users: byDay.get(day) ?? 0 }; });
  }

  // primeira e última resposta por estudante
  const per = db.prepare(`SELECT e.user_id uid, MIN(e.local_date) first, MAX(e.local_date) last ${base} GROUP BY e.user_id`).all() as { uid: number; first: string; last: string }[];
  const days = db.prepare(`SELECT DISTINCT e.user_id uid, e.local_date d ${base}`).all() as { uid: number; d: string }[];
  const has = new Set(days.map((r) => `${r.uid}|${r.d}`));
  for (const [key, k] of [['d1', 1], ['d7', 7], ['d30', 30]] as const) {
    const mature = per.filter((p) => addDays(p.first, k) <= asOf);
    out.retention[key] = rate(mature.filter((p) => has.has(`${p.uid}|${addDays(p.first, k)}`)).length, mature.length);
  }
  const old = per.filter((p) => addDays(p.first, CHURN_DAYS) <= asOf);
  out.churn14 = rate(old.filter((p) => p.last < addDays(asOf, -(CHURN_DAYS - 1))).length, old.length);

  const signups = db.prepare("SELECT id, substr(created_at, 1, 10) d FROM users WHERE role = 'student'").all() as { id: number; d: string }[];
  const firstBy = new Map(per.map((p) => [p.uid, p.first]));
  const matureSignups = signups.filter((s) => addDays(s.d, 7) <= asOf);
  out.activation7 = rate(matureSignups.filter((s) => { const f = firstBy.get(s.id); return f !== undefined && f <= addDays(s.d, 7); }).length, matureSignups.length);
  return out;
}
