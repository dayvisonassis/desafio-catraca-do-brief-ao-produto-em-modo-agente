import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireParticipant, requireUser } from '../auth/guards.ts';
import type { SessionUser } from '../auth/types.ts';
import { publicEventPage } from '../showcase/pages.ts';
import { sendPage } from '../web/layout.ts';
import { notFoundPage } from '../web/pages/errors.ts';
import { CARD_MESSAGE } from './card.ts';
import { myTicketsNotice, myTicketsPage, PURCHASE_MESSAGES, purchaseArea, purchaseFailedPage } from './pages.ts';
import { type PurchaseResult, purchaseTicket } from './purchase.ts';
import { listTicketsByUser } from './repository.ts';
import { findOnSaleEventWithSeats } from './seats.ts';

type Body = Record<string, unknown>;
type IdParams = { Params: { id: string } };

export interface TicketRoutesOptions {
  /** Fator de atraso do gateway simulado (1 = tempos do brief). */
  delayFactor: number;
}

/**
 * Só participante compra. Visitante vai ao login e volta à página do evento (não ao endereço da
 * ação); organizador recebe 403 "Acesso restrito a participantes".
 */
async function purchaseGuard(request: FastifyRequest<IdParams>, reply: FastifyReply) {
  if (!request.user) {
    return reply.redirect(`/entrar?next=${encodeURIComponent(`/eventos/${request.params.id}`)}`, 303);
  }
  return requireParticipant(request, reply);
}

function currentParticipant(request: FastifyRequest): SessionUser {
  const { user } = request;
  if (!user || user.role !== 'participant') {
    throw new Error('Rota de compra sem sessão de participante (guarda não aplicada)');
  }
  return user;
}

function sendNotAvailable(reply: FastifyReply, user: SessionUser): FastifyReply {
  return sendPage(reply, notFoundPage(user, PURCHASE_MESSAGES.notAvailable), 404);
}

/** Compra na vitrine (R06, R07) e "Meus ingressos" (R09). */
export async function ticketRoutes(app: FastifyInstance, { delayFactor }: TicketRoutesOptions): Promise<void> {
  app.post<IdParams>('/eventos/:id/comprar', { preHandler: purchaseGuard }, async (request, reply) => {
    const user = currentParticipant(request);
    const body = (request.body ?? {}) as Body;

    let result: PurchaseResult;
    try {
      result = await purchaseTicket(
        app.db,
        { eventId: request.params.id, cardNumber: body.cartao, channel: 'web', userId: user.id, buyerEmail: user.email },
        { delayFactor },
      );
    } catch (error) {
      request.log.error(error);
      return sendPage(reply, purchaseFailedPage(user), 500);
    }

    if (result.ok) return reply.redirect('/meus-ingressos?aviso=compra', 303);
    if (result.reason === 'not_available') return sendNotAvailable(reply, user);

    // Cartão inválido ou sem vaga: a página pública de novo, com a recusa no lugar da compra.
    const event = await findOnSaleEventWithSeats(app.db, request.params.id);
    if (!event) return sendNotAvailable(reply, user);
    if (result.reason === 'invalid_card') {
      const area = purchaseArea(user, event, event.availableSeats, { cardError: CARD_MESSAGE });
      return sendPage(reply, publicEventPage(user, event, area, event.availableSeats), 422);
    }
    // Sem vaga: "Ingressos esgotados" como resposta à tentativa, mesmo que uma vaga se libere agora.
    return sendPage(reply, publicEventPage(user, event, purchaseArea(user, event, 0), event.availableSeats), 409);
  });

  // Qualquer sessão; o organizador não compra, então vê a lista vazia. Compras da API (sem conta)
  // não aparecem para ninguém.
  app.get('/meus-ingressos', { preHandler: requireUser }, async (request, reply) => {
    const { user } = request;
    if (!user) throw new Error('"Meus ingressos" sem sessão (guarda não aplicada)');
    const tickets = await listTicketsByUser(app.db, user.id);
    const notice = myTicketsNotice((request.query as Body).aviso);
    return sendPage(reply, myTicketsPage(user, tickets, notice));
  });
}
