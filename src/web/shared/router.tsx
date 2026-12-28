import { useEffect, useState, type ReactNode } from 'react';
export { matchPath } from './match-path';

export function navigate(path: string): void {
  if (location.pathname + location.search === path) return;
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0); // tela nova começa no topo (voltar/avançar mantém a posição do navegador)
}
/** Parte `?filtro=...` do endereço, reativa: sem isto, trocar só o filtro não redesenha a tela. */
export function useLocationSearch(): string {
  const [q, setQ] = useState(location.search);
  useEffect(() => {
    const on = () => setQ(location.search);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return q;
}
export function useLocationPath(): string {
  const [p, setP] = useState(location.pathname);
  useEffect(() => {
    const on = () => setP(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return p;
}
export function Link({ to, children, className, 'aria-current': ariaCurrent, 'aria-label': ariaLabel }: { to: string; children: ReactNode; className?: string; 'aria-current'?: 'page'; 'aria-label'?: string }) {
  return <a href={to} className={className} aria-current={ariaCurrent} aria-label={ariaLabel} onClick={(e: { preventDefault(): void; metaKey: boolean; ctrlKey: boolean; button: number }) => {
    if (e.metaKey || e.ctrlKey || e.button !== 0) return; // abrir em nova aba continua funcionando
    e.preventDefault(); navigate(to);
  }}>{children}</a>;
}
