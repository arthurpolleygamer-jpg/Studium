/**
 * O que a importação faria, item por item, comparando o pacote com o que já existe. Só lê. A tela mostra isto e a importação executa isto:
 * a prévia e a execução usam a MESMA conta.
 */
import { isDeepStrictEqual } from 'node:util';
import type { Scene } from '../../../shared/scene';
import type { Db } from '../../db/connection';
import { snapshot, type EntityType, type LessonBlock } from '../cms/data';
import { validateExamData, validateLessonData, validateQuestionData, type Problem as FieldProblem } from '../cms/validate';
import { compareVersions, type CheckedPackage, type PackItem } from './check';
import { activityDraft, examDraft, lessonDraft, questionDraft, unsupportedQuestion, type DraftBlock, type ExamDraft, type LessonDraft, type QuestionDraft } from './convert';
import type { ActivityItem, AssessmentItem, LearningPathItem, LessonItem, QuestionItem } from './schema';

/**
 * new: ainda não existe aqui · unchanged: igual ao último importado · update: mudou, com versão maior · draft: o rascunho anterior ainda está intocado e pode ser trocado
 * same_version: mudou sem subir a versão · older: versão menor que a importada · edited: alguém editou no STUDIUM depois da importação
 * path: trilha, aplicada à parte, depois que as aulas estão no ar
 * in_progress: há revisão em andamento · unsupported: válido, mas o app ainda não usa · invalid: tem erro
 */
export type State = 'new' | 'unchanged' | 'update' | 'draft' | 'same_version' | 'older' | 'edited' | 'in_progress' | 'unsupported' | 'invalid' | 'path';
/** Em que o conteúdo do pacote se transforma no CMS. Trilha não vira rascunho: é um plano sobre lições publicadas. */
export const ENTITY: Partial<Record<PackItem['type'], EntityType>> = { lesson: 'lesson', question: 'question', activity: 'lesson', assessment: 'exam' };
/** Estados que a pessoa pode marcar para importar; os de baixo não vêm marcados porque trocam algo que pode ser mais novo ou melhor. */
export const SELECTABLE: readonly State[] = ['new', 'update', 'draft', 'same_version', 'older', 'edited']; export const SUGGESTED: readonly State[] = ['new', 'update', 'draft'];
export interface TopicRef { ref: string; name: string; topicId: number | null; topic: string | null; how: 'chosen' | 'catalog' | null; suggested: { id: number; name: string } | null; uses: number }
export interface PlanItem {
  contentId: string; type: PackItem['type']; title: string; file: string; version: string; previousVersion: string | null; state: State; reason: string; valid: boolean;
  entityId: number | null; revisionId: number | null; revisionStatus: string | null; lessonContentId: string | null; /** a aula desta questão já existe no STUDIUM ou tem rascunho aberto */ lessonKnown: boolean; /** o que precisa entrar junto: identificadores deste pacote que ainda não existem aqui */ needs: string[];
  topicRef: string | null; topicId: number | null; draft: LessonDraft | QuestionDraft | ExamDraft | null; /** o que falta para poder ir à revisão; não impede importar */ pending: string[]; /** como está hoje no STUDIUM, quando muda */ current: unknown; /** o que mudou entre o que está aqui e o pacote, só por nome do campo/bloco, nunca o valor (gabarito e respostas não aparecem); null quando não há com o que comparar */ changes: string[] | null; hash: string;
}
export interface Plan { items: PlanItem[]; topics: TopicRef[]; /** conteúdos que este pacote já trouxe antes e não vieram agora: nada acontece com eles */ absent: { contentId: string; title: string; entityId: number | null }[]; blockers: string[]; warnings: string[]; lastVersion: string | null }

