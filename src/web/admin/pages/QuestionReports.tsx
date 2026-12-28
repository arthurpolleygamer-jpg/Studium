import { useEffect, useState } from 'react';
import type { QuestionReportGroup, ReportReason } from '../../../shared/api';
import { errorText, get, post } from '../../shared/http';
import { Banner, Button, Loading } from '../ui';

const REASON: Record<ReportReason, string> = { wrong_answer: 'Resposta errada', unclear: 'Confusa', typo: 'Erro de escrita', other: 'Outro' };

/** Avisos em aberto, das questões mais reportadas para as menos. Quem avisou não aparece (nem chega à tela). */
export function QuestionReports({ canResolve }: { canResolve: boolean }) {
  const [items, setItems] = useState<QuestionReportGroup[] | null>(null); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = () => get<{ items: QuestionReportGroup[] }>('/api/admin/question-reports').then((r) => setItems(r.items));
  useEffect(() => { load().catch((e) => setErr(errorText(e, 'Não foi possível carregar os avisos.'))); }, []);
  async function resolve(g: QuestionReportGroup) {
    setBusy(true); setErr(null); setOk(null);
    try { await post(`/api/admin/question-reports/${g.questionId}/resolve`, { upTo: g.upTo }); await load(); setOk(`Avisos da questão ${g.questionId} encerrados.`); } catch (e) { setErr(errorText(e, 'Não foi possível encerrar.')); } finally { setBusy(false); }
  }
  return (
    <>
      <h1>Avisos dos alunos</h1><p className="muted">Problemas apontados por quem respondeu a questão. Corrija a questão em “Conteúdo publicado” e depois encerre os avisos.</p>
      {err ? <Banner kind="error">{err}</Banner> : null}{ok ? <Banner kind="ok">{ok}</Banner> : null}
      {!items ? (err ? null : <Loading />) : items.length === 0 ? <p className="muted">Nenhum aviso em aberto.</p> : items.map((g) => (
        <section key={g.questionId} className="panel" aria-label={`Questão ${g.questionId}`}>
          <h2 className="panel-title">#{g.questionId} · {g.subjectName} · {g.lessonTitle}</h2><p>{g.prompt}</p>
          <ul>{g.reports.map((r, i) => <li key={i}><strong>{REASON[r.reason]}</strong>{r.note ? `: ${r.note}` : ''} <span className="muted">({r.day.split('-').reverse().join('/')})</span></li>)}</ul>
          {canResolve ? <Button disabled={busy} onClick={() => void resolve(g)}>Encerrar {g.reports.length === 1 ? '1 aviso' : `${g.reports.length} avisos`}</Button> : null}
        </section>
      ))}
    </>
  );
}
