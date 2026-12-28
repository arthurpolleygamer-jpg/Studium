/**
 * Contrato com o modelo de linguagem. Independente de fornecedor: trocar de provedor = nova implementação.
 * A saída do modelo é SEMPRE tratada como texto não confiável: só vira dado depois de validada (generate.ts)
 * e só vira conteúdo publicado depois de revisão humana.
 */
export interface LlmRequest { system: string; user: string; maxTokens: number; signal?: AbortSignal }
export interface LlmResponse { text: string; inputTokens: number; outputTokens: number }
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** true = provedor de teste: o que ele escreve NUNCA pode ser publicado. */
  readonly sandbox: boolean;
  generate(req: LlmRequest): Promise<LlmResponse>;
}
