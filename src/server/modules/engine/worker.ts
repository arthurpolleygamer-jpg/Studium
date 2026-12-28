/** Leitura e reconhecimento em processo separado: um arquivo malicioso ou enorme nunca trava o app dos estudantes. Não acessa o banco. */
import { parentPort, workerData } from 'node:worker_threads';
import { extractRaw } from './extract';
import { recognize } from './recognize';
import { ExtractError, type Format, type RawBlock } from './types';

export type Job = { op: 'extract'; bytes: Uint8Array; format: Format } | { op: 'recognize'; blocks: RawBlock[]; title: string | null } | { op: 'package'; bytes: Uint8Array };
const run = async (j: Job): Promise<unknown> => (j.op === 'extract' ? extractRaw(j.bytes, j.format) : j.op === 'recognize' ? recognize(j.blocks, j.title) : (await import('../packages/check')).checkPackage(await (await import('../packages/reader')).openPackage(j.bytes)));
run(workerData as Job).then((value) => parentPort!.postMessage({ ok: true, value }), (e: unknown) => parentPort!.postMessage({ ok: false, user: e instanceof ExtractError, message: e instanceof Error ? e.message : 'Erro desconhecido' }));
