/** O que nenhum texto de conteúdo pode ter. Arquivo próprio para o esquema das animações não depender do validador geral. */
export interface Problem { field: string; message: string }
/** HTML ativo em Markdown: recusado aqui; o cliente ainda sanitiza (defesa em profundidade). */
export const DANGEROUS = /<\s*\/?\s*(script|iframe|object|embed|style|link|meta|form|svg|base)\b|javascript\s*:|data\s*:\s*text\/html|<[^>]*\bon[a-z]+\s*=/i;
