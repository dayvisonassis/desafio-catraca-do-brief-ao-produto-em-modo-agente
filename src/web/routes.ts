import type { FastifyInstance } from 'fastify';

/** Health check. ("Meus ingressos" é da F03, em `src/tickets/routes.ts`.) */
export async function webRoutes(app: FastifyInstance): Promise<void> {
  app.get('/healthz', async (_request, reply) => {
    try {
      await app.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
}
