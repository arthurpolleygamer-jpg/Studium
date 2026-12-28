import { useEffect, useRef } from 'react';

/** Título da aba/leitor de tela por rota. */
export function titleFor(path: string): string {
  const fixed: Record<string, string> = { '/': 'Hoje', '/hoje': 'Hoje', '/trilha': 'Trilha', '/materias': 'Matérias', '/revisar': 'Revisão', '/simulados': 'Simulados', '/perfil': 'Perfil', '/perfil/estatisticas': 'Estatísticas', '/perfil/plano': 'Seu plano', '/perfil/sobre-ia': 'Como usamos IA', '/perfil/configuracoes': 'Configurações', '/perfil/excluir-conta': 'Excluir conta' };
  if (/^\/simulados\/[1-9]\d{0,9}$/.test(path)) return 'Prova · STUDIUM';
  if (/^\/disciplina\/[a-z0-9-]+$/.test(path)) return 'Disciplina · STUDIUM';
  const page = fixed[path] ?? (/^\/licao\/[1-9]\d{0,9}\/questoes$/.test(path) ? 'Questões' : /^\/licao\/[1-9]\d{0,9}\/resumo$/.test(path) ? 'Resumo da lição' : /^\/licao\/[1-9]\d{0,9}$/.test(path) ? 'Lição' : 'Página não encontrada');
  return `${page} · STUDIUM`;
}

/** Sentido da transição: abas principais só esmaecem; ir mais fundo desliza para a frente; subir, para trás. */
const TABS = ['/', '/hoje', '/trilha', '/revisar', '/simulados', '/perfil'];
const depth = (p: string) => (TABS.includes(p) ? 0 : p.startsWith('/licao/') ? p.split('/').length : 1);
export function navKind(from: string, to: string): 'fade' | 'fwd' | 'back' {
  const a = depth(from), b = depth(to); return a === b ? 'fade' : b > a ? 'fwd' : 'back';
}

/** Leva o foco ao elemento quando `key` muda (não na montagem): sem isto, trocar o conteúdo joga o foco do teclado para o topo da página. */
export function useRefocus<T extends { focus(): void }>(key: unknown) {
  const ref = useRef<T | null>(null); const prev = useRef(key);
  useEffect(() => { if (prev.current !== key) { prev.current = key; ref.current?.focus(); } }, [key]);
  return ref;
}

interface TabItem<V extends string> { value: V; label: string }
type KeyEv = { key: string; preventDefault(): void };
/** Abas acessíveis: Tab entra na aba ativa; setas, Home e End trocam. O painel usa id `${id}-panel` e aria-labelledby `${id}-tab-${value}`. */
export function Tabs<V extends string>({ id, label, items, value, onChange, listClass, tabClass }: { id: string; label: string; items: TabItem<V>[]; value: V; onChange: (v: V) => void; listClass: string; tabClass: string }) {
  const list = useRef<HTMLDivElement | null>(null);
  // Lista que rola para o lado: a aba ativa precisa estar à vista (sem mexer na rolagem da página).
  useEffect(() => { const box = list.current; const el = document.getElementById(`${id}-tab-${value}`); if (box && el && box.scrollWidth > box.clientWidth) box.scrollTo({ left: el.offsetLeft - box.offsetLeft - (box.clientWidth - el.offsetWidth) / 2 }); }, [value]);
  function onKeyDown(e: KeyEv) {
    const i = items.findIndex((x) => x.value === value); const n = items.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    const next = items[to]; if (!next) return;
    e.preventDefault(); onChange(next.value); document.getElementById(`${id}-tab-${next.value}`)?.focus();
  }
  return (
    <div ref={list} className={listClass} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((x) => { const on = x.value === value; return <button key={x.value} type="button" role="tab" id={`${id}-tab-${x.value}`} aria-controls={`${id}-panel`} aria-selected={on} tabIndex={on ? 0 : -1} className={on ? `${tabClass} on` : tabClass} onClick={() => onChange(x.value)}>{x.label}</button>; })}
    </div>
  );
}
