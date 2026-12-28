import { Bar } from '../Bar';
import { useEffect, useState } from 'react';
import type { DailyMinutes, GoalSummary } from '../../../shared/api';
import { errorText, get, put } from '../../shared/http';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';
import { Back, GoalIcon, Selected } from '../icons';

const MINUTES: { value: DailyMinutes; hint: string }[] = [{ value: 5, hint: 'Leve' }, { value: 10, hint: 'Recomendado' }, { value: 20, hint: 'Intenso' }];
type Ev = { target: { value: string } };

/** Design "2 Escolha do objetivo" (passo 1: objetivo e tempo) + passo 2 (data da prova, opcional). */
export function Onboarding({ name, onDone }: { name: string; onDone: () => void }) {
  const [goals, setGoals] = useState<GoalSummary[] | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [slug, setSlug] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<DailyMinutes>(10);
  const [examDate, setExamDate] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  const heading = useRefocus<HTMLHeadingElement>(step);
  useEffect(() => { get<{ goals: GoalSummary[] }>('/api/goals').then((r) => setGoals(r.goals)).catch(() => setErr('Não foi possível carregar os objetivos.')); }, []);

  function next() { if (!slug) { setErr('Escolha o seu objetivo.'); return; } setErr(null); setStep(2); }
  async function save(withDate: boolean) {
    if (!slug) return;
    setBusy(true); setErr(null);
    try { await put('/api/me/goal', { goalSlug: slug, dailyMinutes: minutes, examDate: withDate && examDate ? examDate : null }); onDone(); }
    catch (e) { setErr(errorText(e, 'Não foi possível salvar. Tente de novo.')); }
    finally { setBusy(false); }
  }

  if (!goals) return <main className="screen">{err ? <Banner kind="error">{err}</Banner> : <Loading />}</main>;
  return (
    <main className="screen">
      <div className="steps">
        {step === 2 ? <button type="button" className="icon-btn" aria-label="Voltar" onClick={() => { setStep(1); setErr(null); }}><Back /></button> : <span className="icon-spacer" />}
        <div className="track" role="progressbar" aria-valuemin={1} aria-valuemax={2} aria-valuenow={step} aria-label="Etapa da configuração"><Bar pct={step * 50} /></div>
        <span className="muted small strong">{step} de 2</span>
      </div>

      {step === 1 ? (
        <form onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); next(); }}>
          <h1 className="title" ref={heading} tabIndex={-1}>Qual é o seu objetivo?</h1>
          <p className="lead">Olá, {name.split(' ')[0]}! Vamos montar a trilha certa para a sua prova. Você pode mudar depois.</p>
          <fieldset className="stack">
            <legend className="sr-only">Objetivo</legend>
            {goals.map((g) => (
              <label key={g.slug} className={`goal ${slug === g.slug ? 'on' : ''} ${g.available ? '' : 'off'}`}>
                <input type="radio" name="goal" value={g.slug} checked={slug === g.slug} disabled={!g.available} onChange={(e: Ev) => setSlug(e.target.value)} />
                <GoalIcon slug={g.slug} />
                <span className="goal-text"><span className="goal-name">{g.name}</span><span className="goal-desc">{g.description}</span></span>
                {g.available ? (slug === g.slug ? <Selected /> : null) : <span className="pill">Em breve</span>}
              </label>
            ))}
          </fieldset>
          <h2 className="subtitle">Quanto tempo por dia?</h2>
          <fieldset className="tiles">
            <legend className="sr-only">Tempo por dia</legend>
            {MINUTES.map((m) => (
              <label key={m.value} className={`tile ${minutes === m.value ? 'on' : ''}`}>
                <input type="radio" name="minutes" value={String(m.value)} checked={minutes === m.value} onChange={() => setMinutes(m.value)} />
                <span className="tile-main">{m.value} min</span><span className="tile-sub">{m.hint}</span>
              </label>
            ))}
          </fieldset>
          {err ? <Banner kind="error">{err}</Banner> : null}
          <button type="submit" className="btn btn-primary btn-lg">Continuar</button>
        </form>
      ) : (
        <form onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void save(true); }}>
          <h1 className="title" ref={heading} tabIndex={-1}>Quando é a sua prova?</h1>
          <p className="lead">Com a data, mostramos quantos dias faltam. Se ainda não sabe, pode pular.</p>
          <label className="field"><span className="field-label">Data da prova</span>
            <input className="input" type="date" name="examDate" value={examDate} onChange={(e: Ev) => setExamDate(e.target.value)} />
          </label>
          {err ? <Banner kind="error">{err}</Banner> : null}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !examDate}>{busy ? 'Salvando…' : 'Começar a estudar'}</button>
          <button type="button" className="btn btn-link" disabled={busy} onClick={() => void save(false)}>Pular</button>
        </form>
      )}
    </main>
  );
}
