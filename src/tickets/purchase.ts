import { type Pool, withTransaction } from '../db/pool.ts';
import { lockEventById } from '../events/repository.ts';
import { isId, type RandomSource } from '../lib/ids.ts';
import { cardLast4, isValidCardNumber } from './card.ts';
import { decidePayment, type RandomFraction } from './gateway.ts';
import { insertPayment, insertTicket } from './repository.ts';
import { availableSeats, occupiedSeats } from './seats.ts';
import type { TicketChannel } from './types.ts';

export interface PurchaseRequest {
  eventId: string;
  /** Como veio do formulário ou do corpo da API; validado aqui. */
  cardNumber: unknown;
  channel: TicketChannel;
  /** Participante da vitrine; `null` na API. */
  userId: string | null;
  /** E-mail do participante, ou o `buyerEmail` da API (a F04 valida o formato antes). */
  buyerEmail: string;
}

export interface PurchaseOptions {
  /** Fator de atraso do gateway (1 = tempos do brief). */
  delayFactor?: number;
  /** Sorteio do atraso do gateway. */
  random?: RandomFraction;
  /** Bytes aleatórios do código do ingresso. */
  codeRandom?: RandomSource;
}

/** Ingresso recém-comprado: sempre `pending`, com o preço do evento naquele instante. */
export interface PurchasedTicket {
  id: string;
  code: string;
  status: 'pending';
  eventId: string;
  priceCents: number;
}

/** Recusas, nesta ordem: cartão inválido → evento indisponível → sem vaga (422 → 404 → 409 na F04). */
export type PurchaseRefusal = 'invalid_card' | 'not_available' | 'sold_out';

export type PurchaseResult = { ok: true; ticket: PurchasedTicket } | { ok: false; reason: PurchaseRefusal };

/**
 * Serviço único de compra (vitrine e API de parceiros). Numa transação: trava a linha do evento
 * (`SELECT … FOR UPDATE`), confere que está à venda, conta as vagas ocupadas e só então grava o
 * ingresso `pending` e o pagamento com o resultado e o prazo do gateway (R06, R07). Compras
 * simultâneas do mesmo evento passam pela trava uma de cada vez, e cada uma conta o que as
 * anteriores gravaram: as vagas ocupadas nunca passam da lotação. Não espera o gateway.
 */
export async function purchaseTicket(
  pool: Pool,
  request: PurchaseRequest,
  options: PurchaseOptions = {},
): Promise<PurchaseResult> {
  if (!isValidCardNumber(request.cardNumber)) return { ok: false, reason: 'invalid_card' };
  if (!isId('evt', request.eventId)) return { ok: false, reason: 'not_available' };

  const card = request.cardNumber.trim();
  const decision = decidePayment(card, options.random, options.delayFactor ?? 1);

  return withTransaction(pool, async (client): Promise<PurchaseResult> => {
    const event = await lockEventById(client, request.eventId);
    if (!event || event.status !== 'published') return { ok: false, reason: 'not_available' };

    const occupied = await occupiedSeats(client, event.id);
    if (availableSeats(event, occupied) <= 0) return { ok: false, reason: 'sold_out' };

    const ticket = await insertTicket(
      client,
      {
        eventId: event.id,
        userId: request.userId,
        buyerEmail: request.buyerEmail,
        channel: request.channel,
        priceCents: event.priceCents,
      },
      options.codeRandom,
    );
    await insertPayment(client, {
      ticketId: ticket.id,
      cardLast4: cardLast4(card),
      outcome: decision.outcome,
      delayMs: decision.delayMs,
    });

    return {
      ok: true,
      ticket: { id: ticket.id, code: ticket.code, status: 'pending', eventId: event.id, priceCents: ticket.priceCents },
    };
  });
}
