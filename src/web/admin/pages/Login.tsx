import { useState } from 'react';
import type { AuthResponse } from '../../../shared/api';
import { ApiError, post } from '../api';
import { Banner, Button, Field, TextInput } from '../ui';

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr(null);
    try { await post<AuthResponse>('/api/auth/login', { email, password }); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Não foi possível entrar.'); }
    finally { setBusy(false); }
  }
  return (
    <main className="center-card">
      <h1 className="brand">STUDIUM <span>Painel</span></h1>
      <p className="muted">Acesso restrito à equipe editorial.</p>
      <form onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void submit(); }}>
        <Field label="E-mail"><TextInput name="email" type="email" value={email} onChange={setEmail} autoComplete="username" required /></Field>
        <Field label="Senha"><TextInput name="password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required /></Field>
        {err ? <Banner kind="error">{err}</Banner> : null}
        <Button type="submit" kind="primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button>
      </form>
    </main>
  );
}
