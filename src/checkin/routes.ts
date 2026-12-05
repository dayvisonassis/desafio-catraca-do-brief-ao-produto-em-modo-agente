import type { FastifyInstance } from 'fastify';
import { renderManagementPage } from '../events/management.ts';
import { findOwnedEvent } from '../events/repository.ts';
import { currentOrganizer, sendEventNotFound } from '../events/routes.ts';
import { sendPage } from '../web/layout.ts';
import { checkInTicket } from './service.ts';

type Body = Record<string, unknown>;
type IdParams = { Params: { id: string } };

/**
 * Check-in na página de gestão (R10). A guarda global de `/organizador` (F01) já recusou visitante e
 * participante; o dono do evento é conferido no serviço, na mesma transação do registro.
 */
export async function checkinRoutes(app: FastifyInstance): Promise<void> {
  // Registrar entrada: responde a própria página de gestão, com o resultado na seção de check-in.
  app.post<IdParams>('/organizador/eventos/:id/checkin', async (request, reply) => {
    const user = currentOrganizer(request);
    const body = (request.body ?? {}) as Body;
    const result = await checkInTicket(app.db, { organizerId: user.id, eventId: request.params.id, code: body.codigo });
    if (!result.ok) return sendEventNotFound(request, reply);

    const page = await renderManagementPage(app.db, { user, event: result.event, checkin: result.reply });
    return sendPage(reply, page, result.reply === 'empty' ? 422 : 200);
  });

  // Endereço da ação aberto direto (copiado depois de uma leitura, ou o `next` do login): volta à gestão.
  app.get<IdParams>('/organizador/eventos/:id/checkin', async (request, reply) => {
    const user = currentOrganizer(request);
    const event = await findOwnedEvent(app.db, request.params.id, user.id);
    if (!event) return sendEventNotFound(request, reply);
    return reply.redirect(`/organizador/eventos/${event.id}`, 303);
  });
}
