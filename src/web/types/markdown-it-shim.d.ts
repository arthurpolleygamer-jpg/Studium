// Tipagem mínima do markdown-it (o pacote não traz tipos; @types/markdown-it não está disponível offline).
declare module 'markdown-it' {
  interface Token { type: string; content: string; markup: string; block: boolean; attrs: [string, string][] | null; children: Token[] | null; attrSet(name: string, value: string): void; attrGet(name: string): string | null }
  interface StateInline { src: string; pos: number; posMax: number; push(type: string, tag: string, nesting: number): Token }
  interface StateBlock { src: string; line: number; bMarks: number[]; eMarks: number[]; tShift: number[]; sCount: number[]; blkIndent: number; push(type: string, tag: string, nesting: number): Token; getLines(begin: number, end: number, indent: number, keepLastLF: boolean): string }
  interface MarkdownIt {
    render(src: string): string;
    renderInline(src: string): string;
    set(opts: { breaks?: boolean }): MarkdownIt;
    inline: { ruler: { before(before: string, name: string, fn: (state: StateInline, silent: boolean) => boolean): void } };
    block: { ruler: { before(before: string, name: string, fn: (state: StateBlock, startLine: number, endLine: number, silent: boolean) => boolean, opts?: { alt: string[] }): void } };
    renderer: { rules: Record<string, (tokens: Token[], idx: number, options: unknown, env: unknown, self: unknown) => string>; };
    utils: { escapeHtml(s: string): string };
  }
  const MarkdownItCtor: new (opts?: { html?: boolean; linkify?: boolean; breaks?: boolean; typographer?: boolean }) => MarkdownIt;
  export default MarkdownItCtor;
}
