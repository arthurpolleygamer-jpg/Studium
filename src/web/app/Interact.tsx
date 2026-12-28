/** Resposta dos tipos de questão além da múltipla escolha. Só coleta e mostra: quem corrige é o servidor. */
import { useState } from 'react';
import type { AnswerFeedback, AttemptQuestion } from '../../shared/api';
import { describeSolution, FORMAT_NAME, type Interaction, type InteractionResponse, type PublicInteraction } from '../../shared/interactions';
import { RichText } from './RichText';

const HELP: Record<PublicInteraction['format'], string> = { multiple_select: 'Marque todas as corretas.', true_false: 'A afirmação é verdadeira ou falsa?', numeric: 'Digite o número.', short_text: 'Responda em poucas palavras.', fill_blanks: 'Complete as lacunas.', matching: 'Escolha um item da lista e toque no par dele.', ordering: 'Use as setas para pôr na ordem certa.', open_text: 'Escreva com as suas palavras.' };
type P = { q: AttemptQuestion; value: InteractionResponse | null; fb: AnswerFeedback | null; onChange: (r: InteractionResponse | null) => void };
export function Interact(p: P) {
  const v = p.q.interaction!; const Kind = { multiple_select: Many, true_false: TrueFalse, numeric: Field, short_text: Field, fill_blanks: Blanks, matching: Match, ordering: Order, open_text: Essay }[v.format];
  return <div data-q={p.q.id} data-format={v.format}><p className="muted small para">{HELP[v.format]}</p><div role="group" aria-label={FORMAT_NAME[v.format]}><Kind {...p} /></div></div>;
}
const mark = (ok: boolean | null) => (ok === null ? null : <span className="sr-only">{ok ? ' (certo)' : ' (errado)'}</span>); const tone = (ok: boolean | null) => (ok === null ? '' : ok ? ' correct' : ' wrong'); const sol = <F extends Interaction['format']>(fb: AnswerFeedback | null, f: F) => (fb?.solution?.format === f ? (fb.solution as Extract<Interaction, { format: F }>) : null);

