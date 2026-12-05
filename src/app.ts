import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import { organizerAreaGuard } from './auth/guards.ts';
import { authRoutes } from './auth/routes.ts';
import { cancellationRoutes } from './cancellation/routes.ts';
import { SESSION_COOKIE, resolveSession } from './auth/sessions.ts';
import type { SessionUser } from './auth/types.ts';
import { checkinRoutes } from './checkin/routes.ts';
import { readGatewayDelayFactor } from './config.ts';
import type { Pool } from './db/pool.ts';
import { eventRoutes } from './events/routes.ts';
import { partnerRoutes } from './partner/routes.ts';
import { showcaseRoutes } from './showcase/routes.ts';
import { sweepIntervalMs } from './tickets/gateway.ts';
import { ticketRoutes } from './tickets/routes.ts';
import { type PaymentWorker, startPaymentWorker } from './tickets/worker.ts';
import { sendPage } from './web/layout.ts';
import { badRequestPage, errorPage, notFoundPage } from './web/pages/errors.ts';
import { webRoutes } from './web/routes.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Pool;
  }
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export interface AppOptions {
  pool: Pool;
  logger?: boolean;
  /** Fator de atraso do gateway simulado; padrão: `CATRACA_GATEWAY_DELAY_FACTOR` (ou 1). */
  gatewayDelayFactor?: number;
  /** Liga o worker de pagamentos (padrão `true`): começa no `onReady`, para no `onClose`. */
  paymentWorker?: boolean;
}

/** Status 4xx de um erro do Fastify (ex.: corpo mal formado), ou `undefined` para os demais. */
function clientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  const { statusCode } = error;
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500 ? statusCode : undefined;
}

export function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?');
}

/** Monta o app: plugins, rotas e respostas de erro (HTML fora de `/api`, JSON dentro). */
export async function buildApp({
  pool,
  logger = false,
  gatewayDelayFactor = readGatewayDelayFactor(),
  paymentWorker = true,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  app.decorate('db', pool);
  app.decorateRequest('user', null);

  // Handlers de 404 e de erro ANTES de registrar as rotas: cada plugin registrado herda o handler
  // vigente no momento do registro (encapsulamento do Fastify).
  app.setNotFoundHandler((request, reply) => {
    if (isApiPath(request.url)) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return sendPage(reply, notFoundPage(request.user), 404);
  });

  app.setErrorHandler((error, request, reply) => {
    const status = clientErrorStatus(error) ?? 500;
    if (status === 500) request.log.error(error);

    if (isApiPath(request.url)) {
      // Rota inexistente continua 404, mesmo que o corpo esteja mal formado. A F04 refina os erros
      // das rotas da API de parceiros conforme o contrato fixo.
      if (request.is404) return reply.code(404).send({ error: 'not_found' });
      if (status < 500) return reply.code(status).send({ error: 'invalid_request' });
      return reply.code(500).send({ error: 'internal_error' });
    }

    if (request.is404) return sendPage(reply, notFoundPage(request.user), 404);
    if (status < 500) return sendPage(reply, badRequestPage(request.user), status);
    return sendPage(reply, errorPage(request.user), 500);
  });

  await app.register(cookie);
  await app.register(formbody);

  // Resolve o usuário da sessão em toda requisição fora da API de parceiros (que usa só a chave).
  app.addHook('onRequest', async (request) => {
    if (isApiPath(request.url)) return;
    request.user = await resolveSession(app.db, request.cookies[SESSION_COOKIE]);
  });
  // Guarda de todo o prefixo /organizador, antes do roteamento (vale também para rotas inexistentes).
  app.addHook('onRequest', organizerAreaGuard);

  await app.register(authRoutes);
  await app.register(eventRoutes);
  await app.register(checkinRoutes);
  await app.register(cancellationRoutes);
  await app.register(showcaseRoutes);
  await app.register(ticketRoutes, { delayFactor: gatewayDelayFactor });
  await app.register(partnerRoutes, { delayFactor: gatewayDelayFactor });
  await app.register(webRoutes);

  // Worker do gateway simulado no processo do app (F03): cada pagamento tem o seu prazo no banco.
  if (paymentWorker) {
    let worker: PaymentWorker | undefined;
    app.addHook('onReady', async () => {
      worker = startPaymentWorker(pool, {
        intervalMs: sweepIntervalMs(gatewayDelayFactor),
        log: (error) => app.log.error({ err: error }, 'Falha ao processar pagamentos do gateway'),
      });
    });
    app.addHook('onClose', async () => {
      await worker?.stop();
    });
  }

  return app;
}
