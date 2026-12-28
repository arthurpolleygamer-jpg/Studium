import { Bar } from '../Bar';
import type { ActivityResponse, TodayResponse, TrailResponse, UserGoal, XpSummary } from '../../../shared/api';
import { useData } from '../data';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { Flame, RankIcon } from '../icons';

const fmt = (n: number) => n.toLocaleString('pt-BR');
export const initials = (name: string) => { const p = name.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1]![0] ?? '' : '')).toUpperCase() || '?'; };

interface Data { today: TodayResponse; xp: XpSummary; trail: TrailResponse; activity: ActivityResponse }

export function Profile({ name, goal }: { name: string; goal: UserGoal }) {
  const today = useData<TodayResponse>('/api/today'); const xp = useData<{ xp: XpSummary }>('/api/me/xp'); const trail = useData<TrailResponse>('/api/trail'); const activity = useData<ActivityResponse>('/api/me/activity?days=7');
  const d: Data | null = today.data && xp.data && trail.data && activity.data ? { today: today.data, xp: xp.data.xp, trail: trail.data, activity: activity.data } : null;
  const err = !d && [today, xp, trail, activity].some((r) => r.failed) ? 'Não foi possível carregar o seu perfil. Tente recarregar a página.' : null;
  const stars = d ? d.trail.subjects.reduce((n, s) => n + s.topics.filter((t) => t.status === 'mastered').length, 0) : 0;
  const x = d?.xp;
  return (
    <>
      <header className="profile-head">
        <div className="avatar" aria-hidden="true">{initials(name)}</div>
        <div className="grow"><h1 className="title" style={{ margin: 0 }}>{name.split(' ')[0]}</h1>
          <div className="muted small">{goal.goal.name}{goal.daysUntilExam !== null ? ` · ${goal.daysUntilExam === 0 ? 'a prova é hoje' : `prova em ${goal.daysUntilExam} ${goal.daysUntilExam === 1 ? 'dia' : 'dias'}`}` : ''}</div></div>
        <Link to="/perfil/configuracoes" className="icon-btn" aria-label="Configurações">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
        </Link>
      </header>
      {err ? <Banner kind="error">{err}</Banner> : !d || !x ? <Loading /> : (
        <>
          <section className="card level" aria-label="Nível">
            <div className="row" style={{ justifyContent: 'space-between' }}><div className="row"><RankIcon rank={x.rank} /><div className="card-title">Nível {x.level} · {x.rank}</div></div><span className="muted small">{fmt(x.xpIntoLevel)} / {fmt(x.xpForNextLevel)} XP</span></div>
            <div className="track amber" role="progressbar" aria-valuemin={0} aria-valuemax={x.xpForNextLevel} aria-valuenow={x.xpIntoLevel} aria-label="Progresso do nível"><Bar pct={Math.min(100, (x.xpIntoLevel / Math.max(1, x.xpForNextLevel)) * 100)} /></div>
            <div className="muted small">{x.nextRank ? `Faltam ${fmt(x.nextRank.xpNeeded)} XP para ${x.nextRank.name}.` : 'Você alcançou o posto mais alto.'}</div>
          </section>
          <div className="tiles three" style={{ margin: 0 }}>
            <div className="stat"><div className="stat-n"><Flame /> {d.today.streak.current}</div><div className="stat-l">Sequência</div></div>
            <div className="stat"><div className="stat-n amber">{stars}</div><div className="stat-l">{stars === 1 ? 'Estrela' : 'Estrelas'}</div></div>
            <div className="stat"><div className="stat-n">{fmt(d.activity.totals.answers)}</div><div className="stat-l">Questões</div></div>
          </div>
          <Link to="/perfil/estatisticas" className="card linkcard"><span className="grow strong">Estatísticas completas</span><span aria-hidden="true">›</span></Link>
          <Link to="/perfil/plano" className="card linkcard"><span className="grow strong">Seu plano</span><span aria-hidden="true">›</span></Link>
          <Link to="/perfil/sobre-ia" className="card linkcard"><span className="grow strong">Como usamos IA</span><span aria-hidden="true">›</span></Link>
        </>
      )}
    </>
  );
}