interface Stored { content_id: string; entity_type: EntityType; entity_id: number | null; revision_id: number | null; content_version: string; hash: string; data: string; status: string | null; revision_data: string | null }
const same = (a: unknown, b: unknown) => isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));
const noLesson = (d: Record<string, unknown>) => { const { lessonId: _l, topicId: _t, sharedQuestionIds: q, ...rest } = d; return Array.isArray(q) && q.length ? { ...rest, sharedQuestionIds: q } : rest; };
/** Mesmo rascunho, sem contar a aula e o assunto (que o sistema preenche no caminho). */
export const sameDraft = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => same(noLesson(a), noLesson(b));
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function resolveTopics(db: Db, packageRef: number | null, c: CheckedPackage): Map<string, TopicRef> {
  const all = db.prepare("SELECT t.id, t.name, t.slug, s.slug sslug, s.name sname FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE t.status <> 'archived'").all() as { id: number; name: string; slug: string; sslug: string; sname: string }[]; const byPath = new Map(all.map((t) => [`${t.sslug}/${t.slug}`, t])); const byId = new Map(all.map((t) => [t.id, t]));
  const chosen = new Map((packageRef === null ? [] : db.prepare('SELECT ref, topic_id t FROM package_topic_map WHERE package_ref = ?').all(packageRef) as { ref: string; t: number }[]).map((r) => [r.ref, r.t])); const nodes = new Map(c.nodes.map((n) => [n.nodeId, n])); const out = new Map<string, TopicRef>();
  const cited = c.items.filter((i) => i.valid).flatMap((i) => i.type === 'lesson' || i.type === 'activity' ? [(i.data as LessonItem).curriculum_refs[0]] : i.type === 'learning_path' ? (i.data as LearningPathItem).stages.map((x) => x.curriculum_ref) : []);
  for (const ref of cited) { if (!ref) continue; const seen = out.get(ref); if (seen) { seen.uses++; continue; }
    const n = nodes.get(ref); const name = n?.name ?? ref; const pick = byId.get(chosen.get(ref) ?? -1); const cat = byPath.get(n?.ref ?? ref); const t = pick ?? cat; const near = t ? [] : all.filter((x) => norm(x.name) === norm(name));
    out.set(ref, { ref, name, topicId: t?.id ?? null, topic: t ? `${t.sname} › ${t.name}` : null, how: pick ? 'chosen' : cat ? 'catalog' : null, suggested: near.length === 1 ? { id: near[0]!.id, name: `${near[0]!.sname} › ${near[0]!.name}` } : null, uses: 1 }); }
  return out;
}
/** A casa de cada questão: o campo lesson_id, a aula que a cita num bloco question_reference ou, sem nenhuma delas, a atividade que a usa. */
export function lessonsOfQuestions(c: CheckedPackage): Map<string, string> {
  const m = new Map<string, string>(); for (const i of c.items) if (i.type === 'question' && i.valid && (i.data as QuestionItem).lesson_id) m.set(i.contentId, (i.data as QuestionItem).lesson_id!);
  for (const i of c.items) if (i.type === 'lesson' && i.valid) for (const b of (i.data as LessonItem).blocks) { const q = b.type === 'question_reference' ? (b.data as { question_id?: string } | undefined)?.question_id : undefined; if (q && !m.has(q)) m.set(q, i.contentId); }
  for (const i of c.items) if (i.type === 'activity' && i.valid) for (const q of (i.data as ActivityItem).question_ids) if (!m.has(q)) m.set(q, i.contentId); return m;
}
function dependencies(db: Db, c: CheckedPackage): string[] {
  return (c.manifest?.dependencies ?? []).flatMap((d) => { const have = (db.prepare("SELECT i.package_version v FROM package_imports i JOIN content_packages p ON p.id = i.package_ref WHERE p.package_id = ? AND i.status = 'imported'").all(d.package_id) as { v: string }[]).map((x) => x.v); const want = d.version.replace(/^(>=|\^)/, ''); const op = d.version.startsWith('>=') ? '>=' : d.version.startsWith('^') ? '^' : '=';
    const ok = have.some((v) => (op === '=' ? v === want : compareVersions(v, want) >= 0 && (op === '>=' || v.split('.')[0] === want.split('.')[0]))); return ok ? [] : [`Depende do pacote "${d.package_id}" (${d.version}), que ${have.length ? `só foi importado na versão ${have.sort(compareVersions).pop()}` : 'ainda não foi importado'}.`]; });
}

