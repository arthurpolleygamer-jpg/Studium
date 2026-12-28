import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const outDir = process.env.STUDIUM_WEB_OUT ? path.resolve(process.env.STUDIUM_WEB_OUT) : path.join(root, 'dist', 'web');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/web/main.tsx')],
  bundle: true,
  outdir: outDir,
  entryNames: 'app',
  chunkNames: 'chunks/[name]-[hash]',
  splitting: true,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  sourcemap: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});

fs.copyFileSync(path.join(root, 'src/web/index.html'), path.join(outDir, 'index.html'));
fs.writeFileSync(path.join(outDir, 'admin.css'), ['src/web/admin/admin.css', 'src/web/shared/scene.css'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join(''));
fs.writeFileSync(path.join(outDir, 'app.css'), ['src/web/app/app.css', 'src/web/shared/scene.css'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join(''));
fs.cpSync(path.join(root, 'src/web/fonts'), path.join(outDir, 'fonts'), { recursive: true });
// KaTeX: folha de estilo + só as fontes woff2 (o CSS lista woff2 primeiro; navegadores atuais nunca pedem as outras).
const katexDist = path.join(root, 'node_modules', 'katex', 'dist');
fs.mkdirSync(path.join(outDir, 'katex', 'fonts'), { recursive: true });
fs.copyFileSync(path.join(katexDist, 'katex.min.css'), path.join(outDir, 'katex', 'katex.min.css'));
for (const f of fs.readdirSync(path.join(katexDist, 'fonts'))) if (f.endsWith('.woff2')) fs.copyFileSync(path.join(katexDist, 'fonts', f), path.join(outDir, 'katex', 'fonts', f));
// Leitor de PDF do painel: só baixado por quem abre um PDF em Materiais.
const pdfDist = path.join(root, 'node_modules', 'pdfjs-dist');
fs.mkdirSync(path.join(outDir, 'pdf'), { recursive: true });
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(pdfDist, 'legacy', 'build', f), path.join(outDir, 'pdf', f));
fs.cpSync(path.join(pdfDist, 'standard_fonts'), path.join(outDir, 'pdf', 'fonts'), { recursive: true });
// App instalável: a versão do service worker muda sozinha quando a página "sem internet" ou os arquivos dela mudam.
const pwa = path.join(root, 'src/web/pwa');
for (const f of ['manifest.webmanifest', 'offline.html']) fs.copyFileSync(path.join(pwa, f), path.join(outDir, f));
fs.cpSync(path.join(pwa, 'icons'), path.join(outDir, 'icons'), { recursive: true });
const version = createHash('sha256'); for (const f of ['offline.html', 'icons/icon-192.png', 'fonts/fonts.css']) version.update(fs.readFileSync(path.join(outDir, f)));
fs.writeFileSync(path.join(outDir, 'sw.js'), fs.readFileSync(path.join(pwa, 'sw.js'), 'utf8').replace('__VERSION__', version.digest('hex').slice(0, 12)));
// Versões comprimidas ao lado dos arquivos de texto: quem tem internet lenta baixa bem menos.
for (const f of fs.readdirSync(outDir, { recursive: true }) as string[]) if (/\.(js|mjs|css|html|webmanifest)$/.test(f)) { const p = path.join(outDir, f); fs.writeFileSync(`${p}.gz`, gzipSync(fs.readFileSync(p), { level: 9 })); }
console.log('front-end compilado em', path.relative(root, outDir));
