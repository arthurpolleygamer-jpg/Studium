/**
 * Validação do pacote. Função PURA: arquivos → itens + problemas. Não conhece o banco.
 * Erro de PACOTE impede tudo; erro de ITEM impede só aquele item. Nada é descartado em silêncio: o que não se reconhece vira aviso.
 */
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { sceneProblems } from '../cms/scene';
import { MAX_AUDIO_BYTES, sniffAudio } from '../cms/audio';
import { sniffMime, MAX_MEDIA_BYTES } from '../cms/media';
import type { Scene } from '../../../shared/scene';
import type { OpenPackage, PackFile } from './reader';
import { anyBlock, blockSchemas, checksumsSchema, groupSchemas, FOLDERS, FORMAT_VERSION, lessonSchema, manifestSchema, prerequisitesSchema, questionSchemas, structureSchema, type AnyBlock, type Folder, type LearningPathItem, type ItemType, type LessonItem, type Manifest, type QuestionItem } from './schema';

export interface Problem { severity: 'error' | 'warning'; scope: 'package' | 'item'; code: string; file: string; contentId?: string; field?: string; message: string }
export interface PackItem { contentId: string; type: ItemType; file: string; title: string; version: string; /** impressão do conteúdo, sem as versões */ hash: string; data: unknown; /** o objeto exatamente como veio */ source: unknown; valid: boolean; problems: Problem[] }
export interface PackNode { nodeId: string; name: string; parentId: string | null; description: string; ref: string | null }
export interface CheckedPackage { manifest: Manifest | null; items: PackItem[]; nodes: PackNode[]; prerequisites: { nodeId: string; requires: string[] }[]; media: { path: string; size: number; mime: string | null; used: boolean }[]; problems: Problem[]; ok: boolean }

export const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const hashOf = (source: unknown): string => { const { content_version: _v, schema_version: _s, package_id: _p, ...rest } = source as Record<string, unknown>; return createHash('sha256').update(canonical(rest)).digest('hex'); };
export const compareVersions = (a: string, b: string): number => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return 0; };

/** Campos que o esquema não conhece (o zod os retira): aparecem como aviso, porque costumam ser erro de digitação ou de versão. */
function unknownFields(input: unknown, output: unknown, at = ''): string[] {
  if (Array.isArray(input) && Array.isArray(output)) return input.flatMap((x, i) => unknownFields(x, output[i], `${at}[${i}]`));
  if (input && output && typeof input === 'object' && typeof output === 'object') return Object.entries(input).flatMap(([k, v]) => { const p = at ? `${at}.${k}` : k; return k in output ? unknownFields(v, (output as Record<string, unknown>)[k], p) : [p]; }); return [];
}
const TITLES = 80; const plain = (s: string) => s.replace(/\s+/g, ' ').trim(); const cut = (s: string) => (plain(s).length > TITLES ? `${plain(s).slice(0, TITLES - 1)}…` : plain(s));
const firstText = (blocks: AnyBlock[]): string => { for (const b of blocks) { const d = b.data as Record<string, unknown> | undefined; for (const k of ['text', 'body', 'expression']) if (typeof d?.[k] === 'string') return d[k]; } return ''; };