export function buildPlan(db: Db, packageRef: number | null, c: CheckedPackage): Plan {
  const topics = resolveTopics(db, packageRef, c); const homes = lessonsOfQuestions(c);
  const stored = new Map((packageRef === null ? [] : db.prepare('SELECT p.*, r.status, r.data revision_data FROM package_items p LEFT JOIN cms_revisions r ON r.id = p.revision_id WHERE p.package_ref = ?').all(packageRef) as unknown as Stored[]).map((s) => [s.content_id, s])); const present = new Map(c.items.map((i) => [i.contentId, i])); const titles = new Map(c.items.map((i) => [i.contentId, i.title])); const refOf = (i: PackItem | undefined): string | null => { if (!i?.valid) return null; const own = (i.data as LessonItem).curriculum_refs?.[0]; return own ?? (i.type === 'activity' ? refOf(present.get((i.data as ActivityItem).lesson_id ?? '')) : null); };
  const liveTopic = db.prepare('SELECT topic_id t FROM lessons WHERE id = ?');
  const open = db.prepare("SELECT id, status FROM cms_revisions WHERE entity_type = ? AND entity_id = ? AND status IN ('draft', 'in_review', 'approved')"); const alive = (s: Stored | undefined) => s !== undefined && (s.entity_id !== null || ['draft', 'in_review', 'approved'].includes(s.status ?? ''));
  const items = c.items.map((i): PlanItem => {
    const s = stored.get(i.contentId); const home = i.type === 'question' ? homes.get(i.contentId) ?? null : null; const base: PlanItem = { contentId: i.contentId, type: i.type, title: i.title, file: i.file, version: i.version, previousVersion: s?.content_version ?? null, state: 'invalid', reason: '', valid: i.valid, entityId: s?.entity_id ?? null, revisionId: s?.revision_id ?? null, revisionStatus: s?.status ?? null, lessonContentId: home, lessonKnown: home !== null && stored.get(home)?.entity_type === 'lesson' && alive(stored.get(home)), needs: [], topicRef: null, topicId: null, draft: null, pending: [], current: null, changes: null, hash: i.hash };
    if (!i.valid) return { ...base, reason: 'Tem erro: corrija no arquivo e envie o pacote de novo.' };
    if (i.type === 'learning_path') return { ...base, state: 'path', reason: 'Aplique no quadro Trilhas, depois que as aulas estiverem publicadas.' };
    if (s && s.entity_type !== ENTITY[i.type]) return { ...base, reason: 'Este identificador já foi usado por outro tipo de conteúdo deste pacote.' };
    const known = (id: string) => alive(stored.get(id)); if (home !== null && !base.lessonKnown) base.needs.push(home);
    if (i.type === 'question') { const no = unsupportedQuestion(i.data as QuestionItem); if (no) return { ...base, state: 'unsupported', reason: no }; base.draft = questionDraft(i.data as QuestionItem, c.manifest!.name); }
    else if (i.type === 'assessment') { base.draft = examDraft(i.data as AssessmentItem); base.needs.push(...base.draft.questionRefs.filter((q) => !known(q))); }
    else {
      const ref = refOf(i); base.topicRef = ref; base.topicId = ref === null ? null : topics.get(ref)?.topicId ?? null; base.draft = i.type === 'lesson' ? lessonDraft(i.data as LessonItem, titles) : activityDraft(i.data as ActivityItem, titles);
      if (i.type === 'activity') { const l = (i.data as ActivityItem).lesson_id; base.needs.push(...[...(l ? [l] : []), ...base.draft.questionRefs!].filter((q) => !known(q))); const from = base.topicId === null && l ? stored.get(l)?.entity_id : null; if (from) base.topicId = (liveTopic.get(from) as { t: number } | undefined)?.t ?? null; }
    }
    base.pending = pendencies(i, base.draft); if (i.type === 'question' && home === null) base.pending.unshift('Nenhuma aula do pacote usa esta questão: escolha a aula no rascunho.');
    if (!s || !alive(s)) return { ...base, state: 'new', reason: s ? 'O rascunho anterior foi descartado.' : '' };
    const other = s.entity_id === null ? undefined : (open.get(s.entity_type, s.entity_id) as { id: number; status: string } | undefined); const mine = ['draft', 'in_review', 'approved'].includes(s.status ?? '') ? { id: s.revision_id!, status: s.status! } : undefined; const busy = other ?? mine;
    if (s.status === 'discarded' && s.entity_id !== null && !open.get(s.entity_type, s.entity_id)) { // a proposta de atualização foi recusada: o que está no ar é outra coisa
      base.current = snapshot(db, s.entity_type, s.entity_id); return s.hash === i.hash ? { ...base, state: 'same_version', reason: 'Esta mesma mudança já foi proposta e descartada.' } : { ...base, state: 'edited', reason: 'A última mudança proposta por este pacote foi descartada. Compare antes de propor de novo.' };
    }
    if (s.hash === i.hash) return { ...base, state: 'unchanged', reason: busy ? 'Igual ao que já foi importado; o rascunho está em andamento.' : 'Igual ao que já foi importado.' };
    base.current = s.entity_id === null ? JSON.parse(s.revision_data ?? 'null') : snapshot(db, s.entity_type, s.entity_id);
    if (busy) { const untouched = mine !== undefined && busy.id === mine.id && busy.status === 'draft' && same(noLesson(JSON.parse(s.revision_data!)), noLesson(JSON.parse(s.data))); if (!untouched) return { ...base, revisionId: busy.id, state: 'in_progress', reason: `Há um rascunho em andamento (#${busy.id}). Termine ou descarte antes de trazer a versão nova.` }; }
    const cmp = compareVersions(i.version, s.content_version); if (cmp < 0) return { ...base, state: 'older', reason: `O STUDIUM já recebeu a versão ${s.content_version}, mais nova que esta (${i.version}).` };
    if (!busy && !same(noLesson(base.current as Record<string, unknown>), noLesson(JSON.parse(s.data)))) return { ...base, state: 'edited', reason: 'Alguém editou este conteúdo no STUDIUM depois da última importação. Importar propõe trocar a edição pela versão do pacote.' };
    if (cmp === 0) return { ...base, state: 'same_version', reason: 'O conteúdo mudou, mas a versão é a mesma. Confira se é a mudança esperada.' };
    return busy ? { ...base, state: 'draft', reason: 'O rascunho anterior ainda não foi mexido: será trocado por esta versão.' } : { ...base, state: 'update', reason: 'Será proposta uma nova versão. Quem já estudou mantém o histórico.' };
  });
  const old = new Map<number, CheckedPackage | null>(); for (const i of items) if (i.current !== null && i.draft !== null) i.changes = diffDraft(i.type, i.current as Record<string, unknown>, i.draft as unknown as Record<string, unknown>, previousDraft(db, stored.get(i.contentId), old));
  const by = new Map(items.map((i) => [i.contentId, i])); // questão citada que não existe em lugar nenhum
  const warnings: string[] = []; for (const i of c.items) if (i.type === 'lesson' && i.valid) for (const b of (i.data as LessonItem).blocks) if (b.type === 'question_reference') { const q = (b.data as { question_id: string }).question_id; const target = present.get(q); if (target ? target.type !== 'question' : !stored.has(q)) { const p = by.get(i.contentId)!; p.state = 'invalid'; p.valid = false; p.reason = `A aula cita a questão "${q}", que não está no pacote nem foi importada antes.`; } }
  for (const i of items) if (i.lessonContentId !== null && !by.has(i.lessonContentId) && !i.lessonKnown) { i.state = 'invalid'; i.valid = false; i.reason = `A questão pertence à aula "${i.lessonContentId}", que não está no pacote nem foi importada antes.`; }
  for (const c0 of c.items) { // atividade, avaliação e trilha só entram se tudo o que citam existe e serve
    if (!c0.valid || !['activity', 'assessment', 'learning_path'].includes(c0.type)) continue; const p = by.get(c0.contentId)!; const fail = (m: string) => { p.state = 'invalid'; p.valid = false; p.reason = m; };
    if (c0.type === 'learning_path') { for (const x of (c0.data as LearningPathItem).stages.flatMap((y) => y.items)) { const t = by.get(x.content_id); const okType = t ? t.type === 'lesson' || t.type === 'activity' : stored.get(x.content_id)?.entity_type === 'lesson'; if (!okType) fail(`A trilha cita "${x.content_id}", que não é uma aula nem uma atividade deste pacote.`); else if (t && (t.state === 'invalid' || t.state === 'unsupported')) fail(`A trilha cita "${t.title}", que não pode ser usada: ${t.reason}`); } continue; }
    const g = c0.data as ActivityItem | AssessmentItem; const l = (g as ActivityItem).lesson_id; if (l && !(by.get(l)?.type === 'lesson' || stored.get(l)?.entity_type === 'lesson')) fail(`A atividade pertence à aula "${l}", que não está no pacote nem foi importada antes.`);
    for (const q of g.question_ids) { const t = by.get(q); if (t ? t.type !== 'question' : stored.get(q)?.entity_type !== 'question') fail(`Cita a questão "${q}", que não está no pacote nem foi importada antes.`); else if (t && (t.state === 'invalid' || t.state === 'unsupported')) fail(`Cita a questão "${t.title}", que não pode ser usada: ${t.reason}`); else if (c0.type === 'assessment' && ((t?.draft as QuestionDraft | null)?.interaction?.format ?? (t ? null : (JSON.parse(stored.get(q)!.data) as { interaction?: { format: string } }).interaction?.format)) === 'open_text') fail(`"${t?.title ?? q}" é discursiva: não há quem corrija numa prova com nota automática. Use-a numa atividade.`); }
  }
  const last = packageRef === null ? null : (db.prepare("SELECT package_version v FROM package_imports WHERE package_ref = ? AND status = 'imported' ORDER BY id DESC").all(packageRef) as { v: string }[]).map((x) => x.v).sort(compareVersions).pop() ?? null;
  if (last && compareVersions(c.manifest!.package_version, last) < 0) warnings.push(`Versão do pacote mais antiga que a já importada: instalada ${last}, recebida ${c.manifest!.package_version}. Isto é só um aviso e não bloqueia a importação: a versão global do pacote não substitui a comparação de cada item, que usa a versão do próprio conteúdo (content_version) e aparece na situação de cada item abaixo.`);
  return { items, topics: [...topics.values()], warnings, lastVersion: last, blockers: dependencies(db, c), absent: [...stored.values()].filter((s) => !present.has(s.content_id) && alive(s)).map((s) => { const d = JSON.parse(s.data) as { title?: string; prompt?: string }; return { contentId: s.content_id, title: (d.title ?? d.prompt ?? '').slice(0, 80), entityId: s.entity_id }; }) };
}
/** Mais que isto na lista vira "… e mais N": o diff é um resumo, nunca um despejo. */
export const MAX_CHANGES = 12;
type Rec = Record<string, unknown>;
/**
 * O que mudou entre o conteúdo de hoje e o rascunho do pacote, só pelo nome. Determinístico, só lê, sem IA.
 * Gabarito, alternativas e resposta aparecem como "mudou", nunca com o valor.
 * O que no STUDIUM é número (imagem, áudio, questões ligadas) e no pacote é caminho ou identificador não se compara direto:
 * compara-se o rascunho novo com o rascunho que o pacote trouxe na última importação (`prev`). Sem `prev`, o item é marcado
 * "não comparável" em vez de aparecer como igual.
 */
