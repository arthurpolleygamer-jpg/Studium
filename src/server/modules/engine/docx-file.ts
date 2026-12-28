/**
 * Abertura segura de .docx. SOMENTE LEITURA: nada é executado; macros (.docm), vínculos externos,
 * objetos incorporados, cabeçalhos, rodapés e notas ficam de fora (e o que for ignorado vira AVISO).
 * Defesas: limite de entradas e de bytes descompactados, recusa de DTD/ENTITY, XML com limite de nós/profundidade.
 */
import JSZip from 'jszip';
import { child, childrenOf, parseXml, XmlError, type XNode } from '../../lib/xml-lite';
import { ExtractError, LIMITS } from './types';

async function entry(zip: JSZip, name: string, b: { used: number }): Promise<XNode | null> {
  const f = zip.file(name);
  if (!f) return null;
  const declared = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
  if (typeof declared !== 'number') throw new ExtractError('Arquivo .docx não reconhecido.');
  b.used += declared;
  if (b.used > LIMITS.maxUncompressed) throw new ExtractError('Documento descompactado grande demais.');
  const txt = await f.async('string');
  try { return parseXml(txt, { maxNodes: LIMITS.maxXmlNodes, maxDepth: LIMITS.maxXmlDepth }); }
  catch (e) { if (e instanceof XmlError) throw new ExtractError(`Arquivo .docx inválido: ${e.message}`); throw e; }
}

export const val = (n: XNode | undefined): string | undefined => n?.attrs['w:val'];
export const isOn = (n: XNode | undefined): boolean => n !== undefined && !['0', 'false', 'off'].includes(val(n) ?? '1');

export interface StyleInfo { name: string; basedOn: string | null; numId: string | null }
function readStyles(root: XNode | null): Map<string, StyleInfo> {
  const m = new Map<string, StyleInfo>();
  if (!root) return m;
  for (const s of childrenOf(root, 'w:style')) {
    const id = s.attrs['w:styleId']; if (!id) continue;
    m.set(id, { name: (val(child(s, 'w:name')) ?? '').toLowerCase(), basedOn: val(child(s, 'w:basedOn')) ?? null, numId: val(child(child(child(s, 'w:pPr') ?? s, 'w:numPr') ?? s, 'w:numId')) ?? null });
  }
  return m;
}

export function headingFromName(name: string): number | null {
  if (name === 'title') return 1;
  const m = /^(?:heading|t[ií]tulo)\s*(\d)$/.exec(name);
  return m ? Math.min(6, Number(m[1])) : null;
}

/**
 * numId → { lista (abstractNum), ordenada? }. A identidade da lista é o abstractNum, NÃO o numId:
 * o LibreOffice emite um numId por item (com startOverride) para a mesma lista numerada.
 */
function readNumbering(root: XNode | null): Map<string, { abs: string; ordered: boolean }> {
  const out = new Map<string, { abs: string; ordered: boolean }>();
  if (!root) return out;
  const abs = new Map<string, boolean>();
  for (const a of childrenOf(root, 'w:abstractNum')) {
    const lvl0 = childrenOf(a, 'w:lvl').find((l) => (l.attrs['w:ilvl'] ?? '0') === '0');
    abs.set(a.attrs['w:abstractNumId'] ?? '', val(child(lvl0 ?? a, 'w:numFmt')) !== 'bullet');
  }
  for (const n of childrenOf(root, 'w:num')) {
    const a = val(child(n, 'w:abstractNumId'));
    if (n.attrs['w:numId'] && a !== undefined) out.set(n.attrs['w:numId'], { abs: a, ordered: abs.get(a) ?? true });
  }
  return out;
}

export interface OpenDocx { body: XNode; styles: Map<string, StyleInfo>; numbering: Map<string, { abs: string; ordered: boolean }>; numberingRoot: XNode | null }
/** Abre o arquivo com todas as defesas (macros, bomba de descompactação, DTD, caminhos). Único lugar que toca no zip. */
export async function openDocx(bytes: Uint8Array): Promise<OpenDocx> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new ExtractError('Arquivo .docx inválido ou corrompido.'); }
  const names = Object.keys(zip.files);
  if (names.length > LIMITS.maxZipEntries) throw new ExtractError('Documento com entradas demais.');
  if (names.some((n) => /vbaProject\.bin$/i.test(n))) throw new ExtractError('Documentos com macros não são aceitos. Salve como .docx sem macros.');
  if (names.some((n) => /(^|\/)\.\.(\/|$)|^\//.test(n))) throw new ExtractError('Documento com caminhos inválidos.');
  const b = { used: 0 };
  const types = await zip.file('[Content_Types].xml')?.async('string');
  if (types && /macroEnabled/i.test(types)) throw new ExtractError('Documentos com macros não são aceitos. Salve como .docx sem macros.');
  const doc = await entry(zip, 'word/document.xml', b);
  if (!doc) throw new ExtractError('Isto não parece um documento Word (.docx).');
  const styles = readStyles(await entry(zip, 'word/styles.xml', b));
  const numberingRoot = await entry(zip, 'word/numbering.xml', b); const numbering = readNumbering(numberingRoot);
  const body = child(doc, 'w:body');
  if (!body) throw new ExtractError('Documento sem corpo.');
  return { body, styles, numbering, numberingRoot };
}