export function checkPackage(pkg: OpenPackage): CheckedPackage {
  const problems: Problem[] = []; const files = new Map(pkg.files.map((f) => [f.path, f])); const bad = (code: string, file: string, message: string, field?: string) => problems.push({ severity: 'error', scope: 'package', code, file, message, ...(field ? { field } : {}) }); const warn = (code: string, file: string, message: string, field?: string) => problems.push({ severity: 'warning', scope: 'package', code, file, message, ...(field ? { field } : {}) });
  const json = (f: PackFile): unknown => { try { return JSON.parse(f.text ?? ''); } catch (e) { bad('invalid_json', f.path, `JSON malformado: ${(e as Error).message.slice(0, 120)}`); return undefined; } };
  const done = (manifest: Manifest | null, items: PackItem[] = [], nodes: PackNode[] = [], prerequisites: CheckedPackage['prerequisites'] = [], media: CheckedPackage['media'] = []): CheckedPackage => ({ manifest, items, nodes, prerequisites, media, problems: [...problems, ...items.flatMap((i) => i.problems)], ok: !problems.some((p) => p.severity === 'error') });

  // ---- manifesto
  const mf = files.get('manifest.json'); if (!mf) { const inside = pkg.files.find((f) => /(^|\/)manifest\.json$/.test(f.path)); bad('manifest_missing', 'manifest.json', inside ? `O manifest.json está dentro da pasta "${inside.path.replace(/\/?manifest\.json$/, '')}". Compacte o conteúdo da pasta, não a pasta.` : 'Falta o arquivo manifest.json na raiz do pacote.'); return done(null); }
  const raw = json(mf); if (raw === undefined) return done(null); const fv = (raw as { format_version?: unknown } | null)?.format_version;
  if (typeof fv === 'string' && /^\d+\.\d+\.\d+$/.test(fv) && fv.split('.')[0] !== FORMAT_VERSION.split('.')[0]) { bad('format_version', 'manifest.json', `Este pacote usa o formato ${fv}; esta versão do STUDIUM lê a família ${FORMAT_VERSION.split('.')[0]}.x.`, 'format_version'); return done(null); }
  const m = manifestSchema.safeParse(raw); if (!m.success) { for (const i of m.error.issues) bad('manifest_invalid', 'manifest.json', i.message, i.path.join('.')); return done(null); } const manifest = m.data; for (const u of unknownFields(raw, manifest)) warn('unknown_field', 'manifest.json', `Campo desconhecido: ${u}`, u);
  if (compareVersions(manifest.format_version, FORMAT_VERSION) > 0) warn('newer_format', 'manifest.json', `O pacote usa o formato ${manifest.format_version}, mais novo que o deste STUDIUM (${FORMAT_VERSION}). Campos novos aparecem como avisos.`);
  if (Date.parse(manifest.updated_at) < Date.parse(manifest.created_at)) warn('dates', 'manifest.json', 'A data de atualização é anterior à de criação.');
  if (!manifest.authoring_tool) warn('no_tool', 'manifest.json', 'O pacote não informa como foi escrito. Por segurança, será tratado como conteúdo feito com IA.'); if (!manifest.rights) warn('no_rights', 'manifest.json', 'O pacote não informa os direitos de uso do conteúdo.');

  // ---- integridade
  const cs = files.get('integrity/checksums.json'); if (!cs) warn('no_checksums', 'integrity/checksums.json', 'Sem lista de conferência (checksums): não dá para saber se um arquivo foi alterado no caminho.');
  else { const r = json(cs); const c = checksumsSchema.safeParse(r); if (r !== undefined && !c.success) bad('checksums_invalid', cs.path, c.error.issues[0]!.message); else if (c.success) { for (const [p, h] of Object.entries(c.data.files)) { const f = files.get(p); if (!f) bad('checksum_missing_file', p, 'O arquivo está na lista de conferência, mas não no pacote.'); else if (f.sha256 !== h.toLowerCase()) bad('checksum_mismatch', p, 'O conteúdo do arquivo não bate com a lista de conferência.'); } for (const f of pkg.files) if (f.path !== cs.path && !(f.path in c.data.files)) warn('checksum_not_listed', f.path, 'Arquivo fora da lista de conferência.'); } }

  // ---- currículo
  const nodes: PackNode[] = []; let prerequisites: CheckedPackage['prerequisites'] = []; const st = files.get('curriculum/structure.json');
  if (st) { const r = json(st); const p = structureSchema.safeParse(r); if (r !== undefined && !p.success) for (const i of p.error.issues.slice(0, 20)) bad('structure_invalid', st.path, i.message, i.path.join('.')); else if (p.success) { for (const u of unknownFields(r, p.data)) warn('unknown_field', st.path, `Campo desconhecido: ${u}`, u); for (const n of p.data.nodes) { if (nodes.some((x) => x.nodeId === n.node_id)) bad('duplicate_id', st.path, `O identificador "${n.node_id}" aparece duas vezes na estrutura.`); nodes.push({ nodeId: n.node_id, name: n.name, parentId: n.parent_id ?? null, description: n.description ?? '', ref: n.ref ?? null }); } const by = new Map(nodes.map((n) => [n.nodeId, n])); for (const n of nodes) { if (n.parentId !== null && !by.has(n.parentId)) bad('broken_reference', st.path, `"${n.name}" está dentro de "${n.parentId}", que não existe.`); const seen = new Set<string>(); for (let c: PackNode | undefined = n; c; c = c.parentId === null ? undefined : by.get(c.parentId)) { if (seen.has(c.nodeId)) { bad('cycle', st.path, `A estrutura dá voltas em "${n.name}".`); break; } seen.add(c.nodeId); } } } }
  const pr = files.get('curriculum/prerequisites.json'); if (pr) { const r = json(pr); const p = prerequisitesSchema.safeParse(r); if (r !== undefined && !p.success) bad('prerequisites_invalid', pr.path, p.error.issues[0]!.message); else if (p.success) { prerequisites = p.data.prerequisites.map((x) => ({ nodeId: x.node_id, requires: x.requires })); for (const x of p.data.prerequisites) for (const id of [x.node_id, ...x.requires]) if (!nodes.some((n) => n.nodeId === id)) bad('broken_reference', pr.path, `O pré-requisito cita "${id}", que não está na estrutura.`); if (prerequisites.length) warn('prerequisites_kept', pr.path, 'Os pré-requisitos entram em vigor quando a trilha do pacote é aplicada.'); } }

  // ---- itens
  const items: PackItem[] = []; const media = new Map(pkg.files.filter((f) => f.bytes).map((f) => [f.path, f])); const usedMedia = new Set<string>();
  for (const f of pkg.files) {
    const folder = f.path.split('/')[0]!; if (!(folder in FOLDERS) || !f.path.includes('/') || !/\.json$/i.test(f.path)) { if (f.path.endsWith('.json') && !['manifest.json', 'curriculum/structure.json', 'curriculum/prerequisites.json', 'integrity/checksums.json'].includes(f.path) && !/^(references|localization)\//.test(f.path)) warn('unknown_file', f.path, 'Arquivo que o formato não prevê: ficou guardado, mas não foi usado.'); continue; }
    const r = json(f); if (r === undefined) continue; const type = FOLDERS[folder as Folder]; (Array.isArray(r) ? r : [r]).forEach((o: unknown, i) => items.push(checkItem(o, type, Array.isArray(r) ? `${f.path}[${i}]` : f.path, manifest.package_id, media, usedMedia)));
  }
  const by = new Map<string, PackItem[]>(); for (const i of items) if (i.contentId) by.set(i.contentId, [...(by.get(i.contentId) ?? []), i]); for (const [id, l] of by) if (l.length > 1) bad('duplicate_id', l.map((x) => x.file).join(', '), `O identificador "${id}" aparece ${l.length} vezes. Cada conteúdo precisa do seu.`);
  for (const i of items) if (!i.contentId) bad('missing_id', i.file, 'Conteúdo sem content_id válido.');
  if (!items.length) bad('empty', 'manifest.json', 'O pacote não tem nenhum conteúdo.');
  for (const [folder, type] of Object.entries(FOLDERS)) { const n = manifest.counts?.[folder]; const got = items.filter((i) => i.type === type).length; if (n !== undefined && n !== got) bad('count_mismatch', 'manifest.json', `O manifesto diz ${n} em "${folder}", mas o pacote tem ${got}. Pode faltar arquivo.`, `counts.${folder}`); }
  const list = [...media.values()].map((f) => ({ path: f.path, size: f.size, mime: sniffMime(f.bytes!) ?? sniffAudio(f.bytes!), used: usedMedia.has(f.path) })); for (const x of list) if (!x.used) warn('unused_media', x.path, 'Mídia que nenhum conteúdo usa.'); for (const x of pkg.ignored) warn('junk', x, 'Arquivo do sistema operacional, ignorado.');
  return done(manifest, items, nodes, prerequisites, list);
}

function checkItem(o: unknown, type: ItemType, file: string, packageId: string, media: ReadonlyMap<string, PackFile>, used: Set<string>): PackItem {
  const src = (o && typeof o === 'object' && !Array.isArray(o) ? o : {}) as Record<string, unknown>; const id = typeof src['content_id'] === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(src['content_id']) ? src['content_id'] : ''; const problems: Problem[] = [];
  const add = (severity: Problem['severity'], code: string, message: string, field?: string) => problems.push({ severity, scope: 'item', code, file, contentId: id, message, ...(field ? { field } : {}) }); const err = (code: string, message: string, field?: string) => add('error', code, message, field);
  const out = (data: unknown, title: string): PackItem => ({ contentId: id, type, file, title: title || id || file, version: typeof src['content_version'] === 'string' ? src['content_version'] : '', hash: hashOf(src), data, source: src, valid: !problems.some((p) => p.severity === 'error'), problems });
  const parse = <T>(s: z.ZodType<T>): T | null => { const r = s.safeParse(src); if (!r.success) { for (const i of r.error.issues.slice(0, 20)) err('schema', i.message, i.path.join('.')); return null; } for (const u of unknownFields(src, r.data)) if (!/^(blocks|statement\.blocks|explanation\.blocks)\[/.test(u) && !u.startsWith('metadata')) add('warning', 'unknown_field', `Campo desconhecido: ${u}`, u); return r.data; };
  const pid = src['package_id']; if (typeof pid === 'string' && pid !== packageId) err('package_mismatch', `O item diz ser do pacote "${pid}".`, 'package_id'); const sv = src['schema_version']; if (typeof sv === 'string' && sv.split('.')[0] !== '1') err('schema_version', `Esquema ${sv} não suportado.`, 'schema_version');
  const blocks = (list: AnyBlock[], where: string, ids: Set<string>) => list.forEach((b, i) => {
    const at = `${where}[${i}]`; if (ids.has(b.block_id)) err('duplicate_block', `O bloco "${b.block_id}" aparece duas vezes.`, at); ids.add(b.block_id); const s = (blockSchemas as Record<string, z.ZodType>)[b.type];
    if (!s) { add('warning', 'unknown_block', `Bloco do tipo "${b.type}", que este STUDIUM não conhece. Ele fica guardado${b.required === false ? '' : ' e a aula não pode ser publicada enquanto não for substituído'}.`, at); return; }
    const r = s.safeParse(b); if (!r.success) { for (const x of r.error.issues.slice(0, 5)) err('block', `Bloco "${b.block_id}" (${b.type}): ${x.message}`, `${at}.${x.path.join('.')}`); return; } for (const u of unknownFields(b, r.data)) add('warning', 'unknown_field', `Campo desconhecido no bloco "${b.block_id}": ${u}`, `${at}.${u}`);
    const sound = (p: string) => { used.add(p); const f = media.get(p); if (!f) err('missing_media', `O arquivo "${p}" não está no pacote.`, at); else if (!sniffAudio(f.bytes!)) err('media_type', `"${p}" não é MP3, M4A, OGG nem WAV.`, at); else if (f.size > MAX_AUDIO_BYTES) err('media_size', `"${p}" passa de 10 MB.`, at); else if (sniffAudio(f.bytes!) === 'audio/ogg') add('warning', 'audio_ogg', `"${p}" está em OGG, que iPhones antigos não tocam. Prefira MP3.`, at); };
    if (b.type === 'animation') { const s = (r.data as { data: { animation: Scene<string> } }).data.animation; for (const p of sceneProblems(s)) err('animation', `Animação "${s.title}": ${p.message}`, at); for (const st of s.steps) if (st.audio) sound(st.audio); return; }
    if (b.type === 'audio') { const a = b.data as { file?: string; url?: string; transcript?: string }; if (a.file) sound(a.file); if (!a.transcript) add('warning', 'no_transcript', `Áudio "${b.block_id}" sem transcrição: quem não ouve fica sem o conteúdo.`, at); return; }
    const d = b.data as { file?: string; url?: string } | undefined; if (['image', 'video', 'audio'].includes(b.type)) { if (d?.file) { used.add(d.file); const f = media.get(d.file); if (!f) err('missing_media', `O arquivo "${d.file}" não está no pacote.`, at); else if (b.type === 'image') { if (!sniffMime(f.bytes!)) err('media_type', `"${d.file}" não é PNG, JPEG nem WebP.`, at); else if (f.size > MAX_MEDIA_BYTES) err('media_size', `"${d.file}" passa de 2 MB.`, at); } } else if (!d?.url) err('block', `Bloco "${b.block_id}": informe "url" ou "file".`, at); }
  });
  if (type === 'lesson') { const l = parse(lessonSchema as unknown as z.ZodType<LessonItem>); if (l) blocks(l.blocks, 'blocks', new Set()); return out(l, l?.title ?? String(src['title'] ?? '')); }
  if (type === 'question') {
    const t = src['question_type']; const s = typeof t === 'string' ? (questionSchemas as Record<string, z.ZodType>)[t] : undefined; if (!s) { err('question_type', `Tipo de questão desconhecido: ${String(t)}.`, 'question_type'); return out(null, ''); }
    const q = parse(s as z.ZodType<QuestionItem>); if (q) { const ids = new Set<string>(); blocks(q.statement.blocks, 'statement.blocks', ids); if (q.explanation) blocks(q.explanation.blocks, 'explanation.blocks', ids); answers(q, err); if (!q.answer) add('warning', 'no_answer', 'Questão sem gabarito: não pode ser publicada até alguém informar a resposta.', 'answer'); if (!q.explanation) add('warning', 'no_explanation', 'Questão sem explicação: precisa de uma antes da revisão.', 'explanation'); }
    const st = (src['statement'] as { blocks?: unknown } | undefined)?.blocks; return out(q, cut(firstText(Array.isArray(st) ? st.filter((b) => anyBlock.safeParse(b).success) as AnyBlock[] : [])));
  }
  const g = parse(groupSchemas[type] as unknown as z.ZodType<any>);
  if (g && type === 'activity') { blocks(g.instructions, 'instructions', new Set()); if (!g.lesson_id && !g.curriculum_refs.length) err('no_place', 'Diga a que aula (lesson_id) ou assunto (curriculum_refs) a atividade pertence.', 'lesson_id'); }
  if (g && type === 'learning_path') { const ids = (g as LearningPathItem).stages.map((x) => x.stage_id); if (new Set(ids).size !== ids.length) err('duplicate_id', 'Há etapas com o mesmo stage_id.', 'stages'); const cited = (g as LearningPathItem).stages.flatMap((x) => x.items.map((y) => y.content_id)); if (new Set(cited).size !== cited.length) err('duplicate_id', 'A mesma aula aparece duas vezes na trilha.', 'stages'); const refs = (g as LearningPathItem).stages.map((x) => x.curriculum_ref); if (new Set(refs).size !== refs.length) err('duplicate_ref', 'Cada etapa é um assunto: junte as etapas do mesmo assunto.', 'stages'); for (const x of (g as LearningPathItem).stages) for (const q of x.requires) if (!ids.includes(q) || q === x.stage_id) err('broken_reference', `A etapa "${x.stage_id}" exige "${q}", que não é outra etapa desta trilha.`, 'stages'); }
  return out(g, String(src['title'] ?? ''));
}
/** O gabarito precisa fazer sentido para o tipo de questão. */
function answers(q: QuestionItem, err: (code: string, message: string, field?: string) => void): void {
  const uniq = (l: string[], what: string, field: string) => { if (new Set(l).size !== l.length) err('duplicate_option', `Há ${what} com o mesmo identificador.`, field); };
  const texts = (l: { text: string }[], field: string) => { const t = l.map((x) => plain(x.text).toLocaleLowerCase('pt-BR')); if (new Set(t).size !== t.length) err('repeated_text', 'Há alternativas com o mesmo texto.', field); };
  switch (q.question_type) {
    case 'single_choice': case 'multiple_select': { uniq(q.options.map((o) => o.option_id), 'alternativas', 'options'); texts(q.options, 'options'); for (const c of q.answer?.correct_option_ids ?? []) if (!q.options.some((o) => o.option_id === c)) err('answer_not_found', `O gabarito aponta a alternativa "${c}", que não existe.`, 'answer.correct_option_ids'); uniq(q.answer?.correct_option_ids ?? [], 'respostas', 'answer.correct_option_ids'); break; }
    case 'matching': { uniq(q.left.map((x) => x.item_id), 'itens', 'left'); uniq(q.right.map((x) => x.item_id), 'itens', 'right'); if (!q.answer) break; uniq(q.answer.pairs.map((p) => p.left_id), 'pares', 'answer.pairs'); for (const p of q.answer.pairs) { if (!q.left.some((x) => x.item_id === p.left_id)) err('answer_not_found', `O par cita "${p.left_id}", que não existe na coluna da esquerda.`, 'answer.pairs'); if (!q.right.some((x) => x.item_id === p.right_id)) err('answer_not_found', `O par cita "${p.right_id}", que não existe na coluna da direita.`, 'answer.pairs'); } if (q.left.some((x) => !q.answer!.pairs.some((p) => p.left_id === x.item_id))) err('answer_incomplete', 'Falta o par de algum item da esquerda.', 'answer.pairs'); break; }
    case 'ordering': { const ids = q.items.map((x) => x.item_id); uniq(ids, 'itens', 'items'); if (q.answer && [...q.answer.ordered_ids].sort().join('|') !== [...ids].sort().join('|')) err('answer_incomplete', 'A ordem do gabarito precisa ter exatamente os itens da questão, uma vez cada.', 'answer.ordered_ids'); break; }
    case 'fill_blank': { const t = JSON.stringify(q.statement.blocks); const marks = [...new Set([...t.matchAll(/\{\{([A-Za-z0-9._-]+)\}\}/g)].map((m) => m[1]!))]; if (!marks.length) err('no_blank', 'O enunciado não tem nenhuma lacuna marcada com {{id}}.', 'statement'); if (q.answer) { const a = q.answer.blanks.map((x) => x.blank_id); uniq(a, 'lacunas', 'answer.blanks'); if ([...a].sort().join('|') !== [...marks].sort().join('|')) err('answer_incomplete', 'As lacunas do gabarito não são as mesmas do enunciado.', 'answer.blanks'); } break; }
    default:
  }
}
