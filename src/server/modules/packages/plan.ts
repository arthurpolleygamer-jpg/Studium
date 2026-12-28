/**
 * O que a importação faria, item por item, comparando o pacote com o que já existe. Só lê. A tela mostra isto e a importação executa isto:
 * a prévia e a execução usam a MESMA conta.
 */
import { isDeepStrictEqual } from 'node:util';
import type { Db } from '../../db/connection';
import { snapshot } from '../cms/data';
import { validateLessonData, validateQuestionData, type Problem as FieldProblem } from '../cms/validate';
import { compareVersions, type CheckedPackage, type PackItem } from './check';
import { lessonDraft, questionDraft, unsupportedQuestion, type LessonDraft, type QuestionDraft } from './convert';
import type { LessonItem, QuestionItem, SingleChoice } from './schema';

/**
 * new: ainda não existe aqui · unchanged: igual ao último importado · update: mudou, com versão maior · draft: o rascunho anterior ainda está intocado e pode ser trocado
 * same_version: mudou sem subir a versão · older: versão menor que a importada · edited: alguém editou no STUDIUM depois da importação
 * in_progress: há revisão em andamento · unsupported: válido, mas o app ainda não usa · invalid: tem erro
 */
export type State = 'new' | 'unchanged' | 'update' | 'draft' | 'same_version' | 'older' | 'edited' | 'in_progress' | 'unsupported' | 'invalid';
/** Estados que a pessoa pode marcar para importar; os de baixo não vêm marcados porque trocam algo que pode ser mais novo ou melhor. */
export const SELECTABLE: readonly State[] = ['new', 'update', 'draft', 'same_version', 'older', 'edited']; export const SUGGESTED: readonly State[] = ['new', 'update', 'draft'];
export interface TopicRef { ref: string; name: string; topicId: number | null; topic: string | null; how: 'chosen' | 'catalog' | null; suggested: { id: number; name: string } | null; uses: number }
export interface PlanItem {
  contentId: string; type: PackItem['type']; title: string; file: string; version: string; previousVersion: string | null; state: State; reason: string; valid: boolean;
  entityId: number | null; revisionId: number | null; revisionStatus: string | null; lessonContentId: string | null; /** a aula desta questão já existe no STUDIUM ou tem rascunho aberto */ lessonKnown: boolean;
  topicRef: string | null; topicId: number | null; draft: LessonDraft | QuestionDraft | null; /** o que falta para poder ir à revisão; não impede importar */ pending: string[]; /** como está hoje no STUDIUM, quando muda */ current: unknown; hash: string;
}
export interface Plan { items: PlanItem[]; topics: TopicRef[]; /** conteúdos que este pacote já trouxe antes e não vieram agora: nada acontece com eles */ absent: { contentId: string; title: string; entityId: number | null }[]; blockers: string[]; warnings: string[]; lastVersion: string | null }

