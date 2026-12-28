/**
 * Animação interativa: DADOS, nunca código. O pacote (ou o editor) descreve a cena e as etapas; o app desenha, anima a diferença entre
 * etapas, narra e confere os desafios. Módulo puro, igual no servidor (que valida) e na tela (que executa).
 */
export type Num = number | string; // número ou expressão com as variáveis da cena ("2*a + 1")
export interface Control { name: string; label: string; min: number; max: number; step: number; value: number }
export type Shape = 'circle' | 'rect' | 'line' | 'arrow' | 'text';
/** Palco de 100 × 60. Cores por nome: o app escolhe tons legíveis nos dois temas. */
export type Color = 'violet' | 'mint' | 'amber' | 'coral' | 'cyan' | 'gray' | 'white';
export interface CanvasElement { id: string; shape: Shape; x: number; y: number; w?: number; h?: number; r?: number; x2?: number; y2?: number; text?: string; size?: number; color?: Color; opacity?: number; label?: string }
export type Ask = { kind: 'tap'; target: string; hint?: string } | { kind: 'set'; control: string; value: number; tolerance?: number; hint?: string } | { kind: 'choice'; options: string[]; correct: number; hint?: string };
export type Cue = 'next' | 'reveal' | 'highlight' | 'success' | 'none';
export interface Step<A = number> { text: string; /** narração gravada; sem ela, a voz do aparelho lê o texto */ audio?: A; cue?: Cue; values?: Record<string, number>; visible?: string[]; highlight?: string[]; set?: Record<string, Partial<Omit<CanvasElement, 'id' | 'shape'>>>; ask?: Ask }
export type SceneBody =
  | { scene: 'canvas'; elements: CanvasElement[] }
  | { scene: 'graph'; x: [number, number]; y: [number, number]; curves: { id: string; expression: string; label?: string; color?: Color }[]; points?: { id: string; x: Num; y: Num; label?: string; color?: Color }[] }
  | { scene: 'grid'; total: number; columns: number; filled: Num }
  | { scene: 'number_line'; min: number; max: number; tick: number; points: { id: string; at: Num; label?: string; color?: Color }[]; jumps?: { id: string; from: Num; to: Num; label?: string; color?: Color }[] }
  | { scene: 'bars'; items: { id: string; label: string; value: Num; color?: Color }[]; unit?: string; max?: number }
  | { scene: 'sequence'; layout: 'line' | 'cycle'; items: { id: string; title: string; text?: string }[] };
export type Scene<A = number> = SceneBody & { title: string; controls?: Control[]; steps: Step<A>[] };
export type SceneKind = SceneBody['scene'];

/** Quem escreve pode omitir `scene`: os próprios dados dizem qual desenho usar. Regra fixa, sem adivinhação. */
export function inferScene(d: Record<string, unknown>): SceneKind | null {
  if (typeof d['scene'] === 'string' && d['scene'] !== 'auto') return d['scene'] as SceneKind;
  const hits = (Object.entries({ canvas: 'elements', graph: 'curves', grid: 'filled', number_line: 'tick', sequence: 'layout' }) as [SceneKind, string][]).filter(([, k]) => d[k] !== undefined).map(([s]) => s); if (hits.length === 1) return hits[0]!; if (hits.length > 1) return null;
  const items = d['items']; if (Array.isArray(items) && items.length) return items.every((i) => i && typeof i === 'object' && 'value' in i) ? 'bars' : items.every((i) => i && typeof i === 'object' && 'title' in i) ? 'sequence' : null; return null;
}

