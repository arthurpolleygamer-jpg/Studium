import http from 'node:http';
import type { Config } from './config';
import type { Db } from './db/connection';
import { HttpError } from './http/errors';
import { Router, makeReadBytes, makeReadJson, type Reply, type RequestContext } from './http/router';
import { serveStatic } from './http/static';
import { registerAnalyticsRoutes } from './modules/analytics/routes';
import { registerAiRoutes } from './modules/ai/routes';
import { registerEngineRoutes } from './modules/engine/routes';
import { registerPackageRoutes } from './modules/packages/routes';
import { FakeLlm } from './modules/ai/fake-llm';
import type { LlmProvider } from './modules/ai/llm';
import { registerBillingRoutes } from './modules/billing/routes';
import { FakeProvider } from './modules/billing/fake-provider';
import type { PaymentProvider } from './modules/billing/provider';
import { registerCurriculumRoutes } from './modules/curriculum/routes';
import { registerCmsRoutes } from './modules/cms/routes';
import { registerAdminRoutes } from './modules/admin/routes';
import { registerAuthRoutes } from './modules/auth/routes';
import { registerContentRoutes } from './modules/content/routes';
import { registerGoalRoutes } from './modules/goals/routes';
import { registerLearningRoutes } from './modules/learning/routes';
import { registerPedagogyRoutes } from './modules/pedagogy/routes';
import { registerReviewRoutes } from './modules/review/routes';
import { registerAccountRoutes } from './modules/account/routes';
import { registerExamRoutes } from './modules/exams/routes';
import { registerFeedbackRoutes } from './modules/feedback/routes';
import { registerStudyRoutes } from './modules/study/routes';

export interface AppDeps {
  config: Config;
  db: Db;
  /** Relógio injetável: os testes controlam "hoje" sem esperar dias reais. */
  clock: () => Date;
  /** Provedor de pagamento (injetável nos testes). Padrão: montado pela configuração. */
  payments?: PaymentProvider | null;
  /** Modelo de IA (injetável nos testes). Padrão: montado pela configuração. */
  llm?: LlmProvider | null;
}

function providerFromConfig(deps: AppDeps): PaymentProvider | null {
  // O provedor de teste só liga com segredo configurado: sem ele ninguém consegue "confirmar" pagamento.
  if (deps.config.billingProvider === 'fake' && deps.config.billingWebhookSecret.length >= 16) return new FakeProvider(deps.config.billingWebhookSecret);
  return null;
}

/** Registra as rotas de cada módulo. Módulos entram aqui conforme as etapas avançam. */
export function buildRouter(deps: AppDeps): Router {
  const router = new Router();

  router.get('/api/health', ({ url }) => ({
    body: { status: 'ok', service: 'studium', time: new Date().toISOString(), path: url.pathname },
  }));

  registerAuthRoutes(router, deps);
  registerAdminRoutes(router, deps);
  registerCmsRoutes(router, deps);
  registerCurriculumRoutes(router, deps);
  registerAnalyticsRoutes(router, deps);
  registerEngineRoutes(router, deps);
  registerPackageRoutes(router, deps);
  registerAiRoutes(router, deps, deps.llm !== undefined ? deps.llm : deps.config.aiProvider === 'fake' ? new FakeLlm() : null);
  const payments = deps.payments !== undefined ? deps.payments : providerFromConfig(deps);
  registerBillingRoutes(router, deps, payments);
  registerAccountRoutes(router, deps, payments);
  registerExamRoutes(router, deps, payments);
  registerGoalRoutes(router, deps);
  registerContentRoutes(router, deps);
  registerLearningRoutes(router, deps);
  registerReviewRoutes(router, deps);
  registerStudyRoutes(router, deps);
  registerFeedbackRoutes(router, deps);
  registerPedagogyRoutes(router, deps);

  return router;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "frame-ancestors 'none'",
  ].join('; '),
};

/** Cria o servidor HTTP. Não escuta porta: quem chama decide (útil para testes). */
export function createApp(deps: AppDeps, router: Router = buildRouter(deps)): http.Server {
  return http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    // Só em produção com HTTPS: o navegador passa a recusar http:// neste endereço por 180 dias.
    if (deps.config.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=15552000');

    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const method = req.method ?? 'GET';

      if (url.pathname.startsWith('/api/')) {
        const found = router.match(method, url.pathname);
        if (!found) throw new HttpError(404, 'not_found', 'Rota não encontrada.');
        if (found === 'method_not_allowed') {
          throw new HttpError(405, 'method_not_allowed', 'Método não permitido.');
        }
        const ctx: RequestContext = {
          req,
          res,
          url,
          params: found.params,
          readJson: makeReadJson(req),
          readBytes: makeReadBytes(req),
        };
        writeReply(res, await found.handler(ctx));
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && serveStatic(deps.config.webDir, url.pathname, res, req.headers)) {
        return;
      }
      throw new HttpError(404, 'not_found', 'Não encontrado.');
    } catch (err) {
      writeError(res, err);
    }
  });
}

function writeReply(res: http.ServerResponse, reply: Reply): void {
  const status = reply.status ?? 200;
  if (reply.bytes !== undefined) {
    res.writeHead(status, { 'Cache-Control': 'private, max-age=3600', ...reply.headers }).end(reply.bytes);
    return;
  }
  if (reply.body === undefined) {
    res.writeHead(status === 200 ? 204 : status, reply.headers).end();
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...reply.headers,
  });
  res.end(JSON.stringify(reply.body));
}

function writeError(res: http.ServerResponse, err: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (err instanceof HttpError) {
    writeReply(res, {
      status: err.status,
      body: { error: { code: err.code, message: err.message, details: err.details } },
    });
    return;
  }
  // Erro inesperado: registra no servidor, nunca vaza detalhes ao cliente.
  console.error('[erro interno]', err);
  writeReply(res, {
    status: 500,
    body: { error: { code: 'internal_error', message: 'Erro interno. Tente novamente.' } },
  });
}
