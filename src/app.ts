import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type { SessionUser } from './auth/types.ts';
import type { Pool } from './db/pool.ts';
import { sendPage } from './web/layout.ts';
import { errorPage, notFoundPage } from './web/pages/errors.ts';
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
}

export function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?');
}

/** Monta o app: plugins, rotas e respostas de erro (HTML fora de `/api`, JSON dentro). */
export async function buildApp({ pool, logger = false }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  app.decorate('db', pool);
  app.decorateRequest('user', null);

  await app.register(cookie);
  await app.register(formbody);
  await app.register(webRoutes);

  app.setNotFoundHandler((request, reply) => {
    if (isApiPath(request.url)) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return sendPage(reply, notFoundPage(request.user), 404);
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error);
    if (isApiPath(request.url)) {
      return reply.code(500).send({ error: 'internal_error' });
    }
    return sendPage(reply, errorPage(request.user), 500);
  });

  return app;
}
