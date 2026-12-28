import { useEffect, useState } from 'react';
import type { AdminUserList, AdminUserSummary, Role, StaffCredentials } from '../../../shared/api';
import { assignableRoles, canChangeRole, canManageUser, STAFF_ROLES } from '../../../shared/permissions';
import { ApiError, get, post, put } from '../api';
import { ROLE_LABEL, formatDate } from '../labels';
import { useSession } from '../session';
import { Banner, Button, Field, Loading, Select, Table, TextInput } from '../ui';

interface Subject { id: number; name: string }

export function Users() {
  const { me } = useSession(); const actor = me.user.role; const perm = (p: string) => me.permissions.includes(p);
  const [list, setList] = useState<AdminUserList | null>(null); const [err, setErr] = useState<string | null>(null); const [tick, setTick] = useState(0);
  const [creds, setCreds] = useState<{ name: string; password: string } | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'editor' as Role }); const [busy, setBusy] = useState(false);
  const [subjects, setSubjects] = useState<Subject[]>([]); const [editing, setEditing] = useState<AdminUserSummary | null>(null); const [mine, setMine] = useState<number[]>([]);
  useEffect(() => { get<AdminUserList>('/api/admin/users?limit=200').then(setList, (e) => setErr(e instanceof ApiError ? e.message : 'Erro ao carregar.')); }, [tick]);
  useEffect(() => {
    get<{ subjects: Subject[] }>('/api/admin/structure').then((s) => setSubjects(s.subjects), () => undefined);
  }, []);
  const roles = assignableRoles(actor);
  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true); setErr(null);
    try { return await fn(); } catch (e) { setErr(e instanceof ApiError ? (e.details[0]?.message ?? e.message) : 'Falhou.'); return null; } finally { setBusy(false); }
  }
  async function create() {
    const r = await run(() => post<StaffCredentials>('/api/admin/users', form));
    if (r) { setCreds({ name: r.user.name, password: r.temporaryPassword }); setForm({ name: '', email: '', role: form.role }); setTick((t) => t + 1); }
  }
  async function reset(u: AdminUserSummary) {
    if (!confirm(`Gerar nova senha temporária para ${u.name}? A senha atual deixa de funcionar.`)) return;
    const r = await run(() => post<StaffCredentials>(`/api/admin/users/${u.id}/reset-password`));
    if (r) { setCreds({ name: u.name, password: r.temporaryPassword }); setTick((t) => t + 1); }
  }
  async function toggle(u: AdminUserSummary) {
    if (u.active && !confirm(`Desativar ${u.name}? A pessoa perde o acesso imediatamente.`)) return;
    if (await run(() => post(`/api/admin/users/${u.id}/${u.active ? 'disable' : 'enable'}`))) setTick((t) => t + 1);
  }
  async function changeRole(u: AdminUserSummary, role: Role) {
    if (role === u.role) return;
    if (!confirm(`Mudar ${u.name} para ${ROLE_LABEL[role]}?`)) return;
    if (await run(() => put(`/api/admin/users/${u.id}/role`, { role }))) setTick((t) => t + 1);
  }
  async function openSubjects(u: AdminUserSummary) { setEditing(u); setMine((await run(() => get<{ subjectIds: number[] }>(`/api/admin/users/${u.id}/subjects`)))?.subjectIds ?? []); }
  async function saveSubjects() {
    if (editing && await run(() => put(`/api/admin/users/${editing.id}/subjects`, { subjectIds: mine }))) setEditing(null);
  }
  return (
    <>
      <h1>Equipe</h1>
      {err ? <Banner kind="error">{err}</Banner> : null}
      {creds ? (
        <Banner kind="ok">
          <p><strong>Senha temporária de {creds.name}:</strong> <code className="secret" data-testid="temp-password">{creds.password}</code></p>
          <p className="muted">Anote agora: ela não será mostrada de novo. A pessoa será obrigada a trocá-la no primeiro acesso.</p>
          <Button onClick={() => setCreds(null)}>Já anotei</Button>
        </Banner>
      ) : null}
      {perm('users:create') ? (
        <form className="panel" onSubmit={(e: { preventDefault(): void }) => { e.preventDefault(); void create(); }}>
          <h2 className="panel-title">Nova pessoa na equipe</h2>
          <div className="grid2">
            <Field label="Nome"><TextInput name="name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} maxLength={80} required /></Field>
            <Field label="E-mail"><TextInput name="email" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required /></Field>
          </div>
          <Field label="Papel"><Select name="role" value={form.role} onChange={(v) => setForm({ ...form, role: v as Role })}>{roles.filter((r) => STAFF_ROLES.includes(r)).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          <Button type="submit" kind="primary" disabled={busy}>Criar e gerar senha temporária</Button>
        </form>
      ) : null}
      {!list ? <Loading /> : (
        <Table label="Pessoas da equipe" head={['Nome', 'Papel', 'Situação', 'Criado', 'Ações']} rows={list.users.map((u) => {
          const self = u.id === me.user.id; const manage = !self && canManageUser(actor, u.role);
          return { key: u.id, cells: [
            <><strong>{u.name}</strong>{self ? <span className="muted"> (você)</span> : null}<br /><span className="muted">{u.email}</span></>,
            manage && perm('users:update_role') ? (
              <select className="input" aria-label={`Papel de ${u.name}`} value={u.role} onChange={(e: { target: { value: string } }) => void changeRole(u, e.target.value as Role)}>
                {STAFF_ROLES.filter((r) => r === u.role || canChangeRole(actor, u.role, r)).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>) : ROLE_LABEL[u.role],
            u.active ? (u.mustChangePassword ? 'Aguardando 1º acesso' : 'Ativo') : 'Desativado', formatDate(u.createdAt),
            <div className="row">
              {manage && perm('users:reset_password') ? <Button aria-label={`Nova senha para ${u.name}`} onClick={() => void reset(u)} disabled={busy}>Nova senha</Button> : null}
              {manage && perm('users:disable') ? <Button aria-label={`${u.active ? 'Desativar' : 'Reativar'} ${u.name}`} kind={u.active ? 'danger' : 'ghost'} onClick={() => void toggle(u)} disabled={busy}>{u.active ? 'Desativar' : 'Reativar'}</Button> : null}
              {manage && u.role === 'teacher' && perm('users:update_role') ? <Button aria-label={`Disciplinas de ${u.name}`} onClick={() => void openSubjects(u)}>Disciplinas</Button> : null}
              {manage ? null : <span className="muted">—</span>}
            </div>] };
        })} />
      )}
      {editing ? (
        <div className="panel">
          <h2 className="panel-title">Disciplinas de {editing.name}</h2>
          <p className="muted">O professor só enxerga e edita conteúdo destas disciplinas.</p>
          {subjects.map((s) => <label key={s.id} className="check"><input type="checkbox" checked={mine.includes(s.id)} onChange={(e: { target: { checked: boolean } }) => setMine(e.target.checked ? [...mine, s.id] : mine.filter((x) => x !== s.id))} />{s.name}</label>)}
          <div className="row"><Button kind="primary" onClick={() => void saveSubjects()} disabled={busy}>Salvar</Button><Button onClick={() => setEditing(null)}>Cancelar</Button></div>
        </div>
      ) : null}
    </>
  );
}