export function diffDraft(type: PackItem['type'], cur: Rec, next: Rec, prev: Rec | null = null): string[] {
  const out: string[] = []; const differ = (k: string) => !same(cur[k], next[k]); const mark = (k: string, label: string) => { if (differ(k)) out.push(label); };
  const cap = (l: string[]) => (l.length > MAX_CHANGES ? [...l.slice(0, MAX_CHANGES), `… e mais ${l.length - MAX_CHANGES} mudanças`] : l);
  const refs = (label: string, now: unknown, was: unknown, live: unknown) => { // lista de identificadores do pacote; no STUDIUM só há números, então só a quantidade se compara
    const b = (Array.isArray(now) ? now : []) as string[]; const a = Array.isArray(was) ? (was as string[]) : null; const n = Array.isArray(live) ? live.length : 0;
    if (n !== b.length) out.push(`${label}: ${n} → ${b.length}`);
    if (a === null) { if (n === b.length && b.length) out.push(`${label}: não foi possível comparar a lista`); return; }
    const add = b.filter((x) => !a.includes(x)).length; const del = a.filter((x) => !b.includes(x)).length;
    if (add) out.push(`${label}: ${add} adicionada${add > 1 ? 's' : ''} ao pacote`); if (del) out.push(`${label}: ${del} removida${del > 1 ? 's' : ''} do pacote`); if (!add && !del && !same(a, b)) out.push(`${label}: ordem mudou`);
  };
  if (type === 'question') {
    for (const [k, l] of [['prompt', 'Enunciado'], ['explanation', 'Explicação'], ['difficulty', 'Dificuldade'], ['source', 'Fonte'], ['origin', 'Origem'], ['year', 'Ano']] as const) mark(k, l);
    const a = (cur['options'] ?? []) as string[]; const b = (next['options'] ?? []) as string[]; if (a.length !== b.length) out.push(`Alternativas: ${a.length} → ${b.length}`); else if (differ('options')) out.push('Alternativas (mudou o texto)');
    const x = cur['correct'] ?? null; const y = next['correct'] ?? null; if (!same(x, y) && !(x === -1 && y === null)) out.push('Gabarito (mudou)');
    const ia = cur['interaction'] as Rec | undefined; const ib = next['interaction'] as Rec | undefined; if (ia?.['format'] !== ib?.['format']) out.push('Formato de resposta mudou'); else if (differ('interaction')) out.push('Resposta (conteúdo mudou)');
    const img = next['image'] as { path: string; alt: string } | null; const was = (prev?.['image'] ?? null) as { path: string; alt: string } | null; const has = cur['mediaId'] !== null && cur['mediaId'] !== undefined;
    if (!has && img) out.push('Imagem: adicionada'); else if (has && !img) out.push('Imagem: removida'); else if (img && prev === null) out.push('Imagem: não foi possível comparar');
    else if (img && was) { if (img.path !== was.path) out.push('Imagem: arquivo trocado'); if (img.alt !== was.alt) out.push('Imagem: texto alternativo mudou'); } else if (img && !was) out.push('Imagem: adicionada');
    return cap(out);
  }
  if (type === 'assessment') { for (const [k, l] of [['title', 'Título'], ['description', 'Descrição'], ['durationMinutes', 'Duração']] as const) mark(k, l); refs('Questões da prova', next['questionRefs'], prev?.['questionRefs'], cur['questionIds']); return cap(out); }
  for (const [k, l] of [['title', 'Título'], ['summary', 'Descrição'], ['xpReward', 'XP']] as const) mark(k, l);
  if (type === 'activity') { refs('Questões da atividade', next['questionRefs'], prev?.['questionRefs'], cur['sharedQuestionIds']); if (prev && (prev['after'] ?? null) !== (next['after'] ?? null)) out.push('Aula de origem mudou'); }
  type B = { kind: string; body: string; image?: string; alt?: string; title?: string; audio?: string | null; scene?: unknown; mediaId?: number | null };
  const a = (cur['blocks'] ?? []) as B[]; const b = (next['blocks'] ?? []) as B[]; const p = (prev?.['blocks'] ?? null) as B[] | null; const NAME: Record<string, string> = { text: 'texto', example: 'exemplo', callout: 'destaque', image: 'imagem', audio: 'áudio', animation: 'animação' };
  if (a.length !== b.length) out.push(`Blocos: ${a.length} → ${b.length}`);
  for (let k = 0; k < Math.min(a.length, b.length); k++) {
    const n = NAME[b[k]!.kind] ?? b[k]!.kind; const at = `Bloco ${k + 1} (${n})`;
    if (a[k]!.kind !== b[k]!.kind) { out.push(`Bloco ${k + 1}: tipo mudou (${NAME[a[k]!.kind] ?? a[k]!.kind} → ${n})`); continue; }
    if (a[k]!.body !== b[k]!.body) out.push(`${at}: ${b[k]!.kind === 'text' || b[k]!.kind === 'example' || b[k]!.kind === 'callout' ? 'texto' : 'legenda/texto'} mudou`);
    if (b[k]!.kind === 'text' || b[k]!.kind === 'example' || b[k]!.kind === 'callout') continue;
    const was = p && p[k]?.kind === b[k]!.kind ? p[k]! : null; // o mesmo bloco na última importação do pacote
    if (!was) { out.push(`${at}: não foi possível comparar a mídia`); continue; }
    if (b[k]!.kind === 'image') { if (b[k]!.image !== was.image) out.push(`${at}: arquivo trocado`); if (b[k]!.alt !== was.alt) out.push(`${at}: texto alternativo mudou`); }
    else if (b[k]!.kind === 'audio') { if (b[k]!.title !== was.title) out.push(`${at}: título mudou`); if ((b[k]!.audio ?? null) !== (was.audio ?? null)) out.push(`${at}: gravação mudou`); }
    else if (!same(b[k]!.scene, was.scene)) out.push(`${at}: roteiro mudou`);
  }
  return cap(out);
}
/**
 * O rascunho que o pacote trouxe na última importação do item, refeito com os mesmos conversores a partir do arquivo guardado
 * (o `data` do item já tem números de mídia, não caminhos). Nulo quando não dá para refazer: o diff então avisa "não foi possível comparar".
 */
