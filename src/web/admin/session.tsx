import { createContext, createElement, useContext, type ReactElement, type ReactNode } from 'react';
import type { AdminMe } from '../../shared/api';
import type { Who } from './workflow';

export const SessionContext = createContext<{ me: AdminMe; logout: () => void } | null>(null);
export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession fora do provedor');
  return s;
}
export function useWho(): Who {
  const { me } = useSession();
  return { userId: me.user.id, permissions: new Set(me.permissions) };
}

/** Provedor via createElement: a tipagem mínima de React do projeto (react-shim) não tipa Context.Provider em JSX. */
export function SessionProvider(p: { value: { me: AdminMe; logout: () => void }; children: ReactNode }): ReactElement {
  return createElement(SessionContext.Provider, { value: p.value }, p.children);
}
