import type { MasteryResponse, TrailResponse, TrailTopic } from '../../../shared/api';
import { useData } from '../data';
import { byUnit } from '../units';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { Alert, Back, Check, Lock, ProgressStar } from '../icons';

const LABEL: Record<TrailTopic['status'], string> = { locked: 'Bloqueado', available: 'Disponível', in_progress: 'Em andamento', mastered: 'Concluído' };

/** Resumo de uma disciplina (design "5 Disciplina"). Nível por disciplina não existe no sistema, então não aparece. */
export function Subject({ slug }: { slug: string }) {
  const trail = useData<TrailResponse>('/api/trail'); const mastery = useData<MasteryResponse>('/api/mastery');
  if (!trail.data || !mastery.data) return trail.failed || mastery.failed ? <Banner kind="error">Não foi possível carregar a disciplina. Tente recarregar a página.</Banner> : <Loading />;
  const d = { trail: trail.data, mastery: mastery.data };
  const s = d.trail.subjects.find((x) => x.slug === slug);
  if (!s) return <><h1 className="title">Disciplina não encontrada</h1><p className="lead">Ela não faz parte do seu objetivo.</p><Link to="/trilha" className="btn btn-primary btn-lg">Voltar à trilha</Link></>;

  const mine = d.mastery.topics.filter((t) => t.subjectSlug === slug);
  // `correct` só conta o primeiro contato do dia com cada questão; o total precisa seguir a mesma regra.
  const counted = (t: (typeof mine)[number]) => t.evidence.answers - t.evidence.repeatsIgnored;
  const answers = mine.reduce((n, t) => n + counted(t), 0); const correct = mine.reduce((n, t) => n + t.evidence.correct, 0);
  const done = s.topics.reduce((n, t) => n + t.completedLessons, 0); const total = s.topics.reduce((n, t) => n + t.totalLessons, 0);
  // Ponto de atenção: só quando o motor diz "frágil" (há evidência suficiente); entre vários, o de menor acerto.
  const weak = mine.filter((t) => t.state === 'fragil' && counted(t) > 0).sort((a, b) => a.evidence.correct / counted(a) - b.evidence.correct / counted(b))[0];
  const current = s.topics.find((t) => t.status === 'in_progress') ?? s.topics.find((t) => t.status === 'available');
  const lesson = current?.lessons.find((l) => l.status === 'available');
  return (
    <>
      <div className="row"><Link to={`/trilha?disciplina=${s.slug}`} className="icon-btn" aria-label="Voltar à trilha"><Back /></Link><h1 className="title" style={{ margin: 0 }}>{s.name}</h1></div>
      <div className="tiles three" style={{ margin: 0 }}>
        <div className="stat"><div className="stat-n">{done}/{total}</div><div className="stat-l">Lições</div></div>
        <div className="stat"><div className="stat-n">{answers.toLocaleString('pt-BR')}</div><div className="stat-l">{answers === 1 ? 'Questão' : 'Questões'}</div></div>
        <div className="stat"><div className={answers > 0 && correct / answers >= 0.7 ? 'stat-n mint' : 'stat-n'}>{answers > 0 ? `${Math.round((correct / answers) * 100)}%` : '–'}</div><div className="stat-l">{answers > 0 ? 'Acertos' : 'Sem dados'}</div></div>
      </div>
      {weak ? <section className="card risk" aria-label="Ponto de atenção"><Alert /><div className="grow small"><span className="strong">Ponto de atenção: {weak.name}.</span> {weak.evidence.correct} de {counted(weak)} respostas corretas.</div></section> : null}
      {lesson && current ? <Link to={`/licao/${lesson.id}`} className="btn btn-primary btn-lg">Continuar: {current.name}</Link> : null}
      {byUnit(s.topics).map((g, _, all) => <section key={g.key} aria-label={g.name ?? 'Tópicos'} className="unit-list"><h2 className="subtitle">{g.name ?? (all.length > 1 ? 'Outros tópicos' : 'Tópicos')}</h2>
      <ul className="topics">
        {g.topics.map((t) => (
          <li key={t.id} className={`topic ${t.status}${t.id === current?.id ? ' now' : ''}`}>
            {t.status === 'mastered' ? <span className={`dot done${t.fading ? ' fading' : ''}`}><Check /></span> : t.status === 'locked' ? <span className="dot"><Lock /></span> : <ProgressStar pct={t.totalLessons ? (t.completedLessons / t.totalLessons) * 100 : 0} size={40} />}
            <span className="grow"><span className="strong">{t.name}</span><br /><span className="muted small">{t.completedLessons} de {t.totalLessons} {t.totalLessons === 1 ? 'lição' : 'lições'}</span></span>
            <span className="small strong topic-state">{t.fading ? 'Revisar' : LABEL[t.status]}</span>
          </li>
        ))}
      </ul></section>)}
    </>
  );
}
