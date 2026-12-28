/** Gera os ícones do app a partir da marca (rodar só quando a marca mudar): node scripts/make-icons.mjs */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
let sharp; try { sharp = require('sharp'); } catch { sharp = require('/opt/npm-tools/node_modules/sharp'); }
const out = path.resolve(import.meta.dirname, '../src/web/pwa/icons'); fs.mkdirSync(out, { recursive: true });
const mark = '<path d="M11 31L20 22L26 27L34 13" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="11" cy="31" r="2.5" fill="#fff"/><circle cx="20" cy="22" r="2.5" fill="#fff"/><circle cx="26" cy="27" r="2.5" fill="#fff"/><circle cx="34" cy="13" r="3.5" fill="#FFC24B"/>';
const svg = (rx, k) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44" width="1024" height="1024"><rect width="44" height="44" rx="${rx}" fill="#6A5AF9"/><g transform="translate(22 22) scale(${k}) translate(-22 -22)">${mark}</g></svg>`);
// maskable e iOS: sem cantos (o sistema recorta) e com a marca dentro da área segura de 80%
for (const [name, size, rx, k] of [['icon-192', 192, 12, 1], ['icon-512', 512, 12, 1], ['maskable-512', 512, 0, 0.8], ['apple-touch-icon', 180, 0, 0.9], ['favicon-32', 32, 12, 1]]) await sharp(svg(rx, k)).resize(size, size).png().toFile(path.join(out, `${name}.png`));
