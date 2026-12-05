import { type Pool, withTransaction } from '../db/pool.ts';
import { lockOwnedEvent } from '../events/repository.ts';
import type { EventRecord } from '../events/types.ts';
import { cancelPendingTickets, markEventCancelled, refundConfirmedTickets } from './repository.ts';
import { canCancel } from './rules.ts';

export type CancelEventResult =
  | { ok: true; event: EventRecord; cancelledTickets: number; refundedTickets: number }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'not_published'; event: EventRecord };

/**
 * Cancela um evento publicado do organizador (R11), numa transação só, na própria requisição:
 * trava a linha do evento do dono (`lockOwnedEvent`: evento alheio, inexistente ou id mal formado →
 * `not_found`), recusa o que não está publicado sem gravar nada (`not_published`), marca o evento
 * como cancelado e converte **primeiro** os pendentes em cancelados e **depois** os confirmados em
 * estornados. Compra, worker de pagamentos, check-in, edição e publicação tomam a mesma trava: nada
 * muda os ingressos do evento no meio, e depois do `COMMIT` todos veem o evento cancelado. Qualquer
 * erro desfaz tudo (o evento continua publicado e os ingressos como estavam).
 */
export async function cancelEvent(pool: Pool, organizerId: string, eventId: string): Promise<CancelEventResult> {
  return withTransaction(pool, async (client): Promise<CancelEventResult> => {
    const event = await lockOwnedEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found' };
    if (!canCancel(event.status)) return { ok: false, reason: 'not_published', event };

    const marked = await markEventCancelled(client, event.id);
    if (!marked) throw new Error(`Evento ${event.id} travado como publicado e não marcado como cancelado`);
    const cancelledTickets = await cancelPendingTickets(client, event.id);
    const refundedTickets = await refundConfirmedTickets(client, event.id);

    return { ok: true, event: { ...event, status: 'cancelled' }, cancelledTickets, refundedTickets };
  });
}
