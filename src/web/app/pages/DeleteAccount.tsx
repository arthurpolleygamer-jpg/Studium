import { useState } from 'react';
import { errorText, post } from '../../shared/http';
import { Link } from '../../shared/router';
import { Banner, Field, TextInput } from '../../shared/ui';
import { Back } from '../icons';

export function DeleteAccount({ staff, onDeleted }: { staff: boolean; onDeleted: () => void }) {
  const [password, setPassword] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr(null);
    try { await post('/api/me/delete-account', { password }); onDeleted(); }
    catch (e) { setErr(errorText(e, 'Não foi possível excluir a conta. Tente de novo.')); setBusy(false); }
  }
  return (
    <>
      <div className="row"><Link to="/perfil/configuracoes" className="icon-btn" aria-label="Voltar às configurações"><Back /></Link><h1 className="title" style={{ margin: 0 }}>Excluir conta</h1></div>
      {staff ? <Banner kind="info">Contas da equipe só podem ser encerradas por um administrador.</Banner> : (
        <>
          <section className="card settings" aria-label="O que acontece">
            <div className="strong">Não dá para desfazer</div>
            <ul className="plain">
              <li>Seu nome, e-mail, progresso, XP e respostas são apagados na hora.</li>
              <li>Se você tiver assinatura, ela é cancelada e o tempo restante se perde.</li>
              <li>Registros de pagamento são mantidos, sem seu nome ou e-mail.</li>
              <li>Cópias de segurança antigas ainda podem conter seus dados até serem substituídas.</li>
            </ul>
            <p className="muted small para">Quer guardar seu histórico? Baixe seus dados nas <Link to="/perfil/configuracoes">Configurações</Link> antes.</p>
          </section>
          <form className="card settings" aria-label="Confirmar exclusão" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void submit(); }}>
            <Field label="Digite sua senha para confirmar"><TextInput name="password" type="password" autoComplete="current-password" value={password} onChange={setPassword} required /></Field>
            {err ? <Banner kind="error">{err}</Banner> : null}
            <button type="submit" className="btn btn-danger" disabled={busy || password === ''}>{busy ? 'Excluindo…' : 'Excluir minha conta'}</button>
          </form>
        </>
      )}
    </>
  );
}
