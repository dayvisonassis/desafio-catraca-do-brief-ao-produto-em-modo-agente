// Formato das respostas da API de parceiros: exatamente os campos do contrato fixo do brief
// (`REGRAS_DESAFIO.md`, "API de parceiros"). Cada objeto é montado campo a campo, nunca espalhando
// o registro do banco: nenhum campo interno (dono, e-mail do comprador, preço pago) vaza.
import { toIsoWithOffset } from '../lib/datetime.ts';
import type { PurchasedTicket, PurchaseRefusal } from '../tickets/purchase.ts';
import type { EventWithSeats } from '../tickets/seats.ts';
import type { TicketRecord, TicketStatus } from '../tickets/types.ts';

export type PartnerErrorCode =
  | 'unauthorized'
  | 'invalid_request'
  | 'event_not_available'
  | 'sold_out'
  | 'ticket_not_found'
  | 'internal_error';

export interface PartnerErrorBody {
  error: PartnerErrorCode;
}

function errorBody(error: PartnerErrorCode): Readonly<PartnerErrorBody> {
  return Object.freeze({ error });
}

/** Corpos de erro do contrato, ex.: `{"error":"sold_out"}`. */
export const PARTNER_ERRORS = Object.freeze({
  unauthorized: errorBody('unauthorized'),
  invalidRequest: errorBody('invalid_request'),
  eventNotAvailable: errorBody('event_not_available'),
  soldOut: errorBody('sold_out'),
  ticketNotFound: errorBody('ticket_not_found'),
  internalError: errorBody('internal_error'),
});

/** Item de `GET /api/partner/events`. */
export interface PartnerEvent {
  id: string;
  name: string;
  /** ISO 8601 com fuso: "2026-12-05T21:00:00-03:00". */
  startsAt: string;
  /** Preço atual, em centavos. */
  priceCents: number;
  /** Vagas disponíveis da R05. */
  availableSeats: number;
}

/** Resposta de `GET /api/partner/tickets/{ticketId}`. */
export interface PartnerTicket {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
}

/** Resposta `202` de `POST /api/partner/events/{eventId}/purchases`. */
export interface PurchaseAccepted {
  ticketId: string;
  code: string;
  status: 'pending';
}

export function toPartnerEvent(event: EventWithSeats): PartnerEvent {
  return {
    id: event.id,
    name: event.name,
    startsAt: toIsoWithOffset(event.startsAt),
    priceCents: event.priceCents,
    availableSeats: event.availableSeats,
  };
}

export function toPartnerTicket(ticket: TicketRecord): PartnerTicket {
  return {
    ticketId: ticket.id,
    code: ticket.code,
    eventId: ticket.eventId,
    status: ticket.status,
    checkedIn: ticket.checkedIn,
  };
}

export function toPurchaseAccepted(ticket: PurchasedTicket): PurchaseAccepted {
  return { ticketId: ticket.id, code: ticket.code, status: ticket.status };
}

export interface PartnerRefusal {
  statusCode: 404 | 409 | 422;
  body: Readonly<PartnerErrorBody>;
}

/**
 * Recusa do serviço único de compra → resposta da API, sem regra própria: evento indisponível →
 * `404`, sem vaga → `409`, cartão inválido → `422` (inalcançável depois de `parsePurchaseBody`).
 */
export function purchaseRefusal(reason: PurchaseRefusal): PartnerRefusal {
  switch (reason) {
    case 'not_available':
      return { statusCode: 404, body: PARTNER_ERRORS.eventNotAvailable };
    case 'sold_out':
      return { statusCode: 409, body: PARTNER_ERRORS.soldOut };
    case 'invalid_card':
      return { statusCode: 422, body: PARTNER_ERRORS.invalidRequest };
  }
}
