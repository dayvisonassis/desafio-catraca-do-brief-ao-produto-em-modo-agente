import type { FastifyInstance } from 'fastify';
import { findOnSaleEvent, listOnSaleEvents } from '../events/repository.ts';
import { EVENT_MESSAGES } from '../events/validation.ts';
import { sendPage } from '../web/layout.ts';
import { notFoundPage } from '../web/pages/errors.ts';
import { publicEventPage, showcasePage } from './pages.ts';

/**
 * Vitrine e página pública (R02): só evento publicado e não cancelado. Rascunho, cancelado,
 * inexistente e id mal formado respondem "Evento não encontrado", para qualquer sessão.
 */
export async function showcaseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (request, reply) => sendPage(reply, showcasePage(request.user, await listOnSaleEvents(app.db))));

  app.get<{ Params: { id: string } }>('/eventos/:id', async (request, reply) => {
    const event = await findOnSaleEvent(app.db, request.params.id);
    if (!event) return sendPage(reply, notFoundPage(request.user, EVENT_MESSAGES.notFound), 404);
    return sendPage(reply, publicEventPage(request.user, event));
  });
}
