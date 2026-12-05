import type { Queryable } from '../db/pool.ts';
import type { TicketStatus } from '../tickets/types.ts';

/** Ingresso encontrado para o check-in. */
export interface CheckinTicketRow {
  id: string;
  status: TicketStatus;
  checkedIn: boolean;
}

/**
 * Ingresso com o código `code` **neste** evento, travando a linha até o fim da transação
 * (`FOR UPDATE`), ou `null`. Código de outro evento não é encontrado (nada dele é lido nem
 * travado). Chame com o evento já travado: a ordem de travas é evento → ingresso.
 */
export async function lockEventTicketByCode(
  db: Queryable,
  eventId: string,
  code: string,
): Promise<CheckinTicketRow | null> {
  const { rows } = await db.query<{ id: string; status: TicketStatus; checked_in: boolean }>(
    `SELECT id, status, checked_in
       FROM tickets
      WHERE event_id = $1 AND code = $2
        FOR UPDATE`,
    [eventId, code],
  );
  const row = rows[0];
  return row ? { id: row.id, status: row.status, checkedIn: row.checked_in } : null;
}

/**
 * Registra o check-in de um ingresso confirmado que ainda não passou por ele. Devolve `true` se
 * gravou; `false` se o ingresso não estava mais confirmado e sem check-in.
 */
export async function markCheckedIn(db: Queryable, ticketId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "UPDATE tickets SET checked_in = true WHERE id = $1 AND status = 'confirmed' AND checked_in = false",
    [ticketId],
  );
  return (rowCount ?? 0) > 0;
}
