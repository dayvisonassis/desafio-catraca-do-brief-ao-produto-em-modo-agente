import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { SessionUser } from '../auth/types.ts';
import type { Queryable } from '../db/pool.ts';
import { sendPage } from '../web/layout.ts';
import { notFoundPage } from '../web/pages/errors.ts';
import { renderManagementPage } from './management.ts';
import { myEventsPage, newEventPage, noticeText } from './pages.ts';
import { findOwnedEvent, listEventsByOrganizer } from './repository.ts';
import { createEvent, type EventRefusal, publishEvent, updateEvent } from './service.ts';
import { EVENT_MESSAGES, type EventFormErrors, type EventFormValues, parseEventForm, readEventForm } from './validation.ts';

type Body = Record<string, unknown>;
type IdParams = { Params: { id: string } };

/**
 * Organizador da sessão. A guarda global de `/organizador` (F01) já recusou visitante e
 * participante antes do roteamento; aqui só se obtém o usuário com o tipo certo. Também usado
 * pelas rotas das features seguintes na página de gestão (F05 em diante).
 */
export function currentOrganizer(request: FastifyRequest): SessionUser {
  const { user } = request;
  if (!user || user.role !== 'organizer') {
    throw new Error('Rota da área de organizador sem sessão de organizador (guarda não aplicada)');
  }
  return user;
}

/** Evento alheio, inexistente ou com id mal formado: a mesma resposta, sem nenhum dado do evento. */
export function sendEventNotFound(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return sendPage(reply, notFoundPage(request.user, EVENT_MESSAGES.notFound), 404);
}

/** Resposta para a recusa de uma ação sobre um evento existente do organizador. */
async function sendRefusal(
  db: Queryable,
  request: FastifyRequest,
  reply: FastifyReply,
  user: SessionUser,
  refusal: EventRefusal,
  values?: EventFormValues,
): Promise<FastifyReply> {
  switch (refusal.reason) {
    case 'not_found':
      return sendEventNotFound(request, reply);
    case 'cancelled': {
      const page = await renderManagementPage(db, { user, event: refusal.event, error: EVENT_MESSAGES.cancelled });
      return sendPage(reply, page, 409);
    }
    case 'capacity': {
      const errors: EventFormErrors = { lotacao: refusal.message };
      return sendPage(reply, await renderManagementPage(db, { user, event: refusal.event, values, errors }), 422);
    }
  }
}

/** Área do organizador: "Meus eventos", criação e a página de gestão de cada evento (R04, R13). */
export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get('/organizador', async (request, reply) => {
    const user = currentOrganizer(request);
    const events = await listEventsByOrganizer(app.db, user.id);
    return sendPage(reply, myEventsPage(user, events));
  });

  app.get('/organizador/eventos/novo', async (request, reply) =>
    sendPage(reply, newEventPage(currentOrganizer(request))),
  );

  app.post('/organizador/eventos', async (request, reply) => {
    const user = currentOrganizer(request);
    const parsed = parseEventForm((request.body ?? {}) as Body, new Date());
    if (!parsed.ok) {
      return sendPage(reply, newEventPage(user, { values: parsed.values, errors: parsed.errors }), 422);
    }
    const id = await createEvent(app.db, user.id, parsed.value);
    return reply.redirect(`/organizador/eventos/${id}?aviso=criado`, 303);
  });

  app.get<IdParams>('/organizador/eventos/:id', async (request, reply) => {
    const user = currentOrganizer(request);
    const event = await findOwnedEvent(app.db, request.params.id, user.id);
    if (!event) return sendEventNotFound(request, reply);
    const notice = noticeText((request.query as Body).aviso);
    return sendPage(reply, await renderManagementPage(app.db, { user, event, notice }));
  });

  app.post<IdParams>('/organizador/eventos/:id/editar', async (request, reply) => {
    const user = currentOrganizer(request);
    const body = (request.body ?? {}) as Body;
    const parsed = parseEventForm(body, new Date());

    if (!parsed.ok) {
      // Dono e estado vêm antes dos erros de campo: evento alheio nunca revela nada.
      const event = await findOwnedEvent(app.db, request.params.id, user.id);
      if (!event) return sendEventNotFound(request, reply);
      if (event.status === 'cancelled') {
        return sendRefusal(app.db, request, reply, user, { ok: false, reason: 'cancelled', event });
      }
      const page = await renderManagementPage(app.db, { user, event, values: parsed.values, errors: parsed.errors });
      return sendPage(reply, page, 422);
    }

    const result = await updateEvent(app.db, user.id, request.params.id, parsed.value);
    if (!result.ok) return sendRefusal(app.db, request, reply, user, result, readEventForm(body));
    return reply.redirect(`/organizador/eventos/${result.event.id}?aviso=salvo`, 303);
  });

  app.post<IdParams>('/organizador/eventos/:id/publicar', async (request, reply) => {
    const user = currentOrganizer(request);
    const result = await publishEvent(app.db, user.id, request.params.id);
    if (!result.ok) return sendRefusal(app.db, request, reply, user, result);
    const target = `/organizador/eventos/${result.event.id}`;
    return reply.redirect(result.changed ? `${target}?aviso=publicado` : target, 303);
  });
}
