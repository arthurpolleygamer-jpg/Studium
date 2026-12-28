import type { ReactNode } from 'react';
export * from '../shared/ui';

export interface Row { key: string | number; cells: ReactNode[] }
/**
 * Tabela que vira lista de cartões no celular. Os papéis ARIA são explícitos porque `display:block` (celular)
 * faz navegadores descartarem a semântica de tabela. `title`: coluna que serve de título do cartão.
 */
export function Table({ label, head, rows, title = 0 }: { label: string; head: string[]; rows: Row[]; title?: number }) {
  return (
    <table className="table" role="table" aria-label={label}>
      <thead role="rowgroup"><tr role="row">{head.map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows.map((r) => (
        <tr key={r.key} role="row">{r.cells.map((c, i) => <td key={i} role="cell" data-label={head[i]} className={i === title ? 'cell-title' : head[i] === 'Ações' ? 'cell-actions' : undefined}>{c}</td>)}</tr>
      ))}</tbody>
    </table>
  );
}
/** Grupo de filtros em que só um vale por vez. O selecionado é anunciado (aria-pressed), não só colorido. */
export function Filters({ label, items, value, onChange }: { label: string; items: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="chips" role="group" aria-label={label}>{items.map(([v, l]) => <button type="button" key={v} className={`chip ${value === v ? 'on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
