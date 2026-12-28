/** Monta pacotes .studium em memória, para os testes. */
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
const enc = (s: string) => new TextEncoder().encode(s); const para = (id: string, text: string) => ({ block_id: id, type: 'paragraph', data: { text } });
export const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
export const lesson = (id: string, o: Record<string, unknown> = {}): any => ({ content_id: id, content_type: 'lesson', schema_version: '1.0.0', content_version: '1.0.0', title: `Aula ${id}`, description: 'Resumo da aula para o estudante.', curriculum_refs: ['pct'], blocks: [para('b1', 'Porcentagem compara uma parte com **cem**, sempre.')], ...o });
export const question = (id: string, lessonId: string | null, o: Record<string, unknown> = {}): any => ({ content_id: id, content_type: 'question', schema_version: '1.0.0', content_version: '1.0.0', question_type: 'single_choice', ...(lessonId ? { lesson_id: lessonId } : {}), statement: { blocks: [para('e1', `Quanto é 25% de 80? (${id})`)] }, options: ['15', '20', '25', '40'].map((text, i) => ({ option_id: 'abcd'[i], text })), answer: { type: 'single_choice', correct_option_ids: ['b'] }, explanation: { blocks: [para('x1', 'Um quarto de 80 é 20.')] }, difficulty: 'basic', ...o });
export interface Spec { manifest?: Record<string, unknown>; lessons?: any[]; questions?: any[]; nodes?: any[]; files?: Record<string, string | Uint8Array | object>; checksums?: boolean }
export const files = (s: Spec): Record<string, string | Uint8Array> => {
  const lessons = s.lessons ?? [lesson('l1')]; const questions = s.questions ?? [question('q1', 'l1')]; const out: Record<string, string | Uint8Array> = {};
  out['manifest.json'] = JSON.stringify({ format: 'studium-content-package', format_version: '1.0.0', package_id: 'curso-teste', package_version: '1.0.0', name: 'Curso de teste', description: 'Pacote para teste.', language: 'pt-BR', author: { name: 'Equipe' }, created_at: '2026-12-27T12:00:00Z', updated_at: '2026-12-27T12:00:00Z', content_types: ['lessons', 'questions'], counts: { lessons: lessons.length, questions: questions.length }, dependencies: [], update_policy: 'review', authoring_tool: { name: 'Ferramenta X', kind: 'ai' }, rights: { license: 'Próprio' }, ...s.manifest });
  out['curriculum/structure.json'] = JSON.stringify({ nodes: s.nodes ?? [{ node_id: 'pct', name: 'Porcentagem', ref: 'matematica/porcentagem' }] });
  lessons.forEach((l, i) => { out[`lessons/${i}.json`] = JSON.stringify(l); }); if (questions.length) out['questions/todas.json'] = JSON.stringify(questions);
  for (const [k, v] of Object.entries(s.files ?? {})) out[k] = typeof v === 'string' || v instanceof Uint8Array ? v : JSON.stringify(v);
  if (s.checksums !== false) out['integrity/checksums.json'] ??= JSON.stringify({ algorithm: 'sha256', files: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')])) }); return out;
};
export const zip = async (f: Record<string, string | Uint8Array>): Promise<Uint8Array> => { const z = new JSZip(); for (const [k, v] of Object.entries(f)) z.file(k, typeof v === 'string' ? enc(v) : v, { createFolders: false, date: new Date('2026-01-01T00:00:00Z') }); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }); };
export const pack = (s: Spec = {}): Promise<Uint8Array> => zip(files(s));
