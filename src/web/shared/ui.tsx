import type { ReactNode } from 'react';

type Ev = { target: { value: string; checked?: boolean } };

export function Banner({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: ReactNode }) {
  return <div className={`banner banner-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint ? <span className="field-hint">{hint}</span> : null}</label>;
}
export function TextInput(p: { value: string; onChange: (v: string) => void; type?: string; autoComplete?: string; maxLength?: number; required?: boolean; name?: string; 'aria-label'?: string }) {
  return <input className="input" name={p.name} type={p.type ?? 'text'} value={p.value} autoComplete={p.autoComplete} maxLength={p.maxLength} required={p.required} aria-label={p['aria-label']}
    onChange={(e: Ev) => p.onChange(e.target.value)} />;
}
export function TextArea(p: { value: string; onChange: (v: string) => void; rows?: number; maxLength?: number; name?: string; 'aria-label'?: string }) {
  return <textarea className="input" aria-label={p['aria-label']} name={p.name} rows={p.rows ?? 4} value={p.value} maxLength={p.maxLength} onChange={(e: Ev) => p.onChange(e.target.value)} />;
}
export function Select(p: { value: string; onChange: (v: string) => void; children: ReactNode; name?: string; 'aria-label'?: string }) {
  return <select className="input" aria-label={p['aria-label']} name={p.name} value={p.value} onChange={(e: Ev) => p.onChange(e.target.value)}>{p.children}</select>;
}
export function Button(p: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger'; type?: 'button' | 'submit'; disabled?: boolean; 'aria-label'?: string }) {
  return <button type={p.type ?? 'button'} className={`btn btn-${p.kind ?? 'ghost'}`} disabled={p.disabled} aria-label={p['aria-label']} onClick={p.onClick}>{p.children}</button>;
}
export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <span className={`badge badge-${status}`}>{label}</span>;
}
export const Loading = () => <p className="muted loading" role="status">Carregando…</p>;
