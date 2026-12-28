import { useEffect, useRef } from 'react';

const ASK = 'Há alterações que não foram salvas. Sair mesmo assim?';
/**
 * Protege o trabalho nos editores: avisa ao fechar a aba, recarregar ou clicar num link do painel com alterações por salvar.
 * Não cobre o botão Voltar do navegador dentro do painel (o endereço já mudou quando o evento chega).
 */
export function useUnsaved(form: unknown, ready: boolean) {
  const base = useRef<string | null>(null); const now = JSON.stringify(form); const cur = useRef(now); cur.current = now;
  if (ready && base.current === null) base.current = now;
  const dirty = () => base.current !== null && base.current !== cur.current;
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (dirty()) e.preventDefault(); };
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || !(e.target instanceof Element)) return;
      if (e.target.closest('a[href^="/admin"]') && dirty() && !confirm(ASK)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', unload); document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, []);
  return { saved: () => { base.current = cur.current; }, mayLeave: () => !dirty() || confirm(ASK) };
}
