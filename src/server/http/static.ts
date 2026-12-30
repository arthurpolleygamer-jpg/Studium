import fs from 'node:fs';
import path from 'node:path';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

/**
 * Serve arquivos do front-end. Qualquer caminho sem arquivo cai no index.html (SPA),
 * exceto se parecer um arquivo estático (tem extensão), que devolve 404 de verdade.
 * Retorna false se o front-end ainda não foi compilado.
 */
export function serveStatic(webDir: string, pathname: string, res: ServerResponse, headers: IncomingHttpHeaders = {}): boolean {
  const root = path.resolve(webDir);
  const index = path.join(root, 'index.html');
  if (!fs.existsSync(index)) return false;

  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end();
    return true;
  }
  const requested = path.resolve(root, '.' + decoded);
  // Bloqueia path traversal (../../etc/passwd).
  const inside = requested === root || requested.startsWith(root + path.sep);
  const isFile = inside && fs.existsSync(requested) && fs.statSync(requested).isFile();

  if (isFile) return send(res, requested, root, headers);
  if (path.extname(decoded)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
    return true;
  }
  return send(res, index, root, headers);
}

/**
 * Cache: só o que tem hash no nome (chunks/) pode ser guardado para sempre. Todo o resto é revalidado por ETag: depois de
 * uma atualização, o navegador nunca mistura um app.js velho com pedaços que já não existem.
 */
function send(res: ServerResponse, file: string, root: string, headers: IncomingHttpHeaders): boolean {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const cache = rel.startsWith('chunks/') ? 'public, max-age=31536000, immutable' : rel.startsWith('fonts/') && rel.endsWith('.woff2') ? 'public, max-age=2592000' : 'no-cache';
  const gz = /\bgzip\b/.test(String(headers['accept-encoding'] ?? '')) && fs.existsSync(`${file}.gz`);
  const served = gz ? `${file}.gz` : file; const st = fs.statSync(served);
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}${gz ? '-gz' : ''}"`;
  const common = { 'Cache-Control': cache, ETag: etag, Vary: 'Accept-Encoding' };
  if (headers['if-none-match'] === etag) { res.writeHead(304, common).end(); return true; }
  res.writeHead(200, { ...common, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Content-Length': st.size, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  if (st.size === 0) { res.end(); return true; }
  // Só os bytes anunciados: se o arquivo crescer durante o envio, o excedente estragaria a resposta seguinte na mesma conexão.
  fs.createReadStream(served, { end: st.size - 1 }).on('error', () => res.destroy()).pipe(res);
  return true;
}
