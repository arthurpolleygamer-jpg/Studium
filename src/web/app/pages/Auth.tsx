import { useState } from 'react';
import type { AuthResponse } from '../../../shared/api';
import { errorText, post } from '../../shared/http';
import { Banner, Button, Field, TextInput } from '../../shared/ui';
import { Back, Logo, Wordmark } from '../icons';
import { PasswordField } from '../PasswordField';
import { Tabs } from '../a11y';
import { browserTimezone } from '../session';

export function Auth({ notice, mode, onMode, onBack, onDone }: { notice: string | null; mode: 'login' | 'register'; onMode: (m: 'login' | 'register') => void; onBack: () => void; onDone: () => void }) {
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const register = mode === 'register';

  async function submit() {
    setBusy(true); setErr(null);
    try {
      if (register) await post<AuthResponse>('/api/auth/register', { name, email, password, timezone: browserTimezone() });
      else await post<AuthResponse>('/api/auth/login', { email, password });
      onDone();
    } catch (e) { setErr(errorText(e, 'Não foi possível continuar. Tente de novo.')); }
    finally { setBusy(false); }
  }
  function switchTo(m: 'login' | 'register') { onMode(m); setErr(null); }

  return (
    <main className="screen">
      <div className="row"><button type="button" className="icon-btn" aria-label="Voltar" onClick={onBack}><Back /></button><Logo size={28} /><Wordmark size={16} /></div>
      <h1 className="title">{register ? 'Crie sua conta' : 'Que bom ver você de novo'}</h1>
      <p className="lead">{register ? 'Leva menos de um minuto. Depois montamos a sua trilha.' : 'Entre para continuar de onde parou.'}</p>
      {notice ? <Banner kind="info">{notice}</Banner> : null}
      <Tabs id="acesso" label="Acesso" listClass="tabs" tabClass="tab" value={mode} onChange={switchTo} items={[{ value: 'login', label: 'Entrar' }, { value: 'register', label: 'Criar conta' }]} />
      <div className="panel-form" role="tabpanel" id="acesso-panel" aria-labelledby={`acesso-tab-${mode}`}><form onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void submit(); }}>
        {register ? <Field label="Nome"><TextInput name="name" value={name} onChange={setName} autoComplete="name" maxLength={80} required /></Field> : null}
        <Field label="E-mail"><TextInput name="email" type="email" value={email} onChange={setEmail} autoComplete="email" required /></Field>
        <PasswordField label="Senha" name="password" value={password} onChange={setPassword} autoComplete={register ? 'new-password' : 'current-password'} hint={register ? 'Pelo menos 8 caracteres.' : ''} />
        {err ? <Banner kind="error">{err}</Banner> : null}
        <Button type="submit" kind="primary" disabled={busy}>{busy ? 'Aguarde…' : register ? 'Criar conta' : 'Entrar'}</Button>
      </form></div>
    </main>
  );
}
