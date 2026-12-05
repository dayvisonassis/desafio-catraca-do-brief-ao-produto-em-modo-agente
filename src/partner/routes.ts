import type { FastifyInstance } from 'fastify';
import { purchaseTicket } from '../tickets/purchase.ts';
import { findTicketById } from '../tickets/repository.ts';
import { listOnSaleEventsWithSeats } from '../tickets/seats.ts';
import { requirePartnerKey } from './apiKey.ts';
import { PARTNER_ERRORS, purchaseRefusal, toPartnerEvent, toPartnerTicket, toPurchaseAccepted } from './responses.ts';
import { parsePurchaseBody } from './validation.ts';

export interface PartnerRoutesOptions {
  /** Fator de atraso do gateway simulado (1 = tempos do brief). */
  delayFactor: number;
}

type PurchaseRoute = { Params: { eventId: string } };
type TicketRoute = { Params: { ticketId: string } };

/** Erro 4xx do framework (JSON mal formado ou vazio, tipo de conteúdo sem parser, corpo grande demais). */
function isClientError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return false;
  const { statusCode } = error;
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500;
}

/**
 * API de parceiros (contrato fixo do brief), num plugin encapsulado: o hook da chave, os parsers e o
 * handler de erro valem só para estas três rotas, e o resto do app não muda.
 *
 * - A chave (`X-Api-Key`) é conferida no `onRequest`, que roda antes de o corpo ser lido: sem chave
 *   válida, `401` mesmo com JSON mal formado (ordem 401 → 422 → 404 → 409; `AGENTS.md`, 6, item 13).
 * - Só corpo JSON: os parsers de formulário e de texto herdados da raiz saem deste escopo.
 * - Corpo ilegível vira `422` `invalid_request`; falha inesperada vira `500` `internal_error`.
 * - A compra passa pelo serviço único da vitrine (`purchaseTicket`), pelo canal `api`.
 */
export async function partnerRoutes(app: FastifyInstance, { delayFactor }: PartnerRoutesOptions): Promise<void> {
  app.addHook('onRequest', requirePartnerKey);
  app.removeContentTypeParser(['application/x-www-form-urlencoded', 'text/plain']);

  app.setErrorHandler((error, request, reply) => {
    if (isClientError(error)) return reply.code(422).send(PARTNER_ERRORS.invalidRequest);
    request.log.error(error);
    return reply.code(500).send(PARTNER_ERRORS.internalError);
  });

  // Eventos publicados e não cancelados, esgotados inclusive (availableSeats 0), pela data de início.
  app.get('/api/partner/events', async (_request, reply) => {
    const events = await listOnSaleEventsWithSeats(app.db);
    return reply.code(200).send(events.map(toPartnerEvent));
  });

  // Um ingresso por compra; responde sem esperar o gateway. Ordem: corpo (422) → evento (404) → vaga (409).
  app.post<PurchaseRoute>('/api/partner/events/:eventId/purchases', async (request, reply) => {
    const body = parsePurchaseBody(request.body);
    if (!body.ok) return reply.code(422).send(PARTNER_ERRORS.invalidRequest);

    const result = await purchaseTicket(
      app.db,
      {
        eventId: request.params.eventId,
        cardNumber: body.value.cardNumber,
        channel: 'api',
        userId: null,
        buyerEmail: body.value.buyerEmail,
      },
      { delayFactor },
    );
    if (result.ok) return reply.code(202).send(toPurchaseAccepted(result.ticket));

    const refusal = purchaseRefusal(result.reason);
    return reply.code(refusal.statusCode).send(refusal.body);
  });

  // Ingresso de qualquer canal (vitrine ou API).
  app.get<TicketRoute>('/api/partner/tickets/:ticketId', async (request, reply) => {
    const ticket = await findTicketById(app.db, request.params.ticketId);
    if (!ticket) return reply.code(404).send(PARTNER_ERRORS.ticketNotFound);
    return reply.code(200).send(toPartnerTicket(ticket));
  });
}
