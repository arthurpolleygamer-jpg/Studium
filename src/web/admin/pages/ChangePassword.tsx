import { useState } from 'react';
import { ApiError, post } from '../api';
import { Banner, Button, Field, TextInput } from '../ui';

export function ChangePassword({ onDone, onLogout }: { onDone: () => void; onLogout: () => void }) {
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [again, setAgain] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit() {
    if (next !== again) { setErr('A confirmação não é igual à nova senha.'); return; }
    setBusy(true); setErr(null);
    try { await post('/api/auth/change-password', { currentPassword: cur, newPassword: next }); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? (e.details[0]?.message ?? e.message) : 'Não foi possível trocar a senha.'); }
    finally { setBusy(false); }
  }
  return (
    <main className="center-card">
      <h1 className="brand">Defina sua senha</h1>
      <p className="muted">Sua conta foi criada com uma senha temporária. Escolha uma senha só sua para continuar.</p>
      <form onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void submit(); }}>
        <Field label="Senha temporária"><TextInput name="current" type="password" value={cur} onChange={setCur} autoComplete="current-password" required /></Field>
        <Field label="Nova senha" hint="Mínimo de 8 caracteres."><TextInput name="new" type="password" value={next} onChange={setNext} autoComplete="new-password" required /></Field>
        <Field label="Repita a nova senha"><TextInput name="again" type="password" value={again} onChange={setAgain} autoComplete="new-password" required /></Field>
        {err ? <Banner kind="error">{err}</Banner> : null}
        <div className="row"><Button type="submit" kind="primary" disabled={busy}>Salvar nova senha</Button><Button onClick={onLogout}>Sair</Button></div>
      </form>
    </main>
  );
}
