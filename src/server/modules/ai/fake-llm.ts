import type { LlmProvider, LlmRequest, LlmResponse } from './llm';

/** Provedor de TESTE: devolve questões de marcação ("[TESTE]"), determinísticas, sem conteúdo real. Nunca publicável. */
export class FakeLlm implements LlmProvider {
  readonly name = 'fake'; readonly model = 'fake-1'; readonly sandbox = true;
  calls: LlmRequest[] = [];
  async generate(req: LlmRequest): Promise<LlmResponse> {
    this.calls.push(req);
    const n = Number(/QUANTIDADE:\s*(\d+)/.exec(req.user)?.[1] ?? 1);
    const questions = Array.from({ length: n }, (_, i) => ({
      prompt: `[TESTE] Questão de marcação ${i + 1}: qual alternativa é a correta?`,
      options: [`[TESTE] opção A${i}`, `[TESTE] opção B${i}`, `[TESTE] opção C${i}`, `[TESTE] opção D${i}`],
      correct: i % 4,
      explanation: '[TESTE] Explicação de marcação: o raciocínio correto leva à opção indicada.',
    }));
    const text = JSON.stringify({ questions });
    return { text, inputTokens: Math.ceil((req.system.length + req.user.length) / 4), outputTokens: Math.ceil(text.length / 4) };
  }
}
