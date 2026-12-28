/** O que se entrega a quem vai PRODUZIR um pacote (pessoa ou IA): a especificação, o catálogo de assuntos deste STUDIUM e um exemplo pronto. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { Db } from '../../db/connection';

const DOCS = path.resolve(import.meta.dirname, '../../../../docs/pacote');
export function authoringGuide(db: Db): string {
  const topics = db.prepare("SELECT s.name sname, s.slug sslug, t.name, t.slug FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE t.status = 'published' ORDER BY s.name, t.position, t.id").all() as { sname: string; sslug: string; name: string; slug: string }[]; const by = new Map<string, string[]>(); for (const t of topics) by.set(t.sname, [...(by.get(t.sname) ?? []), `- \`${t.sslug}/${t.slug}\`: ${t.name}`]);
  return `${INTRO}\n\n${fs.readFileSync(path.join(DOCS, 'ESPECIFICACAO.md'), 'utf8').trim()}\n\n## 13. Catálogo de assuntos deste STUDIUM\nUse estes códigos em \`ref\`. Se nenhum servir, deixe sem \`ref\`; não invente um código.\n\n${[...by].map(([s, l]) => `### ${s}\n${l.join('\n')}`).join('\n\n')}\n`;
}
const INTRO = `<!-- Entregue este arquivo inteiro à ferramenta que vai escrever o conteúdo, junto com o seu pedido. -->
# Como produzir um pacote para o STUDIUM

Você vai criar um arquivo \`.studium\` com o conteúdo pedido, seguindo a especificação abaixo ao pé da letra.

1. Planeje as aulas e dê a cada aula e questão um \`content_id\` definitivo.
2. Escreva os arquivos JSON. Varie os tipos de questão. Em \`single_choice\`, 4 ou 5 alternativas e uma só correta. Explicação sem citar a letra.
   Inclua ao menos uma animação por aula quando o assunto tiver movimento, comparação, gráfico, ordem ou ciclo. Se você não consegue gerar arquivos de áudio, deixe \`audio\` de fora: a voz do aparelho narra.
3. Confira cada gabarito refazendo a conta ou o raciocínio.
4. Gere \`integrity/checksums.json\` com o SHA-256 de cada arquivo e compacte tudo em ZIP com o \`manifest.json\` na raiz. Salve como \`<package_id>.studium\`.
5. Para atualizar um pacote já entregue, parta dos arquivos anteriores: mantenha todos os \`content_id\` e suba só a versão do que mudou.`;

/** Compacta uma pasta no formato, calculando a lista de conferência. Data fixa: a mesma pasta gera sempre o mesmo arquivo. */
export async function buildPackage(dir: string): Promise<Uint8Array> {
  const zip = new JSZip(); const files: Record<string, string> = {}; const date = new Date('2026-01-01T00:00:00Z');
  const walk = (d: string): void => { for (const f of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(d, f.name); if (f.isDirectory()) { walk(p); continue; } const rel = path.relative(dir, p).split(path.sep).join('/'); if (f.name.startsWith('.') || rel === 'integrity/checksums.json') continue; const b = fs.readFileSync(p); files[rel] = createHash('sha256').update(b).digest('hex'); zip.file(rel, b, { date, createFolders: false }); } }; walk(dir);
  zip.file('integrity/checksums.json', JSON.stringify({ algorithm: 'sha256', files }, null, 1), { date, createFolders: false }); return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
export const examplePackage = (): Promise<Uint8Array> => buildPackage(path.join(DOCS, 'exemplo'));
