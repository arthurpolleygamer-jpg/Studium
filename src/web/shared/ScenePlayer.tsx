/** Toca uma animação de aula: desenha a cena, anima a diferença entre etapas, narra e confere os desafios. Só interpreta dados. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { askSolved, canvasAt, compile, fill, fmt, highlightAt, pickCue, pickNarration, readingMs, varsAt, visibleAt, type CanvasElement, type Color, type Num, type Scene, type Vars } from '../../shared/scene';
import { Markdown } from './Markdown';
import { hasVoice, loadPrefs, narrate, onVoices, playCue, savePrefs, stopSound } from './narrator';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Leva cada número do valor atual ao novo, suavemente. Valor que não existia aparece direto. */
function useTween(target: Record<string, number>, ms: number): Record<string, number> {
  const [now, setNow] = useState(target); const cur = useRef(target); const key = JSON.stringify(target);
  useEffect(() => {
    const from = cur.current; const to = target; if (ms === 0 || reduced()) { cur.current = to; setNow(to); return; } const t0 = performance.now(); let id = 0;
    const tick = () => { const k = Math.min(1, (performance.now() - t0) / ms); const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; const v = Object.fromEntries(Object.entries(to).map(([n, x]) => [n, from[n] === undefined ? x : from[n]! + (x - from[n]!) * e])); cur.current = v; setNow(v); if (k < 1) id = requestAnimationFrame(tick); }; id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return now;
}
const val = (e: Num, v: Vars): number => { try { return compile(e, Object.keys(v))(v); } catch { return NaN; } };
interface Draw { vars: Vars; seen: Set<string>; hot: Set<string>; tap: ((id: string) => void) | null; wrong: string | null }
const cls = (id: string, d: Draw, c: Color | undefined, extra = '') => `sc sc-${c ?? 'violet'} ${extra}${d.seen.has(id) ? '' : ' off'}${d.hot.has(id) ? ' hot' : ''}${d.wrong === id ? ' bad' : ''}${d.tap ? ' tappable' : ''}`;
const tapProps = (id: string, name: string, d: Draw) => (d.tap && d.seen.has(id) ? { role: 'button', tabIndex: 0, 'aria-label': name, onClick: () => d.tap!(id), onKeyDown: (e: { key: string; preventDefault(): void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); d.tap!(id); } } } : {});

function Canvas({ els, d }: { els: CanvasElement[]; d: Draw }) {
  return <svg viewBox="0 0 100 60" className="scene-svg" aria-hidden={d.tap ? undefined : true}>{els.map((e) => {
    const color = `sc-${e.color ?? 'violet'}`; const text = e.text === undefined ? null : fill(e.text, d.vars); const cx = e.shape === 'rect' ? e.x + (e.w ?? 0) / 2 : e.x; const cy = e.shape === 'rect' ? e.y + (e.h ?? 0) / 2 : e.y; const a = Math.atan2((e.y2 ?? 0) - e.y, (e.x2 ?? 0) - e.x);
    return <g key={e.id} className={cls(e.id, d, e.color)} data-el={e.id} style={{ opacity: d.seen.has(e.id) ? (e.opacity ?? 1) : 0 }} {...tapProps(e.id, e.label ?? text ?? e.id, d)}>
      {e.shape === 'circle' ? <circle cx={e.x} cy={e.y} r={e.r ?? 4} className="shape" /> : e.shape === 'rect' ? <rect x={e.x} y={e.y} width={e.w ?? 10} height={e.h ?? 10} rx={1.2} className="shape" /> : e.shape === 'line' || e.shape === 'arrow' ? <><line x1={e.x} y1={e.y} x2={e.x2} y2={e.y2} className="stroke" />{e.shape === 'arrow' ? <path className="tip" d={`M ${e.x2} ${e.y2} L ${(e.x2 ?? 0) - 3.4 * Math.cos(a - 0.45)} ${(e.y2 ?? 0) - 3.4 * Math.sin(a - 0.45)} L ${(e.x2 ?? 0) - 3.4 * Math.cos(a + 0.45)} ${(e.y2 ?? 0) - 3.4 * Math.sin(a + 0.45)} Z`} /> : null}</> : null}
      {text !== null ? <text x={e.shape === 'line' || e.shape === 'arrow' ? (e.x + (e.x2 ?? 0)) / 2 : cx} y={e.shape === 'line' || e.shape === 'arrow' ? (e.y + (e.y2 ?? 0)) / 2 - 1 - (e.size ?? 4) * 0.65 : cy} fontSize={e.size ?? 4} className={e.shape === 'text' ? `label ${color}` : e.shape === 'line' || e.shape === 'arrow' ? 'label' : 'inside'}>{text}</text> : null}
      {d.tap ? <rect x={Math.min(cx, e.x2 ?? cx) - 5} y={Math.min(cy, e.y2 ?? cy) - 5} width={Math.max(10, Math.abs((e.x2 ?? cx) - cx) + 10)} height={Math.max(10, Math.abs((e.y2 ?? cy) - cy) + 10)} className="hit" /> : null}</g>; })}</svg>;
}
const niceStep = (span: number) => { const p = 10 ** Math.floor(Math.log10(span / 5)); return [1, 2, 5, 10].map((m) => m * p).find((s) => span / s <= 8) ?? span; };
const ticks = (a: number, b: number, step: number) => { const out: number[] = []; for (let i = Math.ceil(a / step - 1e-9); i * step <= b + 1e-9 && out.length < 70; i++) out.push(i * step); return out; };
function Graph({ s, d }: { s: Extract<Scene, { scene: 'graph' }>; d: Draw }) {
  const [x0, x1] = s.x; const [y0, y1] = s.y; const X = (x: number) => 8 + ((x - x0) / (x1 - x0)) * 88; const Y = (y: number) => 56 - ((y - y0) / (y1 - y0)) * 52; const ax = Math.min(56, Math.max(4, Y(0))); const ay = Math.min(96, Math.max(8, X(0)));
  const names = Object.keys(d.vars); const path = (e: string) => { let f; try { f = compile(e, [...names, 'x']); } catch { return ''; } let out = ''; let pen = false; const pad = (y1 - y0) * 2; for (let i = 0; i <= 240; i++) { const x = x0 + ((x1 - x0) * i) / 240; const y = f({ ...d.vars, x }); if (!Number.isFinite(y) || y < y0 - pad || y > y1 + pad) { pen = false; continue; } out += `${pen ? 'L' : 'M'}${X(x).toFixed(2)} ${Y(y).toFixed(2)}`; pen = true; } return out; };
  const id = useMemo(() => `clip${Math.random().toString(36).slice(2)}`, []);
  return <><svg viewBox="0 0 100 60" className="scene-svg" aria-hidden={d.tap ? undefined : true}><defs><clipPath id={id}><rect x="8" y="4" width="88" height="52" /></clipPath></defs>
    {ticks(x0, x1, niceStep(x1 - x0)).map((t) => <g key={`x${t}`}><line x1={X(t)} x2={X(t)} y1="4" y2="56" className="grid" />{Math.abs(t) > 1e-9 ? <text x={X(t)} y={Math.min(59, ax + 3.6)} fontSize="3" className="tick">{fmt(t)}</text> : null}</g>)}{ticks(y0, y1, niceStep(y1 - y0)).map((t) => <g key={`y${t}`}><line y1={Y(t)} y2={Y(t)} x1="8" x2="96" className="grid" />{Math.abs(t) > 1e-9 ? <text x={Math.max(6.5, ay - 1.4)} y={Y(t)} fontSize="3" className="tick end">{fmt(t)}</text> : null}</g>)}
    <line x1="8" x2="96" y1={ax} y2={ax} className="axis" /><line y1="4" y2="56" x1={ay} x2={ay} className="axis" />
    <g clipPath={`url(#${id})`}>{s.curves.map((c) => <g key={c.id} data-el={c.id} className={cls(c.id, d, c.color)} {...tapProps(c.id, c.label ?? c.expression, d)}><path d={path(c.expression)} className="stroke curve" />{d.tap ? <path d={path(c.expression)} className="hit-line" /> : null}</g>)}</g>
    {(s.points ?? []).map((p) => { const px = val(p.x, d.vars); const py = val(p.y, d.vars); if (!Number.isFinite(px + py) || px < x0 || px > x1 || py < y0 || py > y1) return null; return <g key={p.id} data-el={p.id} className={cls(p.id, d, p.color ?? 'amber')} {...tapProps(p.id, p.label ?? `ponto (${fmt(px)}; ${fmt(py)})`, d)}><circle cx={X(px)} cy={Y(py)} r="1.5" className="shape" />{p.label ? <text x={X(px) > 78 ? X(px) - 2.4 : X(px) + 2.4} y={Y(py) - 2.6} fontSize="3.6" className={`label ${X(px) > 78 ? 'end' : 'start'}`}>{fill(p.label, d.vars)}</text> : null}{d.tap ? <circle cx={X(px)} cy={Y(py)} r="5" className="hit" /> : null}</g>; })}</svg>
    {s.curves.some((c) => c.label) ? <ul className="scene-legend small">{s.curves.filter((c) => c.label && d.seen.has(c.id)).map((c) => <li key={c.id} className={`sc-${c.color ?? 'violet'}`}><span className="swatch" />{fill(c.label!, d.vars)}</li>)}</ul> : null}</>;
}
function NumberLine({ s, d }: { s: Extract<Scene, { scene: 'number_line' }>; d: Draw }) {
  const X = (v: number) => 6 + ((v - s.min) / (s.max - s.min)) * 88; const all = ticks(s.min, s.max, s.tick); const skip = Math.ceil(all.length / 11); const inside = (v: number) => v >= s.min - 1e-9 && v <= s.max + 1e-9;
  return <svg viewBox="0 0 100 40" className="scene-svg" aria-hidden={d.tap ? undefined : true}><line x1="3" x2="97" y1="28" y2="28" className="axis" />{all.map((t, i) => <g key={t}><line x1={X(t)} x2={X(t)} y1="26.4" y2="29.6" className="axis" />{i % skip === 0 ? <text x={X(t)} y="34" fontSize="3.4" className="tick">{fmt(t)}</text> : null}</g>)}
    {(s.jumps ?? []).map((j) => { const a = X(val(j.from, d.vars)); const b = X(val(j.to, d.vars)); if (!Number.isFinite(a + b)) return null; const h = 27 - Math.min(20, 6 + Math.abs(b - a) * 0.35); return <g key={j.id} data-el={j.id} className={cls(j.id, d, j.color ?? 'mint')} {...tapProps(j.id, j.label ?? j.id, d)}><path d={`M ${a} 27 Q ${(a + b) / 2} ${2 * h - 27} ${b} 27`} className="stroke curve" /><circle cx={b} cy="27" r="0.9" className="shape" />{j.label ? <text x={(a + b) / 2} y={h - 1.6} fontSize="3.6" className="label">{fill(j.label, d.vars)}</text> : null}{d.tap ? <path d={`M ${a} 27 Q ${(a + b) / 2} ${2 * h - 27} ${b} 27`} className="hit-line" /> : null}</g>; })}
    {s.points.map((p) => { const v = val(p.at, d.vars); if (!inside(v)) return null; return <g key={p.id} data-el={p.id} className={cls(p.id, d, p.color)} {...tapProps(p.id, p.label ? fill(p.label, d.vars) : fmt(v), d)}><circle cx={X(v)} cy="28" r="1.8" className="shape" />{p.label ? <text x={X(v)} y="39" fontSize="3.6" className="label">{fill(p.label, d.vars)}</text> : null}{d.tap ? <circle cx={X(v)} cy="28" r="5" className="hit" /> : null}</g>; })}</svg>;
}
function Grid({ s, d }: { s: Extract<Scene, { scene: 'grid' }>; d: Draw }) { const f = Math.max(0, Math.min(s.total, val(s.filled, d.vars) || 0)); return <div className="scene-grid" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${s.columns}, 1fr)`, maxWidth: Math.min(320, s.columns * 34) }}>{Array.from({ length: s.total }, (_, i) => <span key={i}><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, f - i))})` }} /></span>)}</div>; }
function Bars({ s, d }: { s: Extract<Scene, { scene: 'bars' }>; d: Draw }) {
  const v = s.items.map((i) => val(i.value, d.vars)); const top = s.max ?? Math.max(1e-9, ...s.items.map((i, n) => (d.seen.has(i.id) && Number.isFinite(v[n]!) ? Math.abs(v[n]!) : 0)));
  return <div className="scene-bars">{s.items.map((i, n) => <div key={i.id} data-el={i.id} className={cls(i.id, d, i.color)} {...tapProps(i.id, `${fill(i.label, d.vars)}: ${fmt(v[n]!)}${s.unit ?? ''}`, d)}><div className="row small"><span className="grow">{fill(i.label, d.vars)}</span><strong>{fmt(v[n]!)}{s.unit ? ` ${s.unit}` : ''}</strong></div><div className="bar"><i style={{ width: `${Math.min(100, (Math.abs(v[n] || 0) / top) * 100)}%` }} /></div></div>)}</div>;
}
function Sequence({ s, d }: { s: Extract<Scene, { scene: 'sequence' }>; d: Draw }) {
  const n = s.items.length; const at = (i: number, r: number) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [30 + r * Math.cos(a), 30 + r * Math.sin(a)] as const; };
  return <div className={`scene-seq ${s.layout}`}>{s.layout === 'cycle' ? <svg viewBox="0 0 60 60" className="scene-cycle" aria-hidden="true"><circle cx="30" cy="30" r="21" className="ring" />{s.items.map((i, k) => { const [x, y] = at(k, 21); const [mx, my] = at(k + 0.5, 21); const deg = ((k + 0.5) / n) * 360; return <g key={i.id}><path d="M -1.8 -1.6 L 1.6 0 L -1.8 1.6 Z" transform={`translate(${mx} ${my}) rotate(${deg})`} className="ring-tip" /><g className={cls(i.id, { ...d, tap: null }, undefined)}><circle cx={x} cy={y} r="5" className="shape" /><text x={x} y={y} fontSize="4.6" className="inside">{k + 1}</text></g></g>; })}</svg> : null}
    <ol>{s.items.map((i, k) => <li key={i.id} data-el={i.id} className={cls(i.id, d, undefined)} aria-hidden={!d.seen.has(i.id)} {...tapProps(i.id, i.title, d)}><span className="seq-n">{k + 1}</span><div><strong>{fill(i.title, d.vars)}</strong>{i.text ? <div className="small muted">{fill(i.text, d.vars)}</div> : null}</div></li>)}</ol></div>;
}

