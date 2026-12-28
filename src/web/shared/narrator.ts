/** Som das aulas. Nada toca sem a pessoa tocar em "Reproduzir" ou "Ouvir", e só uma coisa toca por vez. */
import { ptVoice, sentences, type Voice } from '../../shared/speech';
import type { Cue, Narration, SoundPrefs } from '../../shared/scene';

const KEY = 'studium-som';
export function loadPrefs(): SoundPrefs { try { const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundPrefs>; return { narration: p.narration !== false, cues: p.cues !== false }; } catch { return { narration: true, cues: true }; } }
export function savePrefs(p: SoundPrefs): void { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sem armazenamento: vale só nesta tela */ } }

interface Synth { getVoices(): Voice[]; speak(u: unknown): void; cancel(): void; addEventListener(e: string, f: () => void): void; removeEventListener(e: string, f: () => void): void }
const synth = (): Synth | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? (window as unknown as { speechSynthesis: Synth }).speechSynthesis : null);
export const hasVoice = (): boolean => { const s = synth(); return s !== null && ptVoice(s.getVoices()) !== null; };
/** A lista de vozes chega depois da página: avisa quando mudar. */
export function onVoices(f: () => void): () => void { const s = synth(); if (!s?.addEventListener) return () => undefined; s.addEventListener('voiceschanged', f); return () => s.removeEventListener('voiceschanged', f); }

let current: { stop(): void } | null = null;
export function stopSound(): void { const c = current; current = null; c?.stop(); }
/** Toca e resolve com true se chegou ao fim, false se foi interrompido ou falhou. */
export function narrate(n: Narration, urlOf: (audio: number) => string): Promise<boolean> {
  stopSound(); if (n.by === 'none') return Promise.resolve(false);
  return new Promise((resolve) => {
    let over = false; const end = (ok: boolean) => { if (over) return; over = true; if (current === me) current = null; resolve(ok); };
    let me: { stop(): void };
    if (n.by === 'file') { const a = new Audio(urlOf(n.audio)); me = { stop: () => { a.pause(); a.removeAttribute('src'); end(false); } }; current = me; a.onended = () => end(true); a.onerror = () => end(false); a.play().catch(() => end(false)); return; }
    const s = synth(); if (!s) { me = { stop: () => undefined }; end(false); return; } const parts = sentences(n.text); const voice = ptVoice(s.getVoices()); const U = (window as unknown as { SpeechSynthesisUtterance: new (t: string) => { lang: string; voice: unknown; rate: number; onend: () => void; onerror: () => void } }).SpeechSynthesisUtterance;
    me = { stop: () => { end(false); s.cancel(); } }; current = me; const next = (i: number) => { if (over) return; const t = parts[i]; if (t === undefined) { end(true); return; } const u = new U(t); u.lang = 'pt-BR'; if (voice) u.voice = voice; u.onend = () => next(i + 1); u.onerror = () => end(false); keep = u; s.speak(u); }; s.cancel(); next(0);
  });
}
let keep: unknown; void (() => keep); // sem esta referência, o navegador pode descartar a fala no meio

const TONES: Record<Exclude<Cue, 'none'>, [number, number][]> = { next: [[440, 0]], reveal: [[523, 0], [659, 0.07]], highlight: [[784, 0]], success: [[523, 0], [659, 0.09], [784, 0.18]] };
let ctx: any = null;
/** Sons curtos gerados na hora, sem arquivo. */
export function playCue(c: Cue): void {
  if (c === 'none') return; try { const AC = (window as any).AudioContext; if (!AC) return; ctx ??= new AC(); void ctx.resume?.(); for (const [hz, at] of TONES[c]) { const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime + at; o.type = 'sine'; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.18); } } catch { /* sem áudio no aparelho: a aula segue em silêncio */ }
}
