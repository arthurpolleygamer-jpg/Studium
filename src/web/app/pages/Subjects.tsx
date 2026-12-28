import type { TrailResponse } from '../../../shared/api';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { Bar } from '../Bar';
import { useData } from '../data';
import { Back } from '../icons';

/** Mapa de matérias por área. O que ainda não tem lição aparece só como texto: não há o que abrir. */
export function Subjects() {
  const { data: t, failed } = useData<TrailResponse>('/api/trail');
  if (!t) return failed ? <Banner kind="error">Não foi possível carregar as matérias. Tente recarregar a página.</Banner> : <Loading />;
  const loose = t.subjects.filter((s) => !s.area); // criada pela equipe fora do plano
  const groups = [...t.map.map((g) => ({ slug: g.area.slug, name: g.area.name, ready: t.subjects.filter((s) => s.area?.slug === g.area.slug), soon: g.subjects.filter((x) => !x.ready).map((x) => x.name) })), ...(loose.length ? [{ slug: 'outras', name: 'Outras matérias', ready: loose, soon: [] as string[] }] : [])];
  return (
    <>
      <div className="row"><Link to="/trilha" className="icon-btn" aria-label="Voltar à trilha"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Matérias</h1></div>
      {groups.map((g) => (
        <section key={g.slug} className={`area-group area-${g.slug}`} aria-label={g.name}>
          <h2 className="subtitle">{g.name}</h2>
          {g.ready.map((s) => { const n = s.topics.filter((x) => x.status === 'mastered').length; const lessons = s.topics.reduce((a, x) => a + x.totalLessons, 0);
            return <Link key={s.id} to={`/disciplina/${s.slug}`} className="card linkcard subject-card"><span className="grow"><span className="card-title">{s.name}</span><span className="muted small">{n} de {s.topics.length} {s.topics.length === 1 ? 'tópico concluído' : 'tópicos concluídos'} · {lessons} {lessons === 1 ? 'lição' : 'lições'}</span><span className="track amber" aria-hidden="true"><Bar pct={(n / s.topics.length) * 100} /></span></span></Link>; })}
          {g.soon.length ? <p className="muted small soon"><span className="strong">Em preparação:</span> {g.soon.join(', ')}</p> : null}
        </section>
      ))}
    </>
  );
}
