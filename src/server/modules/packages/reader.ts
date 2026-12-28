/**
 * Abre o contêiner .studium (ZIP) com desconfiança: nada é executado nem gravado em disco. Roda em processo separado (engine/isolated).
 * Recusa caminhos que escapam, atalhos (symlink), nomes repetidos, senha, tipos fora da lista, e conteúdo que cresce demais ao abrir.
 */
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { ExtractError } from '../engine/types';

export const PACKAGE_LIMITS = { maxBytes: 30 * 1024 * 1024, maxEntries: 3000, maxUncompressed: 80 * 1024 * 1024, maxJson: 2 * 1024 * 1024, maxTextTotal: 25 * 1024 * 1024 } as const;
const TEXT = /\.(json|md|txt)$/i; const MEDIA = /\.(png|jpe?g|webp|gif|svg|mp3|ogg|m4a|wav|mp4|webm)$/i; const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/;
export interface PackFile { path: string; size: number; sha256: string; text?: string; bytes?: Uint8Array }
export interface OpenPackage { files: PackFile[]; ignored: string[] }

/** Total de entradas segundo o próprio ZIP. Diferente do que a biblioteca lista = nome repetido, usado para esconder um arquivo atrás de outro. */
function declaredEntries(b: Uint8Array): number | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) return v.getUint16(i + 10, true); return null;
}
/** Descompacta parando assim que passar do tamanho declarado: um ZIP que mente sobre o tamanho não chega a encher a memória. */
function inflate(f: JSZip.JSZipObject, size: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const s = (f as unknown as { internalStream(t: 'uint8array'): { on(e: string, cb: (x: any) => void): unknown; resume(): unknown; pause(): unknown } }).internalStream('uint8array'); const out = new Uint8Array(size); let n = 0; let over = false;
    s.on('data', (c: Uint8Array) => { if (over) return; if (n + c.length > size) { over = true; s.pause(); reject(new Error('tamanho')); return; } out.set(c, n); n += c.length; }); s.on('error', reject); s.on('end', () => (n === size ? resolve(out) : reject(new Error('tamanho')))); s.resume();
  });
}
export async function openPackage(bytes: Uint8Array): Promise<OpenPackage> {
  if (bytes.length > PACKAGE_LIMITS.maxBytes) throw new ExtractError('O pacote passa de 30 MB. Divida em partes.'); if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ExtractError('Isto não é um pacote .studium (o arquivo não é um ZIP).');
  let zip: JSZip; try { zip = await JSZip.loadAsync(bytes); } catch (e) { throw new ExtractError(/encrypt/i.test((e as Error).message) ? 'O pacote está protegido por senha.' : 'O pacote está corrompido ou não é um ZIP válido.'); }
  const all = Object.values(zip.files); if (all.length > PACKAGE_LIMITS.maxEntries) throw new ExtractError(`O pacote tem arquivos demais (máximo ${PACKAGE_LIMITS.maxEntries}).`); if (declaredEntries(bytes) !== all.length) throw new ExtractError('O pacote tem dois arquivos com o mesmo nome.');
  let used = 0; let texts = 0; const files: PackFile[] = []; const ignored: string[] = []; const lower = new Set<string>();
  for (const f of all) {
    const raw = (f as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? f.name; if (raw !== f.name || /(^|[\\/])\.\.([\\/]|$)|^[\\/]|\\|^[A-Za-z]:|[\u0000-\u001f]/.test(raw)) throw new ExtractError(`O pacote tem um caminho não permitido: ${raw.slice(0, 80)}`);
    if (typeof f.unixPermissions === 'number' && (f.unixPermissions & 0xf000) === 0xa000) throw new ExtractError(`O pacote tem um atalho (link) no lugar de um arquivo: ${f.name}`); if (f.dir) continue; if (JUNK.test(f.name)) { ignored.push(f.name); continue; }
    if (!TEXT.test(f.name) && !MEDIA.test(f.name)) throw new ExtractError(`Tipo de arquivo não permitido no formato: ${f.name}`);
    if (lower.has(f.name.toLowerCase())) throw new ExtractError(`Dois arquivos só diferem em maiúsculas: ${f.name}`); lower.add(f.name.toLowerCase());
    const size = (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize; if (typeof size !== 'number') throw new ExtractError(`Arquivo ilegível no pacote: ${f.name}`); used += size; if (used > PACKAGE_LIMITS.maxUncompressed) throw new ExtractError('O pacote aberto passa de 80 MB. Divida em partes.');
    const isText = TEXT.test(f.name); if (isText) { texts += size; if (size > PACKAGE_LIMITS.maxJson) throw new ExtractError(`Arquivo de texto grande demais (máximo 2 MB): ${f.name}`); if (texts > PACKAGE_LIMITS.maxTextTotal) throw new ExtractError('O pacote tem texto demais. Divida em partes.'); }
    let data: Uint8Array; try { data = await inflate(f, size); } catch { throw new ExtractError(`Arquivo corrompido no pacote: ${f.name}`); }
    const out: PackFile = { path: f.name, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    if (isText) { try { out.text = new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\uFEFF/, ''); } catch { throw new ExtractError(`O texto não está em UTF-8: ${f.name}`); } } else out.bytes = data;
    files.push(out);
  }
  return { files: files.sort((a, b) => (a.path < b.path ? -1 : 1)), ignored };
}
