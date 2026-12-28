import { useEffect, useState } from 'react';
import { ApiError, get } from '../api';
import { Link } from '../router';
import { Banner, Loading, plural } from '../ui';

interface Dash {
  scope: 'all' | 'assigned_subjects';
  open: { draft: number; in_review: number; approved: number };
  reviewQueue: { waiting: number; oldestWaitingDays: number | null };
  mine: { drafts: number; returned: number };
  reportedQuestions: number;
  live: { lessons: number; questions: number; exams: number; archivedLessons: number; archivedQuestions: number; questionsByDifficulty: { facil: number; medio: number; dificil: number } };
  publishedLast7Days: number;
}

function Task({ n, title, note, to }: { n: number; title: string; note: string; to: string }) {
  return <li><Link to={to} className="task"><strong className="task-n">{n.toLocaleString('pt-BR')}</strong><span className="grow"><span className="task-title">{title}</span><span className="muted">{note}</span></span><span className="task-go" aria-hidden="true">›</span></Link></li>;
}
const LEVELS = [['facil', 'Fáceis'], ['medio', 'Médias'], ['dificil', 'Difíceis']] as const;

export function Dashboard() {
  const [d, setD] = useState<Dash | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { get<Dash>('/api/admin/dashboard').then(setD, (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.')); }, []);
  if (err) return <Banner kind="error">{err}</Banner>;
  if (!d) return <Loading />;
  const w = d.reviewQueue.oldestWaitingDays; const L = d.live; const by = L.questionsByDifficulty;
  // Ordem = o que trava outra pessoa primeiro. Só entra o que tem algo a fazer.
  const tasks = ([
    [d.reportedQuestions, d.reportedQuestions === 1 ? 'questão com aviso de aluno' : 'questões com avisos de alunos', 'Pode haver erro em conteúdo que está no ar', '/admin/avisos'],
    [d.reviewQueue.waiting, 'aguardando revisão', w === null || w === 0 ? 'Na fila desde hoje' : `A mais antiga espera há ${plural(w, 'dia', 'dias')}`, '/admin/revisoes?status=in_review'],
    [d.open.approved, d.open.approved === 1 ? 'aprovado, falta publicar' : 'aprovados, falta publicar', 'Já revisado; os alunos ainda não veem', '/admin/revisoes?status=approved'],
    [d.mine.returned, d.mine.returned === 1 ? 'rascunho seu devolvido' : 'rascunhos seus devolvidos', 'O motivo está dentro do rascunho', '/admin/revisoes?status=draft'],
  ] as [number, string, string, string][]).filter((t) => t[0] > 0);
  return (
    <>
      <h1>Painel</h1>
      {d.scope === 'assigned_subjects' ? <Banner kind="info">Você vê apenas as disciplinas atribuídas a você.</Banner> : null}
      <h2>Precisa de atenção</h2>
      {tasks.length ? <ul className="tasks">{tasks.map(([n, title, note, to]) => <Task key={title} n={n} title={title} note={note} to={to} />)}</ul> : <p className="panel all-clear">Tudo em dia: nada para revisar, publicar ou corrigir.</p>}
      <h2>Andamento</h2>
      <dl className="stats">
        <div><dt>Rascunhos da equipe</dt><dd>{d.open.draft}</dd></div><div><dt>Meus rascunhos</dt><dd>{d.mine.drafts}</dd></div><div><dt>Publicados em 7 dias</dt><dd>{d.publishedLast7Days}</dd></div>
      </dl>
      <h2>No ar para os alunos</h2>
      <dl className="stats">
        <div><dt>Aulas</dt><dd>{L.lessons}</dd></div><div><dt>Questões</dt><dd>{L.questions}</dd></div>{d.scope === 'all' ? <div><dt>Simulados</dt><dd>{L.exams}</dd></div> : null}
      </dl>
      {L.archivedLessons + L.archivedQuestions > 0 ? <p className="muted">Arquivado: {plural(L.archivedLessons, 'aula', 'aulas')} e {plural(L.archivedQuestions, 'questão', 'questões')}.</p> : null}
      {L.questions > 0 ? (
        <div className="panel levels"><h3 className="panel-title">Questões por dificuldade</h3>
          <div className="levels-bar" aria-hidden="true">{LEVELS.map(([k]) => (by[k] > 0 ? <span key={k} className={`lv-${k}`} style={{ flexGrow: by[k] }} /> : null))}</div>
          <ul>{LEVELS.map(([k, l]) => <li key={k}><i className={`lv-${k}`} aria-hidden="true" />{l} <strong>{by[k]}</strong> <span className="muted">({Math.round((by[k] / L.questions) * 100)}%)</span></li>)}</ul></div>
      ) : null}
    </>
  );
}
