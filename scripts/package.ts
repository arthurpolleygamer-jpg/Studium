/**
 * Ferramenta de quem produz pacotes. Não usa o banco nem a internet.
 *   npm run package:check -- curso.studium            confere o pacote com as mesmas regras da importação
 *   npm run package:build -- pasta/ curso.studium     compacta a pasta, com a lista de conferência
 *   npm run package:schemas                           regrava os JSON Schemas públicos em docs/pacote/schemas
 */
import fs from 'node:fs';
import path from 'node:path';
import { checkPackage } from '../src/server/modules/packages/check';
import { buildPackage } from '../src/server/modules/packages/guide';
import { openPackage } from '../src/server/modules/packages/reader';
import { publicSchemas } from '../src/server/modules/packages/schema';

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'schemas') { const dir = path.join(import.meta.dirname, '../docs/pacote/schemas'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); for (const [k, v] of Object.entries(publicSchemas())) fs.writeFileSync(path.join(dir, `${k}.schema.json`), `${JSON.stringify(v, null, 1)}\n`); }
else if (cmd === 'build' && a && b) {
  try { if (!fs.statSync(a).isDirectory()) throw new Error('não é uma pasta'); fs.writeFileSync(b, await buildPackage(path.resolve(a))); console.log(`Criado ${b}. Confira com package:check.`); }
  catch (e) { console.log(`ERRO não foi possível compactar "${a}": ${(e as Error).message}`); process.exitCode = 1; }
}
else if (cmd === 'check' && a) {
  try { const c = checkPackage(await openPackage(new Uint8Array(fs.readFileSync(a)))); for (const p of c.problems) console.log(`${p.severity === 'error' ? 'ERRO ' : 'aviso'} ${p.file}${p.field ? ` (${p.field})` : ''}: ${p.message}`); const bad = c.items.filter((i) => !i.valid).length; console.log(`\n${c.items.length} conteúdos, ${bad} com erro. ${c.ok && !bad ? 'Pacote válido.' : c.ok ? 'O pacote abre, mas os itens com erro ficam de fora.' : 'Pacote RECUSADO.'}`); process.exitCode = c.ok && !bad ? 0 : 1; }
  catch (e) { console.log(`ERRO ${(e as Error).message}`); process.exitCode = 1; }
} else { console.log('Uso: check <arquivo.studium> | build <pasta> <arquivo.studium> | schemas'); process.exitCode = 2; }
