import type { Queryable } from '../db/pool.ts';
import { type EventRow, eventColumns, onSaleCondition, toEventRecord } from '../events/repository.ts';
import type { EventRecord, EventStatus } from '../events/types.ts';
import { isId } from '../lib/ids.ts';

/** Evento com as vagas calculadas (R05). Consumido pela vitrine, pela F04 e pela F06. */
export interface EventWithSeats extends EventRecord {
  /** Ingressos pendentes + confirmados. */
  occupiedSeats: number;
  /** Lotação − ocupadas; zero em evento cancelado; nunca negativo. */
  availableSeats: number;
}

/** Condição SQL dos ingressos que ocupam vaga (pendentes + confirmados). */
const OCCUPYING = "status IN ('pending', 'confirmed')";

/** Vagas disponíveis (R05): lotação − ocupadas; em evento cancelado, zero; nunca negativo. */
export function availableSeats(event: { capacity: number; status: EventStatus }, occupied: number): number {
  if (event.status === 'cancelled') return 0;
  return Math.max(0, event.capacity - occupied);
}

/**
 * Vagas ocupadas do evento: ingressos pendentes + confirmados (R05). Dentro de uma transação que
 * travou o evento, a contagem enxerga tudo o que as compras anteriores gravaram.
 */
export async function occupiedSeats(db: Queryable, eventId: string): Promise<number> {
  const { rows } = await db.query<{ occupied: number }>(
    `SELECT count(*)::int AS occupied FROM tickets WHERE event_id = $1 AND ${OCCUPYING}`,
    [eventId],
  );
  return rows[0]?.occupied ?? 0;
}

type EventWithSeatsRow = EventRow & { occupied_seats: number };

const WITH_SEATS = `SELECT ${eventColumns('e')},
       (SELECT count(*)::int FROM tickets t WHERE t.event_id = e.id AND t.${OCCUPYING}) AS occupied_seats
  FROM events e`;

function toEventWithSeats(row: EventWithSeatsRow): EventWithSeats {
  const event = toEventRecord(row);
  return { ...event, occupiedSeats: row.occupied_seats, availableSeats: availableSeats(event, row.occupied_seats) };
}

/** Eventos à venda com as vagas, pela data de início, numa só consulta (sem consulta por evento). */
export async function listOnSaleEventsWithSeats(db: Queryable): Promise<EventWithSeats[]> {
  const { rows } = await db.query<EventWithSeatsRow>(
    `${WITH_SEATS} WHERE ${onSaleCondition('e')} ORDER BY e.starts_at, e.created_at, e.id`,
  );
  return rows.map(toEventWithSeats);
}

/** Evento à venda com as vagas, ou `null` (inexistente, rascunho, cancelado ou id mal formado). */
export async function findOnSaleEventWithSeats(db: Queryable, id: string): Promise<EventWithSeats | null> {
  if (!isId('evt', id)) return null;
  const { rows } = await db.query<EventWithSeatsRow>(`${WITH_SEATS} WHERE e.id = $1 AND ${onSaleCondition('e')}`, [id]);
  return rows[0] ? toEventWithSeats(rows[0]) : null;
}
