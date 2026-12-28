import { useEffect, useState } from 'react';
import type { AuditEntry } from '../../../shared/api';
import { ApiError, get, post } from '../api';
import { ACTION_LABEL, TARGET_LABEL, formatDate } from '../labels';
import { useSession } from '../session';
import { Banner, Button, Loading, Table } from '../ui';

interface Backup { name: string; size: number; createdAt: string; sha256?: string }

export function AuditBackups() {
  const { me } = useSession(); const perm = (p: string) => me.permissions.includes(p);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null); const [backups, setBackups] = useState<Backup[] | null>(null);
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [tick, setTick] = useState(0);
  useEffect(() => {
    if (perm('audit:read')) get<{ entries: AuditEntry[] }>('/api/admin/audit?limit=100').then((r) => setEntries(r.entries), (e) => setErr(e instanceof ApiError ? e.message : 'Erro.'));
    if (perm('backup:create')) get<{ backups: Backup[] }>('/api/admin/backups').then((r) => setBackups(r.backups), (e) => setErr(e instanceof ApiError ? e.message : 'Erro.'));
  }, [tick]);
  async function backup() {
    setBusy(true); setErr(null); setMsg(null);
    try { const r = await post<{ backup: Backup }>('/api/admin/backups'); setMsg(`Backup criado: ${r.backup.name}`); setTick((t) => t + 1); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Falhou.'); } finally { setBusy(false); }
  }
  return (
    <>
      <h1>Auditoria e backups</h1>
      {err ? <Banner kind="error">{err}</Banner> : null}{msg ? <Banner kind="ok">{msg}</Banner> : null}
      {perm('backup:create') ? (
        <div className="panel">
          <div className="row between"><h2 className="panel-title">Backups do banco</h2><Button kind="primary" disabled={busy} onClick={() => void backup()}>Criar backup agora</Button></div>
          <p className="muted">Os arquivos ficam no servidor e não podem ser baixados por aqui. A restauração é feita só por linha de comando, com o servidor parado.</p>
          {backups === null ? <Loading /> : backups.length === 0 ? <p className="muted">Nenhum backup ainda.</p> : (
            <Table label="Backups" head={['Arquivo', 'Criado', 'Tamanho']} rows={backups.map((b) => ({ key: b.name, cells: [<code>{b.name}</code>, formatDate(b.createdAt), `${(b.size / 1024).toFixed(0)} KB`] }))} />
          )}
        </div>
      ) : null}
      {perm('audit:read') ? (
        <>
          <h2>Registro de ações (mais recentes)</h2>
          {entries === null ? <Loading /> : (
            <Table label="Registro de ações" title={2} head={['Quando', 'Quem', 'Ação', 'Alvo']} rows={entries.map((a) => ({ key: a.id, cells: [formatDate(a.at), a.actor, <span title={a.action}>{ACTION_LABEL[a.action] ?? a.action}</span>, a.targetType ? `${TARGET_LABEL[a.targetType] ?? a.targetType}${a.targetId === null ? '' : ` #${a.targetId}`}` : '—'] }))} />
          )}
        </>
      ) : null}
    </>
  );
}
