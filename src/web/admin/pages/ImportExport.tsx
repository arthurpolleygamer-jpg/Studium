import { useState } from 'react';
import { ApiError } from '../api';
import { Banner, Button, Field, Table } from '../ui';
import { useSession } from '../session';
import { Link } from '../router';

interface Report { format: 'csv' | 'xlsx'; totalRows: number; validRows: number; issues: { row: number; field: string; message: string }[]; batchId: number | null; revisionIds: number[] }
interface Result { committed: boolean; report: Report }

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TEMPLATE = 'lesson_id;prompt;option_a;option_b;option_c;option_d;option_e;correct;explanation;difficulty;source;origin;bank;year;references\r\n1;Quanto é 2 + 2?;3;4;5;6;;B;Somando 2 e 2 obtemos 4.;facil;autoral;;;;\r\n';

export function ImportExport() {
  const { me } = useSession(); const perm = (p: string) => me.permissions.includes(p);
  const [file, setFile] = useState<File | null>(null); const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function send(commit: boolean) {
    if (!file) return; setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/admin/import/questions${commit ? '?commit=1' : ''}`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': file.name.toLowerCase().endsWith('.xlsx') ? XLSX_MIME : 'text/csv', 'X-Filename': encodeURIComponent(file.name) }, body: file,
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? 'error', j?.error?.details?.[0]?.message ?? j?.error?.message ?? `Erro ${r.status}.`);
      setRes(j as Result);
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Falha no envio.'); setRes(null); } finally { setBusy(false); }
  }
  const report = res?.report; const ok = report && report.issues.length === 0 && report.validRows > 0;
  return (
    <>
      <h1>Importar e exportar</h1>
      {perm('import:run') ? (
        <div className="panel">
          <h2 className="panel-title">Importar questões (CSV ou XLSX)</h2>
          <p className="muted">Primeiro simulamos: nada é gravado. Só depois de zero problemas você confirma, e tudo entra como <strong>rascunho</strong> para revisão.
            Planilhas: a primeira aba; fórmulas não são calculadas. Até 500 linhas e 2 MB.</p>
          <p><a download="modelo-questoes.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent('﻿' + TEMPLATE)}`}>Baixar modelo CSV</a></p>
          <Field label="Arquivo"><input type="file" name="file" accept=".csv,.xlsx,text/csv" onChange={(e: { target: { files: FileList | null } }) => { setFile(e.target.files?.[0] ?? null); setRes(null); setErr(null); }} /></Field>
          <Button kind="primary" disabled={!file || busy} onClick={() => void send(false)}>Simular importação</Button>
          {err ? <Banner kind="error">{err}</Banner> : null}
          {report ? (
            res.committed ? (
              <Banner kind="ok">Importado: {report.revisionIds.length} rascunho(s) criado(s) (lote #{report.batchId}). <Link to="/admin/revisoes?status=draft">Ver rascunhos</Link></Banner>
            ) : (
              <>
                <Banner kind={ok ? 'ok' : 'error'}>{ok ? `Tudo certo: ${report.validRows} questão(ões) prontas para importar.` : `${report.issues.length} problema(s) em ${report.totalRows} linha(s). Nada foi gravado; corrija o arquivo e simule de novo.`}</Banner>
                {report.issues.length ? (
                  <Table label="Problemas da planilha" title={2} head={['Linha', 'Campo', 'Problema']} rows={report.issues.slice(0, 200).map((i, k) => ({ key: k, cells: [i.row || '—', i.field, i.message] }))} />
                ) : null}
                {ok ? <div className="row"><Button kind="primary" disabled={busy} onClick={() => void send(true)}>Confirmar e criar {report.validRows} rascunho(s)</Button></div> : null}
              </>
            )
          ) : null}
        </div>
      ) : <Banner kind="info">Seu papel não pode importar questões.</Banner>}
      {perm('export:run') ? (
        <div className="panel">
          <h2 className="panel-title">Exportar questões (CSV)</h2>
          <p className="muted">Abre no Excel com acentos corretos. Células que parecem fórmula são neutralizadas.</p>
          <div className="row">
            <a className="btn btn-ghost" href="/api/admin/export/questions?status=published" download>Publicadas</a>
            <a className="btn btn-ghost" href="/api/admin/export/questions?status=archived" download>Arquivadas</a>
            <a className="btn btn-ghost" href="/api/admin/export/questions" download>Todas</a>
          </div>
        </div>
      ) : null}
    </>
  );
}
