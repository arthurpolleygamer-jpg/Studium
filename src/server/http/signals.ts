import { z } from 'zod';
import type { AnswerSignals } from '../../shared/api';

/** Sinais opcionais de autoavaliação e tempo. Não verificados: só alimentam indicadores. */
export const signalsShape = {
  confidence: z.enum(['chute', 'duvida', 'certeza']).optional(),
  elapsedMs: z.number().int().min(0).max(3_600_000).optional(),
};

/** Extrai só os sinais (sem `undefined` explícito) de um corpo já validado. */
export function signalsOf(input: {
  confidence?: AnswerSignals['confidence'] | undefined;
  elapsedMs?: number | undefined;
}): AnswerSignals {
  const out: AnswerSignals = {};
  if (input.confidence !== undefined) out.confidence = input.confidence;
  if (input.elapsedMs !== undefined) out.elapsedMs = input.elapsedMs;
  return out;
}
