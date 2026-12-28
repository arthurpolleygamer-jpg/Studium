import { useEffect, useState } from 'react';
import { DATA_CHANGED, SESSION_LOST, get } from '../shared/http';

/**
 * Leituras com memória: voltar a uma tela já vista mostra o conteúdo na hora e confere com o servidor em seguida.
 * Qualquer gravação (resposta, configuração, sair...) esvazia tudo, então nunca aparece número velho depois de estudar nem dado de outra conta.
 */
const seen = new Map<string, unknown>(); const flying = new Map<string, Promise<unknown>>(); let era = 0;
const forget = () => { era++; seen.clear(); flying.clear(); };
window.addEventListener(DATA_CHANGED, forget); window.addEventListener(SESSION_LOST, forget);

/** Busca sempre no servidor; pedidos iguais ao mesmo tempo viram um só. */
export function load<T>(path: string): Promise<T> {
  const same = flying.get(path); if (same) return same as Promise<T>;
  const mine = era; const p = get<T>(path).then((v) => { if (mine === era) seen.set(path, v); return v; }).finally(() => { if (flying.get(path) === p) flying.delete(path); });
  flying.set(path, p); return p;
}

export function useData<T>(path: string | null): { data: T | null; failed: boolean } {
  const [s, set] = useState<{ path: string | null; data: T | null; failed: boolean }>(() => ({ path, data: path === null ? null : (seen.get(path) as T | undefined) ?? null, failed: false }));
  useEffect(() => {
    if (path === null) return; let live = true; const old = (seen.get(path) as T | undefined) ?? null; if (s.path !== path) set({ path, data: old, failed: false });
    load<T>(path).then((data) => { if (live) set({ path, data, failed: false }); }).catch(() => { if (live) set((c) => ({ path, data: c.path === path ? c.data : old, failed: true })); });
    return () => { live = false; };
  }, [path]);
  return s.path === path ? { data: s.data, failed: s.failed } : { data: null, failed: false };
}