function Many({ q, value, fb, onChange }: P) {
  const v = q.interaction as Extract<PublicInteraction, { format: 'multiple_select' }>; const on = new Set(value && 'positions' in value ? value.positions : []); const s = sol(fb, 'multiple_select');
  return <div className="opts">{v.options.map((o, i) => { const right = s ? s.correct.includes(i) : null; const cls = right === null ? (on.has(i) ? ' on' : '') : right ? ' correct' : on.has(i) ? ' wrong' : ''; return <button key={i} type="button" className={`opt${cls}`} role="checkbox" aria-checked={on.has(i)} disabled={fb !== null} onClick={() => { const n = new Set(on); if (n.has(i)) n.delete(i); else n.add(i); onChange(n.size ? { positions: [...n].sort((a, b) => a - b) } : null); }}><span className="opt-letter">{on.has(i) ? '✓' : ''}</span><RichText source={o} inline />{right === null ? null : <span className="sr-only">{right ? ' (correta)' : ' (não é correta)'}</span>}</button>; })}</div>;
}
function TrueFalse({ value, fb, onChange }: P) {
  const got = value && 'value' in value && typeof value.value === 'boolean' ? value.value : null; const s = sol(fb, 'true_false');
  return <div className="opts">{[true, false].map((x) => { const ok = s ? (s.value === x ? true : got === x ? false : null) : null; return <button key={String(x)} type="button" className={`opt${s ? tone(ok) : got === x ? ' on' : ''}`} aria-pressed={got === x} disabled={fb !== null} onClick={() => onChange({ value: x })}><span className="opt-letter">{x ? 'V' : 'F'}</span><span>{x ? 'Verdadeiro' : 'Falso'}</span>{mark(ok)}</button>; })}</div>;
}
function Field({ q, value, fb, onChange }: P) {
  const v = q.interaction!; const num = v.format === 'numeric'; const t = value && 'raw' in value ? value.raw : value && 'text' in value ? value.text : '';
  return <div className="ans-unit"><input className="input" name="answer" aria-label="Sua resposta" inputMode={num ? 'decimal' : 'text'} autoComplete="off" autoCapitalize="off" maxLength={num ? 60 : 300} value={t} disabled={fb !== null} onChange={(e: { target: { value: string } }) => { const x = e.target.value; onChange(x.trim() ? (num ? { raw: x } : { text: x }) : null); }} />{v.format === 'numeric' && v.unit ? <span className="strong">{v.unit}</span> : null}</div>;
}
function Blanks({ q, value, fb, onChange }: P) {
  const n = (q.interaction as { count: number }).count; const b = value && 'blanks' in value ? value.blanks : Array.from({ length: n }, () => '');
  return <>{Array.from({ length: n }, (_, i) => <label key={i} className="ans-field"><span className="small strong">Lacuna {i + 1}</span><input className="input" name={`blank${i}`} autoComplete="off" autoCapitalize="off" maxLength={200} value={b[i] ?? ''} disabled={fb !== null} onChange={(e: { target: { value: string } }) => { const x = b.map((y, k) => (k === i ? e.target.value : y)); onChange(x.some((y) => y.trim()) ? { blanks: x } : null); }} /></label>)}</>;
}
function Match({ q, value, fb, onChange }: P) {
  const v = q.interaction as Extract<PublicInteraction, { format: 'matching' }>; const m = new Map(value && 'pairs' in value ? value.pairs : []); const [at, setAt] = useState(0); const s = sol(fb, 'matching');
  const put = (r: number) => { const n = new Map(m); n.set(at, r); onChange({ pairs: [...n].sort((a, b) => a[0] - b[0]) }); const next = v.left.findIndex((_, i) => !n.has(i)); if (next >= 0) setAt(next); };
  return <><div className="opts">{v.left.map((l, i) => { const r = m.get(i); const ok = s ? r !== undefined && s.right[r] === s.right[s.pairs[i]!] : null; return <button key={i} type="button" className={`opt match-row${s ? tone(ok) : at === i ? ' on' : ''}`} aria-pressed={at === i} disabled={fb !== null} onClick={() => setAt(i)}><span className="side"><RichText source={l} inline /></span><span aria-hidden="true">→</span><span className="slot">{r === undefined ? <span className="muted">escolher</span> : <RichText source={v.right[r]!} inline />}</span>{mark(ok)}</button>; })}</div>
    {fb ? null : <div className="match-bank" role="group" aria-label={`Pares para o item ${at + 1}`}>{v.right.map((r, i) => <button key={i} type="button" className={`opt${[...m.values()].includes(i) ? ' used' : ''}`} onClick={() => put(i)}><RichText source={r} inline /></button>)}</div>}</>;
}
function Order({ q, value, fb, onChange }: P) {
  const v = q.interaction as Extract<PublicInteraction, { format: 'ordering' }>; const o = value && 'order' in value ? value.order : v.items.map((_, i) => i); const s = sol(fb, 'ordering');
  const move = (i: number, d: -1 | 1) => { const n = [...o]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; onChange({ order: n }); };
  return <ol className="opts" style={{ listStyle: 'none', padding: 0, margin: 0 }}>{o.map((x, i) => { const ok = s ? s.items[s.order[i]!] === v.items[x] : null; return <li key={x} className="order-row"><div className={`opt${tone(ok)}`}><span className="opt-letter">{i + 1}</span><RichText source={v.items[x]!} inline />{mark(ok)}</div>{fb ? null : <div className="order-btns"><button type="button" aria-label={`Subir o item ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button><button type="button" aria-label={`Descer o item ${i + 1}`} disabled={i === o.length - 1} onClick={() => move(i, 1)}>↓</button></div>}</li>; })}</ol>;
}
function Essay({ value, fb, onChange }: P) { return <textarea className="input" name="answer" aria-label="Sua resposta" rows={7} maxLength={10_000} value={value && 'text' in value ? value.text : ''} disabled={fb !== null} onChange={(e: { target: { value: string } }) => onChange(e.target.value.trim() ? { text: e.target.value } : null)} />; }

/** A resposta certa, quando a pessoa errou, e quanto ela acertou. */
export function Solution({ fb }: { fb: AnswerFeedback }) {
  if (!fb.solution || fb.pending || fb.solution.format === 'open_text' || fb.correct) return null;
  return <div className="small solution">{fb.score ? <p className="strong" style={{ margin: 0 }}>Você acertou {Math.round(fb.score * 100)}%.</p> : null}<span className="strong">Resposta certa: </span><RichText source={describeSolution(fb.solution)} inline /></div>;
}
/** Discursiva: a pessoa compara com o modelo e diz como foi. */
export function SelfGrade({ fb, busy, onGrade }: { fb: AnswerFeedback; busy: boolean; onGrade: (ok: boolean) => void }) {
  if (fb.solution?.format !== 'open_text') return null; const s = fb.solution;
  return <div className="small"><p className="strong" style={{ margin: 0 }}>Uma resposta esperada</p><RichText source={s.expected} breaks />{s.criteria.length ? <><p className="strong" style={{ margin: '8px 0 0' }}>Confira se a sua tem</p><ul style={{ margin: '4px 0 10px', paddingLeft: 20 }}>{s.criteria.map((c, i) => <li key={i}><RichText source={c} inline /></li>)}</ul></> : null}
    {fb.pending ? <div className="row"><button type="button" className="btn grow" disabled={busy} onClick={() => onGrade(false)}>Faltou algo</button><button type="button" className="btn btn-primary grow" disabled={busy} onClick={() => onGrade(true)}>Cobri o essencial</button></div> : null}</div>;
}