export function ScenePlayer({ scene: s, description, audioUrl = (a) => `/api/audio/${a}` }: { scene: Scene; description: string; audioUrl?: (a: number) => string }) {
  const [step, setStep] = useState(0); const [mine, setMine] = useState<Record<string, number> | null>(null); const [playing, setPlaying] = useState(false); const [audible, setAudible] = useState(false); const [prefs, setPrefs] = useState(loadPrefs); const [voice, setVoice] = useState(hasVoice); const [solved, setSolved] = useState<Set<number>>(new Set()); const [say, setSay] = useState<string | null>(null); const [wrong, setWrong] = useState<string | null>(null);
  useEffect(() => { const off = onVoices(() => setVoice(hasVoice())); return () => { off(); stopSound(); }; }, []);
  const st = s.steps[step]!; const last = step === s.steps.length - 1; const target = mine ?? varsAt(s, step); const vars = useTween(target, mine ? 0 : 700); const open = st.ask !== undefined && !solved.has(step); const text = fill(st.text, target);
  const flat = useMemo(() => (s.scene === 'canvas' ? Object.fromEntries(canvasAt(s.elements, s, step).flatMap((e) => (['x', 'y', 'w', 'h', 'r', 'x2', 'y2', 'size', 'opacity'] as const).flatMap((k) => (e[k] === undefined ? [] : [[`${e.id}.${k}`, e[k]!]])))) : {}), [s, step]); const moved = useTween(flat, 700);
  const els = s.scene === 'canvas' ? canvasAt(s.elements, s, step).map((e) => { const o = { ...e } as Record<string, unknown>; for (const [k, v] of Object.entries(moved)) if (k.startsWith(`${e.id}.`)) o[k.slice(e.id.length + 1)] = v; return o as unknown as CanvasElement; }) : [];
  const sound = audible && (prefs.narration || prefs.cues);

  // Um único lugar decide o que toca ao chegar numa etapa (regras em shared/scene.ts).
  const enter = (i: number, on: boolean, auto: boolean) => {
    stopSound(); const x = s.steps[i]!; const p = on ? prefs : { narration: false, cues: false }; playCue(pickCue(s, i, p)); const t = fill(x.text, varsAt(s, i)); const n = pickNarration(x, t, p, voice);
    const token = {}; run.current = token; const after = () => { if (run.current !== token || !auto) return; if (x.ask && !solved.has(i)) { setPlaying(false); return; } if (i === s.steps.length - 1) { setPlaying(false); return; } timer.current = window.setTimeout(() => { if (run.current === token) { setStep(i + 1); enter(i + 1, on, true); } }, 700); };
    if (n.by === 'none') { if (auto) timer.current = window.setTimeout(after, readingMs(t)); } else void narrate(n, audioUrl).then((ok) => { if (ok) after(); else if (auto && run.current === token) timer.current = window.setTimeout(after, readingMs(t)); }); // a narração falhou: segue no tempo de leitura
  };
  const run = useRef<object | null>(null); const timer = useRef(0); useEffect(() => () => { run.current = null; window.clearTimeout(timer.current); }, []);
  const halt = () => { run.current = null; window.clearTimeout(timer.current); stopSound(); setPlaying(false); };
  const go = (i: number) => { halt(); setStep(i); setMine(null); setSay(null); setWrong(null); if (sound) enter(i, true, false); };
  const play = () => { if (playing) { halt(); return; } const i = last && !open ? 0 : step; setAudible(true); setPlaying(true); setStep(i); setMine(null); setSay(null); enter(i, true, true); };
  const pref = (k: 'narration' | 'cues') => { const p = { ...prefs, [k]: !prefs[k] }; setPrefs(p); savePrefs(p); if (k === 'narration' && !p.narration) halt(); };
  const result = (ok: boolean, target_?: string) => { if (ok) { halt(); setSolved(new Set(solved).add(step)); setSay('Isso mesmo!'); setWrong(null); if (audible) playCue(pickCue(s, step, prefs, true)); } else { setWrong(target_ ?? null); setSay(st.ask?.hint ?? 'Ainda não. Tente de novo.'); } };
  const draw: Draw = { vars, seen: visibleAt(s, step), hot: highlightAt(s, step), tap: open && st.ask!.kind === 'tap' ? (id) => result(askSolved(st.ask!, { tapped: id }), id) : null, wrong };
  const usable = (s.controls ?? []).filter((c) => !open || st.ask!.kind !== 'set' || c.name === (st.ask as { control: string }).control);
  const body: ReactNode = s.scene === 'canvas' ? <Canvas els={els} d={draw} /> : s.scene === 'graph' ? <Graph s={s} d={draw} /> : s.scene === 'grid' ? <Grid s={s} d={draw} /> : s.scene === 'number_line' ? <NumberLine s={s} d={draw} /> : s.scene === 'bars' ? <Bars s={s} d={draw} /> : <Sequence s={s} d={draw} />;
  return (
    <section className="scene" aria-label={`Animação: ${s.title}`}>
      <div className="scene-head"><strong className="grow">{s.title}</strong><span className="muted small">{step + 1} de {s.steps.length}</span></div><p className="sr-only">{description}</p>
      <div className="scene-stage" data-scene={s.scene}>{body}</div>
      <div className="scene-text" aria-live="polite"><Markdown source={text} breaks /></div>
      {usable.map((c) => <label key={c.name} className="scene-control"><span className="row small"><span className="grow">{c.label}</span><strong>{fmt(target[c.name] ?? c.value)}</strong></span><input type="range" min={c.min} max={c.max} step={c.step} value={target[c.name] ?? c.value} aria-valuetext={fmt(target[c.name] ?? c.value)} onChange={(e: { target: { value: string } }) => { if (playing) halt(); setMine({ ...target, [c.name]: Number(e.target.value) }); setSay(null); }} /></label>)}
      {open ? <div className="scene-ask">{st.ask!.kind === 'tap' ? <p className="small strong">Toque no elemento certo no desenho.</p> : st.ask!.kind === 'set' ? <button type="button" className="btn" onClick={() => result(askSolved(st.ask!, { vars: target }))}>Conferir</button> : <div className="opts">{(st.ask as { options: string[] }).options.map((o, i) => <button key={i} type="button" className={wrong === `o${i}` ? 'opt wrong' : 'opt'} onClick={() => result(askSolved(st.ask!, { choice: i }), `o${i}`)}><Markdown source={o} inline /></button>)}</div>}</div> : null}
      <p className={`scene-say small strong${solved.has(step) ? ' ok' : ''}`} role="status">{say}</p>
      <div className="scene-nav"><button type="button" className="btn" disabled={step === 0} onClick={() => go(step - 1)}>Voltar</button><button type="button" className="btn btn-primary" onClick={play}>{playing ? 'Pausar' : last && !open && s.steps.length > 1 ? 'Rever' : 'Reproduzir'}</button><button type="button" className="btn" disabled={last || open} onClick={() => go(step + 1)}>Avançar</button></div>
      <div className="scene-opts small">{open && !last ? <button type="button" className="link-btn" onClick={() => go(step + 1)}>Pular desafio</button> : null}<button type="button" className="link-btn" aria-pressed={prefs.narration} onClick={() => pref('narration')}>Narração {prefs.narration ? 'ligada' : 'desligada'}</button><button type="button" className="link-btn" aria-pressed={prefs.cues} onClick={() => pref('cues')}>Sons {prefs.cues ? 'ligados' : 'desligados'}</button></div>
      {prefs.narration && !voice && !s.steps.some((x) => x.audio !== undefined) ? <p className="muted small">Este aparelho não tem voz em português instalada: acompanhe pelo texto.</p> : null}
    </section>
  );
}

/** Áudio da aula: a gravação, ou a voz do aparelho lendo o texto. O texto fica sempre à vista. */
export function AudioBlock({ title, url, body }: { title: string; url: string | null; body: string }) {
  const [on, setOn] = useState(false); const [voice, setVoice] = useState(hasVoice); const [failed, setFailed] = useState(false); useEffect(() => { const off = onVoices(() => setVoice(hasVoice())); return () => { off(); stopSound(); }; }, []);
  const listen = () => { if (on) { stopSound(); return; } const n = pickNarration({ text: body }, body, { narration: true, cues: false }, voice); if (n.by === 'none') return; setOn(true); void narrate(n, String).then(() => setOn(false)); };
  return <section className="audio-block" aria-label={`Áudio: ${title}`}><strong>{title}</strong>{url && !failed ? <audio controls preload="none" src={url} onError={() => setFailed(true)} onPlay={() => stopSound()} /> : null}{failed ? <p className="small muted" role="status">O áudio não carregou. Acompanhe pelo texto.</p> : null}{(!url || failed) && voice ? <button type="button" className="btn" onClick={listen}>{on ? 'Parar' : 'Ouvir'}</button> : null}<Markdown source={body} /></section>;
}
