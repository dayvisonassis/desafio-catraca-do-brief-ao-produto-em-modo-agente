import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/guards.ts';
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

  // Vitrine provisória (F02 substitui).
  app.get('/', async (request, reply) =>
    sendPage(
      reply,
      layout({ title: 'Vitrine', user: request.user, body: html`<p>Nenhum evento à venda no momento.</p>` }),
    ),
  );

  // "Meus eventos" provisório (F02 substitui). A guarda global de /organizador já filtrou o acesso.
  app.get('/organizador', async (request, reply) =>
    sendPage(
      reply,
      layout({ title: 'Meus eventos', user: request.user, body: html`<p>Você ainda não tem eventos.</p>` }),
    ),
  );

  // "Meus ingressos" provisório (F03 substitui).
  app.get('/meus-ingressos', { preHandler: requireUser }, async (request, reply) =>
    sendPage(
      reply,
      layout({ title: 'Meus ingressos', user: request.user, body: html`<p>Você ainda não tem ingressos.</p>` }),
    ),
  );
}
