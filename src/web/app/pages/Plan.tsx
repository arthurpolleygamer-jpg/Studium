import { useEffect, useState } from 'react';
import type { BillingInterval, CheckoutResponse, EntitlementsResponse, PlanFeature, PlansResponse } from '../../../shared/api';
import { errorText, get, post } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Loading } from '../../shared/ui';
import { useRefocus } from '../a11y';
import { Back } from '../icons';

const FEATURE: Record<PlanFeature, string> = { exams: 'Simulados', ai_tutor: 'Tutor com IA', advanced_stats: 'Estatísticas avançadas' };
const PER: Record<BillingInterval, string> = { month: 'por mês', year: 'por ano' };
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Texto do estado da assinatura. `day` já vem no fuso do aluno. */
function statusText(e: EntitlementsResponse, day: string | null): string {
  const s = e.subscription;
  if (e.plan === 'free') return s?.status === 'pending' ? 'Há uma assinatura aguardando a confirmação do pagamento.' : 'Trilha, lições, revisão e estatísticas estão incluídas.';
  if (!s || !day || s.status === 'pending' || s.status === 'expired') return 'Seu acesso ao Plus está ativo.';
  if (s.cancelAtPeriodEnd || s.status === 'canceled') return `Assinatura cancelada. Seu acesso vai até ${day}.`;
  if (s.status === 'past_due') return `O último pagamento falhou. Seu acesso continua até ${day}.`;
  return `Renova em ${day}.`;
}

export function Plan({ timezone }: { timezone: string }) {
  const [plans, setPlans] = useState<PlansResponse | null>(null); const [ent, setEnt] = useState<EntitlementsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false); const [asking, setAsking] = useState(false);

  const card = useRefocus<HTMLElement>(asking);
  const load = async () => {
    const [p, e] = await Promise.all([get<PlansResponse>('/api/billing/plans'), get<EntitlementsResponse>('/api/me/entitlements')]);
    setPlans(p); setEnt(e);
  };
  useEffect(() => { load().catch(() => setErr('Não foi possível carregar o seu plano. Tente recarregar a página.')); }, []);

  async function subscribe(interval: BillingInterval) {
    setBusy(true); setMsg(null);
    try {
      const r = await post<CheckoutResponse>('/api/billing/checkout', { planSlug: 'plus', interval });
      if (!r.sandbox && r.checkoutUrl.startsWith('https://')) { window.location.assign(r.checkoutUrl); return; }
      await load(); setMsg({ kind: 'info', text: 'Pedido de teste criado. Nada foi cobrado: o plano só muda quando o provedor de teste confirmar.' });
    } catch (e) { setMsg({ kind: 'error', text: errorText(e, 'Não foi possível iniciar a assinatura. Tente de novo.') }); } finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true); setMsg(null);
    try { await post('/api/billing/cancel'); await load(); setAsking(false); setMsg({ kind: 'ok', text: 'Assinatura cancelada. Não haverá nova cobrança.' }); }
    catch (e) { setMsg({ kind: 'error', text: errorText(e, 'Não foi possível cancelar. Tente de novo.') }); } finally { setBusy(false); }
  }

  const head = <div className="row"><Link to="/perfil" className="icon-btn" aria-label="Voltar ao perfil"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Seu plano</h1></div>;
  if (err) return <>{head}<Banner kind="error">{err}</Banner></>;
  if (!plans || !ent) return <>{head}<Loading /></>;

  const s = ent.subscription; const plus = plans.plans.find((p) => p.slug === 'plus');
  const day = s?.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString('pt-BR', { timeZone: timezone }) : null;
  const canCancel = ent.plan === 'plus' && s !== null && (s.status === 'active' || s.status === 'past_due') && !s.cancelAtPeriodEnd;
  return (
    <>
      {head}
      {plans.sandbox ? <Banner kind="info">Ambiente de teste: nenhuma cobrança é feita.</Banner> : null}
      <section className="card settings" aria-label="Plano atual" ref={card} tabIndex={-1}>
        <div className="eyebrow violet">Plano atual</div><div className="card-title">{ent.planName}</div>
        <div className="muted small">{statusText(ent, day)}</div>
        {canCancel && !asking ? <button type="button" className="btn" onClick={() => { setMsg(null); setAsking(true); }}>Cancelar assinatura</button> : null}
        {canCancel && asking ? (
          <div className="stack" style={{ marginTop: 0 }} role="group" aria-label="Confirmar cancelamento">
            <div className="small">Cancelar mesmo? Você mantém o acesso{day ? ` até ${day}` : ' até o fim do período pago'}.</div>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void cancel()}>Sim, cancelar</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>Manter assinatura</button>
          </div>
        ) : null}
      </section>
      {msg ? <div role="status"><Banner kind={msg.kind}>{msg.text}</Banner></div> : null}
      {ent.plan === 'free' && plus ? (
        <section className="card settings" aria-label={plus.name}>
          <div className="card-title">{plus.name}</div>
          <ul className="feats">{plus.features.map((f) => <li key={f}><span className="grow">{FEATURE[f]}</span>{plans.availableFeatures.includes(f) ? null : <span className="pill">em desenvolvimento</span>}</li>)}</ul>
          {plus.prices.map((p) => (
            <div key={p.interval} className="price"><div><span className="stat-n">{money(p.amountCents)}</span> <span className="muted small">{PER[p.interval]}</span></div>
              {plans.salesOpen ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void subscribe(p.interval)}>{plans.sandbox ? 'Testar' : 'Assinar'} plano {p.interval === 'month' ? 'mensal' : 'anual'}</button> : null}</div>
          ))}
          {plus.prices.length === 0 ? <div className="muted small">Preço ainda não definido.</div> : null}
          {plans.provisional ? <div className="muted small">Benefícios e preços provisórios: podem mudar antes do lançamento.</div> : null}
          {plans.salesOpen ? null : <div className="strong small">As assinaturas ainda não estão abertas.</div>}
        </section>
      ) : null}
    </>
  );
}
