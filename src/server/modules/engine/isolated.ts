import { Worker } from 'node:worker_threads';
import { ExtractError, type Format, type RawBlock, type RawDocument, type Recognition } from './types';
import type { Job } from './worker';

export const JOB_TIMEOUT_MS = 120_000;
const running = new Set<Worker>();
export function runIsolated(job: Job, timeout = JOB_TIMEOUT_MS): Promise<unknown> {
  return new Promise((resolve, reject) => {
    // `tsx` precisa ser registrado de novo dentro do worker; a memória é limitada para o app não cair junto.
    const w = new Worker(`import('tsx/esm/api').then((t) => { t.register(); return import(${JSON.stringify(new URL('./worker.ts', import.meta.url).href)}); });`, { eval: true, workerData: job, resourceLimits: { maxOldGenerationSizeMb: 768 }, execArgv: ['--disable-warning=ExperimentalWarning'], stdout: true, stderr: true });
    running.add(w); let done = false;
    const finish = (fn: () => void) => { if (done) return; done = true; clearTimeout(timer); running.delete(w); void w.terminate(); fn(); };
    const timer = setTimeout(() => finish(() => reject(new ExtractError('O arquivo demorou demais para ser lido. Divida em partes menores.'))), timeout);
    w.once('message', (m: { ok: boolean; value?: unknown; user?: boolean; message?: string }) => finish(() => (m.ok ? resolve(m.value) : reject(m.user ? new ExtractError(m.message!) : new Error(m.message)))));
    w.once('error', (e: Error & { code?: string }) => finish(() => reject(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new ExtractError('O arquivo exige memória demais para ser lido. Divida em partes menores.') : e)));
    w.once('exit', () => finish(() => reject(new Error('A leitura foi interrompida.'))));
  });
}
export const extractIsolated = (bytes: Uint8Array, format: Format, timeout?: number) => runIsolated({ op: 'extract', bytes, format }, timeout) as Promise<RawDocument>;
export const recognizeIsolated = (blocks: RawBlock[], title: string | null) => runIsolated({ op: 'recognize', blocks, title }) as Promise<Recognition>;
export const stopWorkers = (): void => { for (const w of running) void w.terminate(); };
