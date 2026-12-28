// Tipagem mínima de React usada pelo STUDIUM.
// MOTIVO: o ambiente inicial de desenvolvimento não tinha acesso à rede para instalar
// `@types/react`. Quando houver rede, rode `npm i -D @types/react @types/react-dom`
// e APAGUE este arquivo: as tipagens oficiais são mais completas e precisas.

declare module 'react' {
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactElement
    | ReactNode[];
  export interface ReactElement {
    type: unknown;
    props: unknown;
    key: string | null;
  }
  export type Key = string | number;
  export interface Attributes {
    key?: Key | null;
  }
  export type PropsWithChildren<P = unknown> = P & { children?: ReactNode };
  export type FC<P = Record<string, never>> = (props: P) => ReactNode;
  export type SetStateAction<S> = S | ((prev: S) => S);
  export type Dispatch<A> = (value: A) => void;
  export type EffectCallback = () => void | (() => void);
  export type DependencyList = readonly unknown[];
  export interface RefObject<T> {
    current: T;
  }
  export interface MutableRefObject<T> {
    current: T;
  }

  export function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
  export function useEffect(effect: EffectCallback, deps?: DependencyList): void;
  export function useLayoutEffect(effect: EffectCallback, deps?: DependencyList): void;
  export function useRef<T>(initial: T): MutableRefObject<T>;
  export function useRef<T>(initial: T | null): RefObject<T | null>;
  export function useMemo<T>(factory: () => T, deps: DependencyList): T;
  export function useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: DependencyList): T;
  export function useContext<T>(ctx: Context<T>): T;
  export interface Context<T> {
    Provider: FC<{ value: T; children?: ReactNode }>;
    _currentValue?: T;
  }
  export function createContext<T>(defaultValue: T): Context<T>;
  export function createElement(type: unknown, props?: unknown, ...children: ReactNode[]): ReactElement;
  export class Component<P = unknown, S = unknown> { constructor(props: P); props: P & { children?: ReactNode }; state: S; setState(s: Partial<S>): void; render(): ReactNode }
  export const StrictMode: FC<{ children?: ReactNode }>;
  export const Fragment: FC<{ children?: ReactNode }>;
}

declare module 'react/jsx-runtime' {
  import type { ReactElement, ReactNode } from 'react';
  export const Fragment: unique symbol;
  export function jsx(type: unknown, props: unknown, key?: string): ReactElement;
  export function jsxs(type: unknown, props: unknown, key?: string): ReactElement;
  export namespace JSX {
    type Element = ReactElement;
    interface ElementChildrenAttribute {
      children: unknown;
    }
    interface IntrinsicAttributes {
      key?: string | number | null;
    }
    interface IntrinsicElements {
      // Elementos HTML/SVG aceitam atributos livres; o rigor fica nos componentes próprios.
      [tag: string]: Record<string, unknown> & { children?: ReactNode };
    }
  }
}

declare module 'react-dom/client' {
  import type { ReactNode } from 'react';
  export function createRoot(container: Element | DocumentFragment): {
    render(children: ReactNode): void;
    unmount(): void;
  };
}
