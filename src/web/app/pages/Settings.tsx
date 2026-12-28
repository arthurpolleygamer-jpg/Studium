import { useState } from 'react';
import type { UserGoal } from '../../../shared/api';
import { errorText, get, post, put } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Field, TextInput } from '../../shared/ui';
import { PasswordField } from '../PasswordField';
import { useInstall } from '../pwa';
import { Back } from '../icons';

const MINUTES = [{ v: 5, hint: 'Leve', q: 6 }, { v: 10, hint: 'Recomendado', q: 12 }, { v: 20, hint: 'Intenso', q: 24 }] as const;
function zones(current: string): string[] {
  let all: string[] = [];
  try { all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { /* navegador sem suporte */ }
  return all.includes(current) ? all : [current, ...all];
}

export function Settings({ name, goal, timezone, onChanged, onLogout }: { name: string; goal: UserGoal; timezone: string; onChanged: () => void; onLogout: () => void }) {
  const [nm, setNm] = useState(name); const [nmMsg, setNmMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [minutes, setMinutes] = useState<number>(goal.dailyMinutes); const [exam, setExam] = useState(goal.examDate ?? '');
  const [goalMsg, setGoalMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tz, setTz] = useState(timezone); const [tzMsg, setTzMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cur, setCur] = useState(''); const [nw, setNw] = useState(''); const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>, set: (m: { ok: boolean; text: string }) => void, ok: string, fail: string) {
    setBusy(true);
    try { await fn(); set({ ok: true, text: ok }); } catch (e) { set({ ok: false, text: errorText(e, fail) }); } finally { setBusy(false); }
  }
  const inst = useInstall();
  const [dataMsg, setDataMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function download() {
    const data = await get<{ geradoEm: string }>('/api/me/export');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `studium-meus-dados-${data.geradoEm.slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  const msg = (m: { ok: boolean; text: string } | null) => m ? <Banner kind={m.ok ? 'ok' : 'error'}>{m.text}</Banner> : null;

  return (
    <>
      <div className="row"><Link to="/perfil" className="icon-btn" aria-label="Voltar ao perfil"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Configurações</h1></div>

      <form className="card settings" aria-label="Seu nome" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void run(async () => { await put('/api/me/profile', { name: nm }); onChanged(); }, setNmMsg, 'Nome salvo.', 'Não foi possível salvar o nome.'); }}>
        <Field label="Seu nome"><TextInput name="name" value={nm} onChange={setNm} autoComplete="name" maxLength={80} required /></Field>
        {msg(nmMsg)}<button type="submit" className="btn btn-primary" disabled={busy || nm.trim() === '' || nm.trim() === name}>Salvar nome</button>
      </form>

      <form className="card settings" aria-label="Meta e prova" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void run(async () => { await put('/api/me/goal', { goalSlug: goal.goal.slug, dailyMinutes: minutes, examDate: exam || null }); onChanged(); }, setGoalMsg, 'Meta salva.', 'Não foi possível salvar a meta.'); }}>
        <div className="strong">Meta diária e prova</div>
        <fieldset className="tiles" style={{ margin: 0 }}><legend className="sr-only">Tempo por dia</legend>
          {MINUTES.map((m) => <label key={m.v} className={`tile ${minutes === m.v ? 'on' : ''}`}><input type="radio" name="minutes" value={m.v} checked={minutes === m.v} onChange={() => setMinutes(m.v)} /><span className="tile-main">{m.v} min</span><span className="tile-sub">{m.hint}</span></label>)}
        </fieldset>
        <div className="muted small">Meta: {MINUTES.find((m) => m.v === minutes)?.q ?? goal.dailyQuestionTarget} questões por dia.</div>
        <Field label="Data da prova (opcional)"><input className="input" type="date" name="examDate" value={exam} onChange={(e: { target: { value: string } }) => setExam(e.target.value)} /></Field>
        {msg(goalMsg)}<button type="submit" className="btn btn-primary" disabled={busy}>Salvar meta</button>
      </form>

      <form className="card settings" aria-label="Fuso horário" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void run(async () => { await put('/api/me/timezone', { timezone: tz }); onChanged(); }, setTzMsg, 'Fuso salvo. Sua sequência e sua meta passam a seguir o novo dia.', 'Não foi possível salvar o fuso.'); }}>
        <div className="strong">Fuso horário</div><div className="muted small">Define quando o seu dia começa e termina (sequência, meta e revisões).</div>
        <select className="input" name="timezone" aria-label="Fuso horário" value={tz} onChange={(e: { target: { value: string } }) => setTz(e.target.value)}>{zones(timezone).map((z) => <option key={z} value={z}>{z}</option>)}</select>
        {msg(tzMsg)}<button type="submit" className="btn btn-primary" disabled={busy || tz === timezone}>Salvar fuso</button>
      </form>

      <form className="card settings" aria-label="Senha" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void run(async () => { await post('/api/auth/change-password', { currentPassword: cur, newPassword: nw }); setCur(''); setNw(''); }, setPwMsg, 'Senha alterada.', 'Não foi possível alterar a senha.'); }}>
        <div className="strong">Trocar senha</div>
        <PasswordField label="Senha atual" name="currentPassword" value={cur} onChange={setCur} autoComplete="current-password" />
        <PasswordField label="Nova senha" name="newPassword" value={nw} onChange={setNw} autoComplete="new-password" hint="Ao menos 8 caracteres." />
        {msg(pwMsg)}<button type="submit" className="btn btn-primary" disabled={busy}>Trocar senha</button>
      </form>

      {inst.mode ? (
        <section className="card settings" aria-label="Instalar o app">
          <div className="strong">Instalar o app</div>
          {inst.mode === 'prompt' ? <><div className="muted small">Abra o STUDIUM direto da tela inicial, sem passar pelo navegador.</div><button type="button" className="btn" onClick={() => void inst.install()}>Instalar na tela inicial</button></>
            : <div className="muted small">No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.</div>}
        </section>
      ) : null}

      <section className="card settings" aria-label="Seus dados">
        <div className="strong">Seus dados</div><div className="muted small">Baixe um arquivo com tudo o que guardamos sobre você.</div>
        {msg(dataMsg)}<button type="button" className="btn" disabled={busy} onClick={() => void run(download, setDataMsg, 'Arquivo gerado.', 'Não foi possível gerar o arquivo. Tente de novo.')}>Baixar meus dados</button>
        <Link to="/perfil/excluir-conta" className="btn btn-danger">Excluir conta</Link>
      </section>

      <div className="foot"><button type="button" className="btn" onClick={onLogout}>Sair da conta</button></div>
    </>
  );
}