// ---- expressões: + - * / ^, parênteses, funções comuns. Sem eval, sem laços, sem acesso a nada.
export type Vars = Readonly<Record<string, number>>; export type Fn = (v: Vars) => number;
const FUNCS: Record<string, (x: number) => number> = { sin: Math.sin, sen: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp }; const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
export class ExprError extends Error {}
export function compile(src: Num, names: readonly string[]): Fn {
  if (typeof src === 'number') return () => src; if (src.length > 200) throw new ExprError('Expressão longa demais (máximo 200).');
  const t = src.replace(/,/g, '.').match(/\d+(?:\.\d+)?|[A-Za-z]\w*|[-+*/^()]|\S/g) ?? []; let i = 0; let depth = 0;
  const fail = (m: string): never => { throw new ExprError(`Expressão "${src}": ${m}`); };
  const sum = (): Fn => { let a = prod(); while (t[i] === '+' || t[i] === '-') { const op = t[i++]; const l = a; const r = prod(); a = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v); } return a; };
  const starts = (x: string | undefined) => x !== undefined && /^[\dA-Za-z(]/.test(x);
  const prod = (): Fn => { let a = unary(); for (;;) { const l = a; if (t[i] === '*' || t[i] === '/') { const op = t[i++]; const r = unary(); a = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v); } else if (starts(t[i])) { const r = pow(); a = (v) => l(v) * r(v); } else return a; } }; // "2x" e "3(x+1)" multiplicam
  const unary = (): Fn => { if (t[i] === '-') { i++; const a = unary(); return (v) => -a(v); } if (t[i] === '+') { i++; return unary(); } return pow(); };
  const pow = (): Fn => { const a = atom(); if (t[i] !== '^') return a; i++; const b = unary(); return (v) => a(v) ** b(v); };
  const atom = (): Fn => {
    if (++depth > 60) fail('aninhada demais.'); try {
      const x = t[i++]; if (x === undefined) return fail('incompleta.'); if (x === '(') { const a = sum(); if (t[i++] !== ')') fail('falta fechar parêntese.'); return a; }
      if (/^\d/.test(x)) { const n = Number(x); return () => n; }
      if (names.includes(x)) return (v) => v[x] ?? 0; const f = Object.hasOwn(FUNCS, x) ? FUNCS[x] : undefined; if (f) { if (t[i++] !== '(') fail(`use ${x}(…).`); const a = sum(); if (t[i++] !== ')') fail('falta fechar parêntese.'); return (v) => f(a(v)); }
      if (Object.hasOwn(CONSTS, x)) { const c = CONSTS[x]!; return () => c; } return fail(`"${x}" não é uma variável desta cena.`);
    } finally { depth--; } };
  const out = sum(); if (i < t.length) fail(`não entendi "${t[i]}".`); return out;
}
export const fmt = (n: number): string => (Number.isFinite(n) ? (Math.round(n * 100) / 100 + 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '—');
/** "{p}% de 80 é {p*80/100}" → valores atuais. Chaves de fórmula LaTeX ($...$) não são tocadas. */
export function fill(text: string, vars: Vars): string {
  return text.split(/(\$[^$]*\$)/).map((part, i) => (i % 2 ? part : part.replace(/\{([^{}]{1,80})\}/g, (all, e: string) => { try { return fmt(compile(e, Object.keys(vars))(vars)); } catch { return all; } }))).join('');
}
export const initialVars = (s: Scene<unknown>): Record<string, number> => Object.fromEntries((s.controls ?? []).map((c) => [c.name, c.value]));
/** Valor das variáveis ao CHEGAR numa etapa (sem contar o que a pessoa mexeu): ir e voltar dá sempre o mesmo desenho. */
export function varsAt(s: Scene<unknown>, step: number): Record<string, number> { const v = initialVars(s); for (let i = 0; i <= step; i++) Object.assign(v, s.steps[i]?.values); return v; }
export const idsOf = (s: SceneBody): string[] => s.scene === 'canvas' ? s.elements.map((e) => e.id) : s.scene === 'graph' ? [...s.curves, ...(s.points ?? [])].map((x) => x.id) : s.scene === 'number_line' ? [...s.points, ...(s.jumps ?? [])].map((x) => x.id) : s.scene === 'grid' ? [] : s.items.map((x) => x.id);
/** O que aparece numa etapa. Sem indicação: vale a da etapa anterior; na sequência, um item por etapa. */
export function visibleAt(s: Scene<unknown>, step: number): Set<string> {
  for (let i = step; i >= 0; i--) if (s.steps[i]?.visible) return new Set(s.steps[i]!.visible); const all = idsOf(s); return new Set(s.scene === 'sequence' && s.steps.length >= all.length && !s.steps.some((x) => x.visible) ? all.slice(0, step + 1) : all);
}
export function highlightAt(s: Scene<unknown>, step: number): Set<string> {
  const h = s.steps[step]?.highlight; if (h) return new Set(h); const now = visibleAt(s, step); if (step === 0) return new Set(); const before = visibleAt(s, step - 1); const fresh = [...now].filter((x) => !before.has(x)); return new Set(fresh.length < now.size ? fresh : []); // o que acabou de entrar é o assunto da etapa
}
export function canvasAt(els: CanvasElement[], s: Scene<unknown>, step: number): CanvasElement[] { return els.map((e) => { let o = { ...e }; for (let i = 0; i <= step; i++) o = { ...o, ...(s.steps[i]?.set?.[e.id] ?? {}) }; return o; }); }

// ---- o que tocar em cada momento: regra fixa
export type Narration = { by: 'file'; audio: number } | { by: 'voice'; text: string } | { by: 'none' };
export interface SoundPrefs { narration: boolean; cues: boolean }
/** Gravação do pacote > voz do aparelho > só o texto na tela. */
export const pickNarration = (step: Step, text: string, p: SoundPrefs, voice: boolean): Narration => (!p.narration ? { by: 'none' } : step.audio !== undefined ? { by: 'file', audio: step.audio } : voice && speakable(text) ? { by: 'voice', text: speakable(text) } : { by: 'none' });
/** Som curto da etapa: o indicado pelo autor ou, sem indicação, o que a etapa faz. */
export function pickCue(s: Scene<unknown>, step: number, p: SoundPrefs, solved = false): Cue {
  if (!p.cues) return 'none'; if (solved) return 'success'; const c = s.steps[step]?.cue; if (c) return c; if (step === 0) return 'none';
  const before = visibleAt(s, step - 1); if ([...visibleAt(s, step)].some((x) => !before.has(x))) return 'reveal'; return highlightAt(s, step).size ? 'highlight' : 'next';
}
export const askSolved = (a: Ask, x: { tapped?: string; vars?: Vars; choice?: number }): boolean => a.kind === 'tap' ? x.tapped === a.target : a.kind === 'choice' ? x.choice === a.correct : Math.abs((x.vars?.[a.control] ?? NaN) - a.value) <= (a.tolerance ?? 0) + 1e-9;
/** Tempo de leitura de uma etapa sem narração. */
export const readingMs = (text: string): number => Math.min(20_000, Math.max(2500, speakable(text).split(/\s+/).length * 380));
/** Markdown e fórmulas simples → texto que uma voz consegue ler. */
export function speakable(md: string): string {
  const math = (f: string) => { let t = f; for (let n = 0; n < 4; n++) t = t.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 sobre $2 ').replace(/\\sqrt\{([^{}]*)\}/g, ' raiz de $1 '); return t.replace(/\\(times|cdot)/g, ' vezes ').replace(/\\div/g, ' dividido por ').replace(/\\(leq?|le)\b/g, ' menor ou igual a ').replace(/\\(geq?|ge)\b/g, ' maior ou igual a ').replace(/\\neq?/g, ' diferente de ').replace(/\\%/g, '%').replace(/\\(text|mathrm)\{([^{}]*)\}/g, '$2').replace(/\^\{?2\}?/g, ' ao quadrado ').replace(/\^\{?3\}?/g, ' ao cubo ').replace(/\^\{?([^{}\s])\}?/g, ' elevado a $1 ').replace(/_\{?([^{}\s])\}?/g, ' $1 ').replace(/=/g, ' igual a ').replace(/\+/g, ' mais ').replace(/-/g, ' menos ').replace(/</g, ' menor que ').replace(/>/g, ' maior que ').replace(/\*/g, ' vezes ').replace(/\\([a-zA-Z]+)/g, ' $1 ').replace(/[{}\\]/g, ' '); };
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/\$\$([\s\S]+?)\$\$|(?<![RrUuSs])\$([^$\n]+)\$/g, (_, a?: string, c?: string) => math(a ?? c ?? '')).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, ' ').replace(/\|/g, ', ').replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '').replace(/[*_`~\\]/g, '').replace(/\s*×\s*/g, ' vezes ').replace(/\s*÷\s*/g, ' dividido por ').replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
}
