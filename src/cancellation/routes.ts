import type { FastifyInstance } from 'fastify';
import { renderManagementPage } from '../events/management.ts';
import { findOwnedEvent } from '../events/repository.ts';
import { currentOrganizer, sendEventNotFound } from '../events/routes.ts';
import { sendPage } from '../web/layout.ts';
import { CANCELLATION_MESSAGES, canCancel } from './rules.ts';
import { cancelEvent } from './service.ts';

type IdParams = { Params: { id: string } };

/**
 * Cancelamento na página de gestão (R04, R11, R13). A guarda global de `/organizador` (F01) já
 * recusou visitante e participante; o dono é conferido em cada rota (evento alheio, inexistente ou
 * id mal formado → "Evento não encontrado", sem nenhum dado). Duas etapas, sem script nem caixa de
 * diálogo do navegador: `GET …/cancelar` mostra a confirmação na própria gestão, sem mudar nada;
 * `POST …/cancelar` cancela, decidindo pelo estado do banco sob a trava (sem campo de versão: uma
 * página carregada antes cancela também as compras feitas depois dela).
 */
export async function cancellationRoutes(app: FastifyInstance): Promise<void> {
  app.get<IdParams>('/organizador/eventos/:id/cancelar', async (request, reply) => {
    const user = currentOrganizer(request);
    const event = await findOwnedEvent(app.db, request.params.id, user.id);
    if (!event) return sendEventNotFound(request, reply);
    if (!canCancel(event.status)) return reply.redirect(`/organizador/eventos/${event.id}`, 303);
    return sendPage(reply, await renderManagementPage(app.db, { user, event, confirmCancellation: true }));
  });

  app.post<IdParams>('/organizador/eventos/:id/cancelar', async (request, reply) => {
    const user = currentOrganizer(request);
    const result = await cancelEvent(app.db, user.id, request.params.id);
    if (!result.ok) {
      if (result.reason === 'not_found') return sendEventNotFound(request, reply);
      const page = await renderManagementPage(app.db, {
        user,
        event: result.event,
        error: CANCELLATION_MESSAGES.notPublished,
      });
      return sendPage(reply, page, 409);
    }
    return reply.redirect(`/organizador/eventos/${result.event.id}?aviso=cancelado`, 303);
  });
}
