import { Bar } from '../Bar';
import { useState } from 'react';
import type { TodayResponse, TrailResponse } from '../../../shared/api';
import { useData } from '../data';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { Bolt, Check, Flame, ProgressStar, Review, Ring, Shield } from '../icons';

const LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']; // segunda a domingo
const WEEKDAY = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const greeting = (h: number) => (h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite');
const fmt = (n: number) => n.toLocaleString('pt-BR');

const dayBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const hourIn = (tz: string) => { try { return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date())); } catch { return new Date().getHours(); } };

/** Só no desktop (há espaço): parte dos tópicos já concluída em cada disciplina. */
function AreaMap({ goalName }: { goalName: string }) {
  const [wide] = useState(() => window.matchMedia('(min-width:900px)').matches); const { data: t } = useData<TrailResponse>(wide ? '/api/trail' : null); // complementar: se falhar, a tela segue útil sem ele
  if (!t || t.subjects.length === 0) return null;
  return (
    <section className="card areas" aria-label="Tópicos concluídos por área"><h2 className="card-title">Mapa do {goalName} por área</h2>
      <div className="areas-grid">{t.subjects.map((s) => { const n = s.topics.filter((x) => x.status === 'mastered').length; const pct = s.topics.length ? Math.round((n / s.topics.length) * 100) : 0;
        return <div key={s.id} className="area"><div className="row small" style={{ justifyContent: 'space-between' }}><span>{s.name}</span><span className="muted">{n} de {s.topics.length} {s.topics.length === 1 ? 'tópico' : 'tópicos'}</span></div><div className="track amber" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Domínio em ${s.name}`}><Bar pct={pct} /></div></div>; })}</div>
    </section>
  );
}

export function Today({ name, goalName, timezone }: { name: string; goalName: string; timezone: string }) {
  const { data: t, failed } = useData<TodayResponse>('/api/today');
  if (!t) return failed ? <Banner kind="error">Não foi possível carregar o seu dia. Tente recarregar a página.</Banner> : <Loading />;
  const pct = t.daily.target > 0 ? Math.min(100, Math.round((t.daily.done / t.daily.target) * 100)) : 0;
  // A sequência se mantém com 1 questão respondida no dia (não com a meta); depois das 20h, avisa quem ainda pode perdê-la.
  const hour = hourIn(timezone); const atRisk = t.streak.current > 0 && !t.streak.activeToday && hour >= 20; const safe = atRisk && t.streak.freezes > 0;
  // Folga usada desde o último estudo: a pessoa voltou e precisa saber por que a sequência não caiu.
  let justSaved = 0; if (!t.streak.activeToday) while (t.streak.frozen.includes(dayBefore(t.date, justSaved + 1))) justSaved++; // só os dias colados em hoje
  const studiedDays = t.week.filter((d) => d.studied).length;
  return (
    <>
      <header className="head">
        <div><div className="muted small">{greeting(hour)}, {name.split(' ')[0]}</div><h1 className="title">Hoje</h1></div>
        <div className="chips">
          <span className="chip" role="img" aria-label={`Sequência: ${plural(t.streak.current, 'dia', 'dias')}`}><span className={t.daily.reached ? 'flame lit' : 'flame'}><Flame /></span>{t.streak.current}</span>
          <span className="chip chip-xp" role="img" aria-label={`${t.xp.totalXp} pontos de experiência`}><Bolt />{fmt(t.xp.totalXp)}</span>
        </div>
      </header>

      {justSaved > 0 ? <section className="card review" aria-label="Folga usada"><Shield size={24} /><div className="grow small"><span className="strong">{justSaved === 1 ? 'Uma folga protegeu' : `${justSaved} folgas protegeram`} sua sequência de {plural(t.streak.current, 'dia', 'dias')}.</span> Estude hoje para continuar.</div></section> : null}
      {atRisk && !safe ? <section className="card risk" aria-label="Sequência em risco"><Flame size={28} /><div className="grow small"><span className="strong">Sua sequência de {plural(t.streak.current, 'dia', 'dias')} termina hoje.</span> Responda 1 questão para mantê-la.</div></section> : null}

      {t.openExam ? <section className="card risk" aria-label="Simulado em andamento"><div className="grow small"><span className="strong">Simulado em andamento: {t.openExam.title}.</span> O tempo está correndo.</div><Link to={`/simulados/${t.openExam.attemptId}`} className="btn">Continuar</Link></section> : null}

      <div className="today-grid">
      <section className="hero" aria-label="Meta do dia">
        <Ring pct={pct} label={`Meta diária: ${t.daily.done} de ${t.daily.target} questões`} onDark />
        <div>
          <div className="eyebrow">Meta do dia · {goalName}</div>
          <div className="hero-title">{t.daily.done} de {t.daily.target} questões</div>
          <div className="hero-sub">
            {t.daily.reached ? 'Meta cumprida! Cada questão a mais é bônus.' : `Faltam ${t.daily.target - t.daily.done} para cumprir a meta.`}
            {t.goal.daysUntilExam !== null ? <div>{t.goal.daysUntilExam === 0 ? 'A prova é hoje.' : `Prova em ${plural(t.goal.daysUntilExam, 'dia', 'dias')}.`}</div> : null}
          </div>
        </div>
      </section>

      <section className="card week" aria-label={`Semana: ${studiedDays} de 7 dias estudados`}>
        {t.week.map((d, i) => (
          <div key={d.date} role="img" className={`day ${d.isToday ? 'today' : ''}`} aria-label={`${WEEKDAY[i]}${d.isToday ? ', hoje' : ''}: ${d.studied ? 'estudou' : d.frozen ? 'protegido por folga' : d.future ? 'ainda não chegou' : 'sem estudo'}`}>
            <span className={`dot ${d.studied ? 'done' : d.frozen ? 'ice' : ''} ${d.isToday && !d.studied ? 'now' : ''}`}>{d.studied ? <Check /> : d.frozen ? <Shield /> : null}</span>{LETTERS[i]}
          </div>
        ))}
        <div className="freeze small muted"><Shield />{t.streak.freezes > 0 ? `${plural(t.streak.freezes, 'folga guardada', 'folgas guardadas')}${safe ? ': se não estudar hoje, uma protege sua sequência.' : t.streak.daysToNextFreeze === null ? ' (máximo).' : `. Próxima em ${plural(t.streak.daysToNextFreeze, 'dia', 'dias')} de estudo.`}` : `Estude mais ${plural(t.streak.daysToNextFreeze ?? 7, 'dia seguido', 'dias seguidos')} para ganhar uma folga.`}</div>
      </section>

      {t.next ? (
        <section className="card next" aria-label="Próxima lição">
          <ProgressStar pct={t.next.topicTotal ? (t.next.topicCompleted / t.next.topicTotal) * 100 : 0} />
          <div className="grow">
            <div className="eyebrow violet">{t.next.resuming ? 'Retomar lição' : 'Continuar trilha'}</div>
            <div className="card-title">{t.next.lessonTitle}</div>
            <div className="muted small">{t.next.subjectName} · {t.next.topicName}</div>
          </div>
          <Link to={`/licao/${t.next.lessonId}`} className="btn btn-primary">{t.next.resuming ? 'Retomar' : 'Começar'}</Link>
        </section>
      ) : <Banner kind="info">Você concluiu todas as lições disponíveis. Novos conteúdos chegam em breve.</Banner>}

      {t.reviewsDue > 0 ? (
        <section className="card review" aria-label="Revisões">
          <Review /><div className="grow strong">{t.reviewsDue === 1 ? '1 questão pronta para revisar' : `${t.reviewsDue} questões prontas para revisar`}</div>
          <Link to="/revisar" className="btn">Revisar</Link>
        </section>
      ) : null}
      <AreaMap goalName={goalName} />
      </div>
    </>
  );
}
