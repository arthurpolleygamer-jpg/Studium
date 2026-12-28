import { useEffect, useState } from 'react';
import { ApiError, errorText, get } from '../api';
import { formatDate } from '../labels';
import { PACKAGE_BADGE, PACKAGE_STATUS, type PackageSummary } from '../packages';
import { Link, navigate } from '../router';
import { useSession } from '../session';
import { Banner, Button, Field, Loading, StatusBadge, Table } from '../ui';

export function Packages() {
  const { me } = useSession(); const run = me.permissions.includes('import:run');
  const [list, setList] = useState<PackageSummary[] | null>(null); const [err, setErr] = useState<string | null>(null); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { void get<{ imports: PackageSummary[] }>('/api/admin/packages').then((r) => setList(r.imports), (e) => setErr(errorText(e, 'Não foi possível carregar os pacotes.'))); }, []);
  async function send() {
    if (!file) return; setBusy(true); setErr(null);
    try { const r = await fetch('/api/admin/packages', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/zip', 'X-Filename': encodeURIComponent(file.name) }, body: file }); const j = await r.json().catch(() => null); if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? 'error', j?.error?.message ?? 'Falha no envio.'); navigate(`/admin/pacotes/${j.package.id}`); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Falha no envio. Verifique a conexão.'); } finally { setBusy(false); }
  }
  return (
    <>
      <h1>Pacotes</h1><p className="muted">Um pacote <strong>.studium</strong> traz aulas e questões prontas, escritas fora do STUDIUM. O sistema confere, mostra a prévia e só cria rascunhos: publicar continua passando pela revisão.</p>
      {err ? <Banner kind="error">{err}</Banner> : null}
      {run ? <><div className="panel"><h2 className="panel-title">Enviar pacote</h2><Field label="Arquivo" hint="Até 30 MB."><input type="file" name="file" accept=".studium,.zip" onChange={(e: { target: { files: FileList | null } }) => setFile(e.target.files?.[0] ?? null)} /></Field><Button kind="primary" disabled={!file || busy} onClick={() => void send()}>{busy ? 'Conferindo…' : 'Enviar e conferir'}</Button></div>
      <div className="panel"><h2 className="panel-title">Produzir com uma IA</h2><p>Baixe o guia e entregue à IA junto com o seu pedido. Ele já leva a lista de assuntos deste STUDIUM.</p><div className="row"><a className="btn btn-ghost" href="/api/admin/packages/guide" download>Baixar guia</a><a className="btn btn-ghost" href="/api/admin/packages/example" download>Baixar pacote de exemplo</a></div></div></> : null}
      {!list ? <Loading /> : list.length === 0 ? <p className="muted">Nenhum pacote enviado ainda.</p> : <Table label="Pacotes enviados" head={['Pacote', 'Versão', 'Estado', 'Enviado']} rows={list.map((p) => ({ key: p.id, cells: [<><Link to={`/admin/pacotes/${p.id}`}>{p.name}</Link><div className="muted small">{p.filename}</div></>, p.version ?? '—', <StatusBadge status={PACKAGE_BADGE[p.status]} label={PACKAGE_STATUS[p.status]} />, <>{formatDate(p.createdAt)}{p.createdBy ? <div className="muted small">{p.createdBy}</div> : null}</>] }))} />}
    </>
  );
}
