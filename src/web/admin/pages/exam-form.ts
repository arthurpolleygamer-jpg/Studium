/** Lógica pura do editor de simulados (sem JSX, testável fora do navegador). */
export interface ExamForm { title: string; description: string; duration: string; questionIds: number[] }

export function toPayload(f: ExamForm) {
  return { title: f.title.trim(), description: f.description.trim(), durationMinutes: Number(f.duration), questionIds: f.questionIds };
}
/** Move o item i uma posição (−1 sobe, +1 desce); fora dos limites não muda nada. */
export function moveItem<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir; if (i < 0 || i >= arr.length || j < 0 || j >= arr.length) return arr;
  const out = arr.slice(); [out[i], out[j]] = [out[j]!, out[i]!]; return out;
}

