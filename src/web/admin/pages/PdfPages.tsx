import { useEffect, useRef, useState } from 'react';
import { Banner, Button, Loading } from '../ui';

/* O leitor de PDF (grande) só é baixado quando alguém abre um PDF. Fica no nosso endereço e desenha a página sem executar nada do arquivo. */
const LIB = '/pdf/pdf.min.mjs';
export function PdfPages({ sourceId, page, onPage }: { sourceId: number; page: number; onPage: (n: number) => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null); const box = useRef<HTMLDivElement | null>(null); const [doc, setDoc] = useState<any>(null); const [err, setErr] = useState(false); const [width, setWidth] = useState(0);
  useEffect(() => {
    let gone = false; let loaded: any = null;
    void (async () => {
      try {
        const lib = await import(LIB); lib.GlobalWorkerOptions.workerSrc = '/pdf/pdf.worker.min.mjs'; const res = await fetch(`/api/admin/sources/${sourceId}/file`, { credentials: 'same-origin' }); if (!res.ok) throw new Error();
        loaded = await lib.getDocument({ data: new Uint8Array(await res.arrayBuffer()), standardFontDataUrl: '/pdf/fonts/', useWasm: false, enableXfa: false }).promise; if (gone) void loaded.loadingTask.destroy(); else setDoc(loaded);
      } catch { if (!gone) setErr(true); }
    })();
    return () => { gone = true; void loaded?.loadingTask.destroy(); };
  }, [sourceId]);
  // O painel pode estar escondido (celular) ou mudar de largura (girar a tela): só desenha com a largura real.
  useEffect(() => { if (!box.current) return; const o = new ResizeObserver(([e]) => setWidth(Math.round(e!.contentRect.width))); o.observe(box.current); return () => o.disconnect(); }, [err]);
  useEffect(() => {
    if (!width || !doc || !canvas.current) return; let task: any = null; let gone = false;
    void (async () => {
      const p = await doc.getPage(Math.min(doc.numPages, Math.max(1, page))); if (gone) return; const base = p.getViewport({ scale: 1 }); const dpr = Math.min(3, window.devicePixelRatio || 1); const vp = p.getViewport({ scale: (width / base.width) * dpr });
      const c = canvas.current!; c.width = vp.width; c.height = vp.height; task = p.render({ canvas: c, viewport: vp }); try { await task.promise; c.setAttribute('data-ready', String(page)); } catch { /* troca de página no meio do desenho */ }
    })().catch(() => { if (!gone) setErr(true); }); // sair da tela com a página ainda carregando não é erro
    return () => { gone = true; task?.cancel(); };
  }, [doc, page, width]);
  if (err) return <Banner kind="error">Não foi possível mostrar as páginas. Use "Texto lido" ou baixe o arquivo.</Banner>;
  return <div ref={box}>{doc ? <div className="row between pdf-nav"><Button disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</Button><span aria-live="polite">Página {page} de {doc.numPages}</span><Button disabled={page >= doc.numPages} onClick={() => onPage(page + 1)}>Próxima</Button></div> : <Loading />}
    <canvas ref={canvas} className="pdf-page" role="img" aria-label={`Página ${page} do documento. O conteúdo está em "Texto lido".`} /></div>;
}