interface Stored { content_id: string; entity_type: 'lesson' | 'question'; entity_id: number | null; revision_id: number | null; content_version: string; hash: string; data: string; status: string | null; revision_data: string | null }
const same = (a: unknown, b: unknown) => isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));
const noLesson = (d: Record<string, unknown>) => { const { lessonId: _l, topicId: _t, ...rest } = d; return rest; };
/** Mesmo rascunho, sem contar a aula e o assunto (que o sistema preenche no caminho). */
export const sameDraft = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => same(noLesson(a), noLesson(b));
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function resolveTopics(db: Db, packageRef: number | null, c: CheckedPackage): Map<string, TopicRef> {
  const all = db.prepare("SELECT t.id, t.name, t.slug, s.slug sslug, s.name sname FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE t.status <> 'archived'").all() as { id: number; name: string; slug: string; sslug: string; sname: string }[]; const byPath = new Map(all.map((t) => [`${t.sslug}/${t.slug}`, t])); const byId = new Map(all.map((t) => [t.id, t]));
  const chosen = new Map((packageRef === null ? [] : db.prepare('SELECT ref, topic_id t FROM package_topic_map WHERE package_ref = ?').all(packageRef) as { ref: string; t: number }[]).map((r) => [r.ref, r.t])); const nodes = new Map(c.nodes.map((n) => [n.nodeId, n])); const out = new Map<string, TopicRef>();
  for (const i of c.items) { if (i.type !== 'lesson' || !i.valid) continue; const ref = (i.data as LessonItem).curriculum_refs[0]; if (!ref) continue; const seen = out.get(ref); if (seen) { seen.uses++; continue; }
    const n = nodes.get(ref); const name = n?.name ?? ref; const pick = byId.get(chosen.get(ref) ?? -1); const cat = byPath.get(n?.ref ?? ref); const t = pick ?? cat; const near = t ? [] : all.filter((x) => norm(x.name) === norm(name));
    out.set(ref, { ref, name, topicId: t?.id ?? null, topic: t ? `${t.sname} › ${t.name}` : null, how: pick ? 'chosen' : cat ? 'catalog' : null, suggested: near.length === 1 ? { id: near[0]!.id, name: `${near[0]!.sname} › ${near[0]!.name}` } : null, uses: 1 }); }
  return out;
}
/** A aula de cada questão: o campo lesson_id, ou a aula que a cita num bloco question_reference. */
function lessonsOfQuestions(c: CheckedPackage): Map<string, string> {
  const m = new Map<string, string>(); for (const i of c.items) if (i.type === 'question' && i.valid && (i.data as QuestionItem).lesson_id) m.set(i.contentId, (i.data as QuestionItem).lesson_id!);
  for (const i of c.items) if (i.type === 'lesson' && i.valid) for (const b of (i.data as LessonItem).blocks) { const q = b.type === 'question_reference' ? (b.data as { question_id?: string } | undefined)?.question_id : undefined; if (q && !m.has(q)) m.set(q, i.contentId); } return m;
}
function dependencies(db: Db, c: CheckedPackage): string[] {
  return (c.manifest?.dependencies ?? []).flatMap((d) => { const have = (db.prepare("SELECT i.package_version v FROM package_imports i JOIN content_packages p ON p.id = i.package_ref WHERE p.package_id = ? AND i.status = 'imported'").all(d.package_id) as { v: string }[]).map((x) => x.v); const want = d.version.replace(/^(>=|\^)/, ''); const op = d.version.startsWith('>=') ? '>=' : d.version.startsWith('^') ? '^' : '=';
    const ok = have.some((v) => (op === '=' ? v === want : compareVersions(v, want) >= 0 && (op === '>=' || v.split('.')[0] === want.split('.')[0]))); return ok ? [] : [`Depende do pacote "${d.package_id}" (${d.version}), que ${have.length ? `só foi importado na versão ${have.sort(compareVersions).pop()}` : 'ainda não foi importado'}.`]; });
}

