/** Escolha de voz e corte do texto falado. Funções puras. */
export interface Voice { lang: string; localService: boolean; default: boolean }
/** Voz em português; de preferência brasileira e instalada no aparelho (o texto não sai dele). */
export function ptVoice(list: readonly Voice[]): Voice | null { const pt = list.filter((v) => /^pt([-_]|$)/i.test(v.lang)); const score = (v: Voice) => (/^pt[-_]BR/i.test(v.lang) ? 2 : 0) + (v.localService ? 1 : 0); return [...pt].sort((a, b) => score(b) - score(a))[0] ?? null; }
/** Frases curtas: alguns navegadores cortam falas com mais de 15 segundos. */
export function sentences(text: string, max = 180): string[] { const out: string[] = []; for (const p of text.match(/[^.!?;:]+[.!?;:]*\s*/g) ?? [text]) { let rest = p; while (rest.length > max) { const cut = rest.lastIndexOf(' ', max); const n = cut > 40 ? cut : max; out.push(rest.slice(0, n)); rest = rest.slice(n); } const last = out[out.length - 1]; if (last !== undefined && last.length + rest.length <= max && !/[.!?]\s*$/.test(last)) out[out.length - 1] = last + rest; else out.push(rest); } return out.map((x) => x.trim()).filter(Boolean); }

