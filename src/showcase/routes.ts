import type { FastifyInstance } from 'fastify';
import { EVENT_MESSAGES } from '../events/validation.ts';
import { purchaseArea, soldOutBadge } from '../tickets/pages.ts';
import { findOnSaleEventWithSeats, listOnSaleEventsWithSeats } from '../tickets/seats.ts';
import { sendPage } from '../web/layout.ts';
import { notFoundPage } from '../web/pages/errors.ts';
import { publicEventPage, showcasePage } from './pages.ts';

/**
 * Vitrine e página pública (R02): só evento publicado e não cancelado. Rascunho, cancelado,
 * inexistente e id mal formado respondem "Evento não encontrado", para qualquer sessão. Evento sem
 * vaga continua na vitrine, com "Ingressos esgotados" (R07); a página pública mostra as vagas
 * disponíveis (R05) e a área de compra conforme quem está logado (F03).
 */
export async function showcaseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (request, reply) => {
    const events = await listOnSaleEventsWithSeats(app.db);
    return sendPage(reply, showcasePage(request.user, events, (event) => (event.availableSeats <= 0 ? soldOutBadge() : '')));
  });

  app.get<{ Params: { id: string } }>('/eventos/:id', async (request, reply) => {
    const event = await findOnSaleEventWithSeats(app.db, request.params.id);
    if (!event) return sendPage(reply, notFoundPage(request.user, EVENT_MESSAGES.notFound), 404);
    const area = purchaseArea(request.user, event, event.availableSeats);
    return sendPage(reply, publicEventPage(request.user, event, area, event.availableSeats));
  });
}