export function buildPlan(db: Db, packageRef: number | null, c: CheckedPackage): Plan {
  const topics = resolveTopics(db, packageRef, c); const homes = lessonsOfQuestions(c);
  const stored = new Map((packageRef === null ? [] : db.prepare('SELECT p.*, r.status, r.data revision_data FROM package_items p LEFT JOIN cms_revisions r ON r.id = p.revision_id WHERE p.package_ref = ?').all(packageRef) as unknown as Stored[]).map((s) => [s.content_id, s])); const present = new Map(c.items.map((i) => [i.contentId, i]));
  const open = db.prepare("SELECT id, status FROM cms_revisions WHERE entity_type = ? AND entity_id = ? AND status IN ('draft', 'in_review', 'approved')"); const alive = (s: Stored | undefined) => s !== undefined && (s.entity_id !== null || ['draft', 'in_review', 'approved'].includes(s.status ?? ''));
  const items = c.items.map((i): PlanItem => {
    const s = stored.get(i.contentId); const home = i.type === 'question' ? homes.get(i.contentId) ?? null : null; const base: PlanItem = { contentId: i.contentId, type: i.type, title: i.title, file: i.file, version: i.version, previousVersion: s?.content_version ?? null, state: 'invalid', reason: '', valid: i.valid, entityId: s?.entity_id ?? null, revisionId: s?.revision_id ?? null, revisionStatus: s?.status ?? null, lessonContentId: home, lessonKnown: home !== null && stored.get(home)?.entity_type === 'lesson' && alive(stored.get(home)), topicRef: null, topicId: null, draft: null, pending: [], current: null, hash: i.hash };
    if (!i.valid) return { ...base, reason: 'Tem erro: corrija no arquivo e envie o pacote de novo.' };
    if (i.type !== 'lesson' && i.type !== 'question') return { ...base, state: 'unsupported', reason: `${{ activity: 'Atividades', assessment: 'Avaliações', learning_path: 'Trilhas' }[i.type]} ainda não são importadas. O conteúdo fica guardado no pacote.` };
    if (s && s.entity_type !== i.type) return { ...base, reason: `Este identificador já foi usado por ${s.entity_type === 'lesson' ? 'uma aula' : 'uma questão'} deste pacote.` };
    if (i.type === 'question') { const no = unsupportedQuestion(i.data as QuestionItem); if (no) return { ...base, state: 'unsupported', reason: no }; }
    if (i.type === 'lesson') { const ref = (i.data as LessonItem).curriculum_refs[0] ?? null; base.topicRef = ref; base.topicId = ref === null ? null : topics.get(ref)?.topicId ?? null; base.draft = lessonDraft(i.data as LessonItem); } else base.draft = questionDraft(i.data as SingleChoice, c.manifest!.name);
    base.pending = pendencies(i.type, base.draft); if (i.type === 'question' && home === null) base.pending.unshift('Nenhuma aula do pacote usa esta questão: escolha a aula no rascunho.');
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
  const by = new Map(items.map((i) => [i.contentId, i])); // questão citada que não existe em lugar nenhum
  const warnings: string[] = []; for (const i of c.items) if (i.type === 'lesson' && i.valid) for (const b of (i.data as LessonItem).blocks) if (b.type === 'question_reference') { const q = (b.data as { question_id: string }).question_id; const target = present.get(q); if (target ? target.type !== 'question' : !stored.has(q)) { const p = by.get(i.contentId)!; p.state = 'invalid'; p.valid = false; p.reason = `A aula cita a questão "${q}", que não está no pacote nem foi importada antes.`; } }
  for (const i of items) if (i.lessonContentId !== null && !by.has(i.lessonContentId) && !i.lessonKnown) { i.state = 'invalid'; i.valid = false; i.reason = `A questão pertence à aula "${i.lessonContentId}", que não está no pacote nem foi importada antes.`; }
  const last = packageRef === null ? null : (db.prepare("SELECT package_version v FROM package_imports WHERE package_ref = ? AND status = 'imported' ORDER BY id DESC").all(packageRef) as { v: string }[]).map((x) => x.v).sort(compareVersions).pop() ?? null;
  if (last && compareVersions(c.manifest!.package_version, last) < 0) warnings.push(`Este pacote (${c.manifest!.package_version}) é mais antigo que o último importado (${last}).`);
  return { items, topics: [...topics.values()], warnings, lastVersion: last, blockers: dependencies(db, c), absent: [...stored.values()].filter((s) => !present.has(s.content_id) && alive(s)).map((s) => { const d = JSON.parse(s.data) as { title?: string; prompt?: string }; return { contentId: s.content_id, title: (d.title ?? d.prompt ?? '').slice(0, 80), entityId: s.entity_id }; }) };
}
/** Roda as regras de publicação do CMS sobre o rascunho, com o que ainda não existe (aula, imagem, banco) preenchido só para a conta. */
function pendencies(type: 'lesson' | 'question', d: LessonDraft | QuestionDraft): string[] {
  const NAMES: Record<string, string> = { prompt: 'Enunciado', explanation: 'Explicação', options: 'Alternativas', correct: 'Gabarito', blocks: 'Blocos', title: 'Título', summary: 'Descrição', bankId: 'Banco de origem', year: 'Ano' }; const say = (p: FieldProblem[]) => [...new Set(p.map((x) => { const n = NAMES[x.field.split('.')[0]!]; return n === 'Gabarito' ? 'Falta o gabarito.' : `${n ? `${n}: ` : ''}${x.message}`; }))];
  if (type === 'lesson') { const l = d as LessonDraft; const r = validateLessonData({ topicId: 1, title: l.title, summary: l.summary, xpReward: l.xpReward, blocks: l.blocks.map((b) => ({ kind: b.kind, body: b.body, mediaId: b.kind === 'image' ? 1 : null })) }); return r.ok ? [] : say(r.problems); }
  const q = d as QuestionDraft; const r = validateQuestionData({ lessonId: 1, prompt: q.prompt, explanation: q.explanation, options: q.options, correct: q.correct, difficulty: q.difficulty, source: q.source, origin: q.origin, year: q.year, bankId: null, referenceIds: [], mediaId: q.image ? 1 : null }); return r.ok ? [] : say(r.problems);
}
