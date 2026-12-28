import { useState } from 'react';
import { REPORT_REASONS, type ReportReason } from '../../shared/api';
import { errorText, post } from '../shared/http';

const LABEL: Record<ReportReason, string> = { wrong_answer: 'A resposta certa está errada', unclear: 'A questão está confusa', typo: 'Tem erro de escrita', other: 'Outro problema' };

/** "Reportar problema": discreto, aparece só depois de responder. */
export function ReportProblem({ questionId }: { questionId: number }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState<ReportReason | null>(null); const [note, setNote] = useState('');
  const [st, setSt] = useState<'idle' | 'busy' | 'sent'>('idle'); const [err, setErr] = useState<string | null>(null);
  async function send() {
    if (!reason) { setErr('Escolha o que está errado.'); return; }
    setSt('busy'); setErr(null);
    try { await post(`/api/questions/${questionId}/reports`, note.trim() ? { reason, note } : { reason }); setSt('sent'); } catch (e) { setErr(errorText(e, 'Não foi possível enviar. Tente de novo.')); setSt('idle'); }
  }
  if (st === 'sent') return <p className="small report-sent" role="status">Obrigado! A equipe vai verificar esta questão.</p>;
  if (!open) return <button type="button" className="report-open small" onClick={() => setOpen(true)}>Reportar problema</button>;
  return (
    <form className="report" aria-label="Reportar problema" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void send(); }}>
      <fieldset><legend className="strong small">O que está errado?</legend>
        {REPORT_REASONS.map((r) => <label key={r} className="report-opt small"><input type="radio" name={`motivo-${questionId}`} value={r} checked={reason === r} onChange={() => { setReason(r); setErr(null); }} />{LABEL[r]}</label>)}</fieldset>
      <label className="small">Detalhes {reason === 'other' ? '' : '(opcional)'}<textarea className="input" name="detalhes" rows={2} maxLength={500} value={note} onChange={(e: { target: { value: string } }) => { setNote(e.target.value); setErr(null); }} /></label>
      <span className="small">Não escreva dados pessoais.</span>
      {err ? <div className="banner banner-error" role="alert">{err}</div> : null}
      <div className="row"><button type="submit" className="btn" disabled={st === 'busy'}>Enviar</button><button type="button" className="btn" disabled={st === 'busy'} onClick={() => { setOpen(false); setErr(null); }}>Cancelar</button></div>
    </form>
  );
}
