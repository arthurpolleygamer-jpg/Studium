/**
 * Leitor de XML mínimo e DEFENSIVO (só leitura), suficiente para arquivos do Office.
 * Recusa DTD/ENTITY (XXE e "billion laughs"), limita profundidade e quantidade de nós
 * e rejeita XML malformado em vez de "adivinhar".
 */
export interface XNode { name: string; attrs: Record<string, string>; children: XNode[]; text: string }

export class XmlError extends Error {}

const ENT = /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;
export const decodeEntities = (s: string): string =>
  s.replace(ENT, (_, e: string) => {
    if (e === 'amp') return '&'; if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'quot') return '"'; if (e === 'apos') return "'";
    const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
  });

// um token por vez, com flag sticky: se nada casar, é erro (nada é pulado em silêncio)
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseXml(xml: string, limits: { maxNodes: number; maxDepth: number }): XNode {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new XmlError('XML com DTD/ENTITY não é aceito.');
  const root: XNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XNode[] = [root];
  let nodes = 0;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < xml.length) {
    const m = TOKEN.exec(xml);
    if (!m) throw new XmlError('XML malformado.');
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined) { top.children.push({ name: '#text', attrs: {}, children: [], text: m[1] }); nodes++; }
    else if (m[3] !== undefined) {
      const closing = m[2] === '/'; const name = m[3];
      if (closing) {
        if (top.name !== name || stack.length < 2) throw new XmlError('XML malformado (tag de fechamento inesperada).');
        stack.pop();
      } else {
        const attrs: Record<string, string> = {};
        for (const a of (m[4] ?? '').matchAll(ATTR)) attrs[a[1]!] = decodeEntities(a[2] ?? a[3] ?? '');
        const node: XNode = { name, attrs, children: [], text: '' };
        top.children.push(node);
        if (++nodes > limits.maxNodes) throw new XmlError('XML grande demais.');
        if (m[5] !== '/') {
          stack.push(node);
          if (stack.length > limits.maxDepth) throw new XmlError('XML com aninhamento profundo demais.');
        }
      }
    } else if (m[6] !== undefined) {
      if (stack.length === 1) { if (m[6].trim() !== '') throw new XmlError('XML malformado (texto fora da raiz).'); }
      else { top.children.push({ name: '#text', attrs: {}, children: [], text: decodeEntities(m[6]) }); if (++nodes > limits.maxNodes) throw new XmlError('XML grande demais.'); }
    }
  }
  if (stack.length !== 1) throw new XmlError('XML malformado (tag não fechada).');
  const first = root.children.find((c) => c.name !== '#text');
  if (!first) throw new XmlError('XML vazio.');
  return first;
}

export const child = (n: XNode, name: string): XNode | undefined => n.children.find((c) => c.name === name);
export const childrenOf = (n: XNode, name: string): XNode[] => n.children.filter((c) => c.name === name);
