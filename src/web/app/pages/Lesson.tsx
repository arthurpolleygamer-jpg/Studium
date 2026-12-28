import { useEffect, useState } from 'react';
import type { LessonContent, LessonContentBlock, TrailLesson, TrailResponse, TrailSubject, TrailTopic } from '../../../shared/api';
import { get } from '../../shared/http';
import { Link } from '../../shared/router';
import { RichText } from '../RichText';
import { Banner, Loading } from '../../shared/ui';
import { Back, BigStar } from '../icons';

export interface Found { lesson: TrailLesson; topic: TrailTopic; subject: TrailSubject }
export function findLesson(t: TrailResponse, id: number): Found | null {
  for (const subject of t.subjects) for (const topic of subject.topics) for (const lesson of topic.lessons) if (lesson.id === id) return { lesson, topic, subject };
  return null;
}
const STATUS = { locked: 'Bloqueada', available: 'Disponível', completed: 'Concluída' } as const;

export function LessonIntro({ lessonId }: { lessonId: number }) {
  const [t, setT] = useState<TrailResponse | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get<TrailResponse>('/api/trail').then(setT).catch(() => setErr('Não foi possível carregar a lição. Tente recarregar a página.')); }, []);
  if (err) return <main className="screen"><Banner kind="error">{err}</Banner></main>;
  if (!t) return <main className="screen"><Loading /></main>;
  const f = findLesson(t, lessonId);
  if (!f) return <main className="screen"><h1 className="title">Lição não encontrada</h1><p className="lead">Essa lição não existe no seu objetivo.</p><Link to="/trilha" className="btn btn-primary btn-lg">Voltar à trilha</Link></main>;
  const { lesson, topic, subject } = f; const n = topic.lessons.findIndex((l) => l.id === lesson.id) + 1; const locked = lesson.status === 'locked';
  return (
    <main className="screen lesson-intro">
      <div className="row"><Link to="/trilha" className="icon-btn" aria-label="Fechar"><Back /></Link><span className="eyebrow muted grow" style={{ textAlign: 'center' }}>{subject.name} · {topic.name}</span><span className="icon-spacer" /></div>
      <div className="center">
        <BigStar />
        <div><div className="eyebrow violet">{lesson.activity ? 'Atividade' : 'Lição'} {n} de {topic.lessons.length}</div><h1 className="display" style={{ marginTop: 6 }}>{lesson.title}</h1></div>
        {lesson.summary ? <p className="lead" style={{ maxWidth: 320 }}>{lesson.summary}</p> : null}
      </div>
      <div className="tiles two">
        <div className="stat"><div className="stat-n">{lesson.questionCount}</div><div className="stat-l">questões</div></div>
        <div className="stat"><div className="stat-n amber">+{lesson.xpReward}</div><div className="stat-l">XP na conclusão</div></div>
      </div>
      <p className="muted small center-text">
        {STATUS[lesson.status]}{lesson.bestPercent !== null ? ` · melhor resultado ${lesson.bestPercent}%` : ''}
      </p>
      {locked ? <Banner kind="info">Conclua as lições anteriores para liberar esta.</Banner> : null}
      <div className="grow" />
      {locked ? null : lesson.media ? <><Link to={`/licao/${lesson.id}/resumo`} className="btn btn-primary btn-lg">{lesson.activity ? 'Ver a atividade' : 'Abrir a aula'}</Link><Link to={`/licao/${lesson.id}/questoes`} className="btn-link btn">Ir direto às questões</Link></> : <><Link to={`/licao/${lesson.id}/questoes`} className="btn btn-primary btn-lg">{lesson.status === 'completed' ? 'Praticar de novo' : lesson.activity ? 'Iniciar atividade' : 'Iniciar lição'}</Link>
        <Link to={`/licao/${lesson.id}/resumo`} className="btn-link btn">{lesson.activity ? 'Ver instruções' : 'Ler resumo antes'}</Link></>}
    </main>
  );
}

/** Animação e áudio vêm num arquivo à parte, baixado só pela aula que os usa. Se não vier, o texto do bloco continua legível. */
function Rich({ block }: { block: LessonContentBlock }) {
  const [M, setM] = useState<typeof import('../../shared/ScenePlayer') | null>(null); const [failed, setFailed] = useState(false); useEffect(() => { let live = true; import('../../shared/ScenePlayer').then((m) => { if (live) setM(m); }, () => { if (live) setFailed(true); }); return () => { live = false; }; }, []);
  if (failed) return <div className="block callout"><RichText source={block.body} /></div>; if (!M) return <Loading />;
  return block.scene ? <M.ScenePlayer scene={block.scene} description={block.body} /> : block.audio ? <M.AudioBlock title={block.audio.title} url={block.audio.url} body={block.body} /> : null;
}

export function LessonSummary({ lessonId }: { lessonId: number }) {
  const [c, setC] = useState<LessonContent | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get<LessonContent>(`/api/lessons/${lessonId}/content`).then(setC).catch(() => setErr('Não foi possível carregar o resumo.')); }, [lessonId]);
  return (
    <main className="screen">
      <div className="row"><Link to={`/licao/${lessonId}`} className="icon-btn" aria-label="Voltar"><Back /></Link><span className="eyebrow muted">Resumo</span></div>
      {err ? <Banner kind="error">{err}</Banner> : !c ? <Loading /> : (
        <>
          <h1 className="title">{c.title}</h1>
          {c.summary ? <p className="lead">{c.summary}</p> : null}
          {c.blocks.length === 0 ? <Banner kind="info">Esta lição ainda não tem texto de apoio. Você pode ir direto às questões.</Banner> : null}
          {c.blocks.map((b, i) => b.kind === 'image' && b.image
            ? <figure key={i} className="fig"><img src={b.image.url} alt={b.image.alt} /><figcaption className="muted small">{b.body}</figcaption></figure>
            : b.kind === 'animation' || b.kind === 'audio' ? <Rich key={i} block={b} />
            : <div key={i} className={`block ${b.kind}`}><RichText source={b.body} /></div>)}
          <div className="grow" />
          <Link to={`/licao/${lessonId}/questoes`} className="btn btn-primary btn-lg">Iniciar lição</Link>
        </>
      )}
    </main>
  );
}