function previousDraft(db: Db, s: Stored | undefined, cache: Map<number, CheckedPackage | null>): Rec | null {
  const importId = (s as (Stored & { import_id?: number | null }) | undefined)?.import_id; if (!s || !importId) return null;
  if (!cache.has(importId)) { try { const r = db.prepare('SELECT checked FROM package_imports WHERE id = ?').get(importId) as { checked: string } | undefined; cache.set(importId, r ? (JSON.parse(r.checked) as CheckedPackage) : null); } catch { cache.set(importId, null); } }
  const old = cache.get(importId); const item = old?.items.find((x) => x.contentId === s.content_id); if (!old || !item || !item.valid) return null;
  try { const titles = new Map(old.items.map((x) => [x.contentId, x.title])); return (item.type === 'lesson' ? lessonDraft(item.data as LessonItem, titles) : item.type === 'activity' ? activityDraft(item.data as ActivityItem, titles) : item.type === 'assessment' ? examDraft(item.data as AssessmentItem) : item.type === 'question' ? questionDraft(item.data as QuestionItem, old.manifest?.name ?? '') : null) as unknown as Rec | null; } catch { return null; }
}
/** Roda as regras de publicação do CMS sobre o rascunho, com o que ainda não existe (aula, imagem, banco) preenchido só para a conta. */
function pendencies(i: PackItem, d: LessonDraft | QuestionDraft | ExamDraft): string[] {
  const NAMES: Record<string, string> = { prompt: 'Enunciado', explanation: 'Explicação', options: 'Alternativas', correct: 'Gabarito', blocks: 'Blocos', title: 'Título', summary: 'Descrição', description: 'Descrição', bankId: 'Banco de origem', year: 'Ano', interaction: 'Resposta' }; const noKey = i.type === 'question' && !(i.data as QuestionItem).answer;
  const say = (p: FieldProblem[]) => [...new Set([...(noKey ? ['Falta o gabarito.'] : []), ...p.flatMap((x) => { const f = x.field.split('.')[0]!; const n = NAMES[f]; return noKey && (f === 'correct' || f === 'interaction') ? [] : n === 'Gabarito' ? ['Falta o gabarito.'] : [`${n ? `${n}: ` : ''}${x.message}`]; })])];
  if (i.type === 'assessment') { const e = d as ExamDraft; const r = validateExamData({ title: e.title, description: e.description, durationMinutes: e.durationMinutes, questionIds: e.questionRefs.map((_, k) => k + 1) }); return r.ok ? [] : say(r.problems); }
  if (i.type !== 'question') { const l = d as LessonDraft; const r = validateLessonData({ topicId: 1, title: l.title, summary: l.summary, xpReward: l.xpReward, blocks: l.blocks.map((b) => blockData(b, () => 1, () => 1)), ...(l.role ? { role: l.role } : {}) }); return r.ok ? [] : say(r.problems); }
  const q = d as QuestionDraft; const r = validateQuestionData({ lessonId: 1, prompt: q.prompt, explanation: q.explanation, options: q.options, correct: q.correct, ...(q.interaction ? { interaction: q.interaction } : {}), difficulty: q.difficulty, source: q.source, origin: q.origin, year: q.year, bankId: null, referenceIds: [], mediaId: q.image ? 1 : null }); return r.ok ? [] : say(r.problems);
}
/** Bloco do rascunho → bloco do CMS, trocando caminhos do pacote pelos números de onde os arquivos foram guardados. */
export function blockData(b: DraftBlock, image: (path: string, alt: string) => number, audio: (path: string, title: string) => number): LessonBlock {
  const base = { kind: b.kind, body: b.body, mediaId: null }; if (b.kind === 'image') return { ...base, mediaId: image(b.image!, b.alt!) }; if (b.kind === 'audio') return { ...base, data: { title: b.title!, audioId: b.audio ? audio(b.audio, b.title!) : null } };
  if (b.kind === 'animation') return { ...base, data: { ...b.scene!, steps: b.scene!.steps.map((s, k) => { const { audio: a, ...rest } = s; return a === undefined ? rest : { ...rest, audio: audio(a, `${b.scene!.title}, etapa ${k + 1}`) }; }) } as Scene }; return base;
}
