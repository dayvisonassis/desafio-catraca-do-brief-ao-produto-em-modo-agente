import type { FastifyInstance } from 'fastify';
import { html } from '../lib/html.ts';
import { layout, sendPage } from './layout.ts';

/** Health check e páginas-base. As features seguintes substituem o conteúdo provisório. */
export async function webRoutes(app: FastifyInstance): Promise<void> {
  app.get('/healthz', async (_request, reply) => {
    try {
      await app.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  app.get('/', async (request, reply) =>
    sendPage(
      reply,
      layout({ title: 'Vitrine', user: request.user, body: html`<p>Nenhum evento à venda no momento.</p>` }),
    ),
  );
}
