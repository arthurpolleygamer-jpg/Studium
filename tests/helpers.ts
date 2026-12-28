import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createApp, type AppDeps } from '../src/server/app';
import { loadConfig, type Config } from '../src/server/config';
import { openDb, type Db } from '../src/server/db/connection';
import { migrate } from '../src/server/db/migrate';
import { goals as contentGoals } from '../src/server/modules/content/enem';
import { enemCurriculum } from '../src/server/modules/content/curriculum';
import { organizeContent } from '../src/server/modules/content/organize';
import { engineQueue } from '../src/server/modules/engine/pipeline';
import { seedContent } from '../src/server/modules/content/seed';

export interface TestServer {
  db: Db;
  config: Config;
  baseUrl: string;
  close(): Promise<void>;
}

/** Sobe o app real em uma porta aleatória com banco em memória. */
export async function startServer(
  overrides: Partial<Config> = {},
  clock: () => Date = () => new Date(),
  extra: Partial<Pick<AppDeps, 'llm' | 'payments'>> = {},
): Promise<TestServer> {
  const config: Config = { ...loadConfig({}), dbPath: ':memory:', ...overrides };
  const db = openDb(config.dbPath);
  migrate(db);
  seedContent(db, contentGoals); organizeContent(db, enemCurriculum);
  const server: http.Server = createApp({ config, db, clock, ...extra });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    db,
    config,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        engineQueue(db).stop();
        server.closeAllConnections();
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

/** Grava uma resposta corrigida direto no registro (cenários de relatório e domínio), cada uma na própria tentativa já concluída. */
export function insertAnswer(db: Db, a: { userId: number; questionId: number; correct: boolean; day: string; at?: string; difficulty?: string; optionCount?: number }): number {
  const at = a.at ?? `${a.day}T12:00:00.000Z`; const q = db.prepare('SELECT q.lesson_id l, l.topic_id t, q.difficulty d FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id = ?').get(a.questionId) as { l: number; t: number; d: string };
  const attempt = Number(db.prepare("INSERT INTO attempts (user_id, kind, lesson_id, started_at, finished_at) VALUES (?, 'lesson', ?, ?, ?)").run(a.userId, q.l, at, at).lastInsertRowid); const ok = a.correct ? 1 : 0;
  return Number(db.prepare(`INSERT INTO answers (attempt_id, user_id, question_id, question_version, node_id, format, response, is_correct, score, difficulty, option_count, answered_at, recorded_at, local_date) VALUES (?, ?, ?, 1, ?, 'multiple_choice', '{"position":0}', ?, ?, ?, ?, ?, ?, ?)`)
    .run(attempt, a.userId, a.questionId, q.t, ok, ok, a.difficulty ?? q.d, a.optionCount ?? 4, at, at, a.day).lastInsertRowid);
}

export function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'studium-test-'));
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** Cliente HTTP de teste que guarda cookies, como um navegador faria. */
export class Client {
  private cookies = new Map<string, string>();
  constructor(private baseUrl: string) {}

  async request<T = any>(method: string, url: string, body?: unknown): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookies.size) {
      headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const res = await fetch(this.baseUrl + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await res.text();
    let parsed: unknown = text;
    if ((res.headers.get('content-type') ?? '').includes('json') && text) parsed = JSON.parse(text);
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  /** Requisição com corpo binário/cabeçalhos livres (upload) ou resposta binária (download). */
  async raw(method: string, url: string, opts: { body?: Uint8Array; headers?: Record<string, string> } = {}): Promise<{ status: number; headers: Headers; bytes: Uint8Array; json: any }> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.baseUrl + url, { method, headers, body: opts.body as any, redirect: 'manual' });
    const bytes = new Uint8Array(await res.arrayBuffer());
    let json: any = null;
    if ((res.headers.get('content-type') ?? '').includes('json') && bytes.length) json = JSON.parse(new TextDecoder().decode(bytes));
    return { status: res.status, headers: res.headers, bytes, json };
  }

  get = <T = any>(url: string) => this.request<T>('GET', url);
  post = <T = any>(url: string, body: unknown = {}) => this.request<T>('POST', url, body);
  put = <T = any>(url: string, body: unknown = {}) => this.request<T>('PUT', url, body);
  delete = <T = any>(url: string) => this.request<T>('DELETE', url);
}

/**
 * Semeia o conteúdo real em um banco de esquema ANTIGO (migração parcial), copiando de um banco
 * completo só as colunas que já existiam em 0002. Mantém ids. Serve aos testes de migração.
 */
export function seedLegacyContent(db: Db): void {
  const full = openDb(':memory:');
  migrate(full);
  seedContent(full, contentGoals);
  const copy = (table: string, cols: string[], from = `SELECT ${cols.join(', ')} FROM ${table} ORDER BY id`) => {
    const rows = full.prepare(from).all() as Record<string, unknown>[];
    const ins = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
    for (const r of rows) ins.run(...cols.map((c) => r[c] as never));
  };
  copy('goals', ['id', 'slug', 'name', 'description', 'available', 'position']);
  // Matérias e tópicos hoje são a árvore curricular + a trilha: remonta o formato antigo a partir delas.
  copy('subjects', ['id', 'goal_id', 'slug', 'name', 'position'], 'SELECT n.id, p.goal_id, n.slug, n.name, x.position FROM path_sections x JOIN learning_paths p ON p.id = x.path_id JOIN curriculum_nodes n ON n.id = x.node_id ORDER BY n.id');
  copy('topics', ['id', 'subject_id', 'slug', 'name', 'description', 'position', 'prerequisite_topic_id'],
    `SELECT t.id, t.subject_id, t.slug, t.name, t.description, a.position, (SELECT b.node_id FROM path_stage_requirements r JOIN path_stages b ON b.id = r.requires_stage_id WHERE r.stage_id = a.id) prerequisite_topic_id
       FROM path_stages a JOIN topics t ON t.id = a.node_id ORDER BY a.id`);
  copy('lessons', ['id', 'topic_id', 'slug', 'title', 'summary', 'position', 'xp_reward']);
  copy('questions', ['id', 'key', 'lesson_id', 'position', 'prompt', 'explanation', 'difficulty', 'source']);
  copy('question_options', ['id', 'question_id', 'position', 'label', 'is_correct']);
  full.close();
}
