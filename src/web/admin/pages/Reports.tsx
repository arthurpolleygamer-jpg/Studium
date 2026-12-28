import { useEffect, useState } from 'react';
import { ApiError, get } from '../api';
import { Banner, Loading, Table, plural } from '../ui';

interface Coverage { subjectId: number; name: string; topics: { topicId: number; name: string; publishedLessons: number; publishedQuestions: number; visibleToStudents: boolean; flags: string[]; lessons: { lessonId: number; title: string; status: string; publishedQuestions: number; low: boolean }[] }[] }
interface Usage { minCohort: number; items: { questionId: number; prompt: string; difficulty: string; students: number | null; answers: number | null; accuracyPercent: number | null; flag: 'too_hard' | 'too_easy' | null }[] }
const FLAG: Record<string, string> = { invisible_to_students: 'Invisível para o estudante', low_question_count: 'Poucas questões', too_hard: 'Difícil demais', too_easy: 'Fácil demais' };

const none = <span className="muted">sem dados</span>;

export function Reports() {
  const [cov, setCov] = useState<Coverage[] | null>(null); const [use, setUse] = useState<Usage | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    get<{ subjects: Coverage[] }>('/api/admin/reports/coverage').then((r) => setCov(r.subjects), (e) => setErr(e instanceof ApiError ? e.message : 'Erro.'));
    get<Usage>('/api/admin/reports/question-usage?limit=200').then(setUse, (e) => setErr(e instanceof ApiError ? e.message : 'Erro.'));
  }, []);
  if (err) return <Banner kind="error">{err}</Banner>;
  if (!cov || !use) return <Loading />;
  return (
    <>
      <h1>Relatórios</h1>
      <h2>Cobertura do conteúdo</h2>
      {cov.length === 0 ? <p className="muted">Nenhuma disciplina disponível para você.</p> : cov.map((s) => (
        <div key={s.subjectId} className="panel">
          <h3 className="panel-title">{s.name}</h3>
          <Table label={`Cobertura de ${s.name}`} head={['Tópico', 'Aulas', 'Questões', 'Alertas']} rows={s.topics.map((t) => ({ key: t.topicId, cells: [t.name, t.publishedLessons, t.publishedQuestions,
            <>{t.flags.length ? t.flags.map((f) => <span key={f} className="badge badge-in_review">{FLAG[f] ?? f}</span>) : <span className="muted">Nenhum</span>}
              {t.lessons.filter((l) => l.low).map((l) => <div key={l.lessonId} className="muted">“{l.title}”: {plural(l.publishedQuestions, 'questão', 'questões')}</div>)}</>] }))} />
        </div>
      ))}
      <h2>Uso das questões</h2>
      <Banner kind="info">Para proteger as pessoas, só mostramos números de uma questão quando ao menos {use.minCohort} estudantes distintos a responderam. Antes disso aparece “sem dados”.</Banner>
      <Table label="Uso das questões" title={1} head={['#', 'Questão', 'Estudantes', 'Respostas', 'Acerto', 'Alerta']} rows={use.items.map((q) => ({ key: q.questionId, cells: [q.questionId, q.prompt.length > 80 ? `${q.prompt.slice(0, 79)}…` : q.prompt,
        q.students ?? none, q.answers ?? none, q.accuracyPercent === null ? none : `${q.accuracyPercent}%`, q.flag ? <span className="badge badge-in_review">{FLAG[q.flag]}</span> : <span className="muted">Nenhum</span>] }))} />
    </>
  );
}
