import type { Queryable } from '../db/pool.ts';

/*
 * Escritas do cancelamento (R11). Chame as três dentro da mesma transação, com a linha do evento já
 * travada (`lockOwnedEvent`), nesta ordem: evento → pendentes → confirmados. Todas gravam
 * `updated_at = now()`: o mesmo instante da transação no evento e nos ingressos.
 */

/** Publicado → cancelado. Devolve `false` se o evento não estava publicado (nada muda). */
export async function markEventCancelled(db: Queryable, eventId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status = 'published'",
    [eventId],
  );
  return (rowCount ?? 0) > 0;
}

/** Ingressos `pending` do evento → `cancelled`, de qualquer canal. Devolve quantos mudaram. */
export async function cancelPendingTickets(db: Queryable, eventId: string): Promise<number> {
  const { rowCount } = await db.query(
    "UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending'",
    [eventId],
  );
  return rowCount ?? 0;
}

/**
 * Ingressos `confirmed` do evento → `refunded`, de qualquer canal; o `checked_in` fica como estava.
 * Devolve quantos mudaram.
 */
export async function refundConfirmedTickets(db: Queryable, eventId: string): Promise<number> {
  const { rowCount } = await db.query(
    "UPDATE tickets SET status = 'refunded', updated_at = now() WHERE event_id = $1 AND status = 'confirmed'",
    [eventId],
  );
  return rowCount ?? 0;
}
