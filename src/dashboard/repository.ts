import type { Queryable } from '../db/pool.ts';
import type { EventStatus } from '../events/types.ts';
import { isId } from '../lib/ids.ts';
import type { DashboardCounts } from './rules.ts';

interface DashboardRow {
  capacity: number;
  status: EventStatus;
  confirmed: number;
  pending: number;
  check_ins: number;
  refunded: number;
  /** `bigint`: o driver devolve como texto. */
  revenue_cents: string;
}

/**
 * Uma instrução só: a lotação, o estado do evento e as contagens dos ingressos, na mesma foto do
 * banco, filtrada pelo evento e pelo dono. Sem ingressos, o `LEFT JOIN` dá contagens 0 e a soma
 * nula vira 0. Ingressos `declined` e `cancelled` não entram em nenhum número.
 */
const DASHBOARD_QUERY = `SELECT e.capacity,
       e.status,
       count(t.id) FILTER (WHERE t.status = 'confirmed')::int                         AS confirmed,
       count(t.id) FILTER (WHERE t.status = 'pending')::int                           AS pending,
       count(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in)::int        AS check_ins,
       count(t.id) FILTER (WHERE t.status = 'refunded')::int                          AS refunded,
       coalesce(sum(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint  AS revenue_cents
  FROM events e
  LEFT JOIN tickets t ON t.event_id = e.id
 WHERE e.id = $1 AND e.organizer_id = $2
 GROUP BY e.id`;

/**
 * Contagens do painel do evento do organizador (R05, R12), recalculadas a cada chamada (sem cache e
 * sem contador guardado). `null` quando o id é mal formado (sem consultar), o evento não existe ou é
 * de outro dono (R13).
 */
export async function loadDashboardCounts(
  db: Queryable,
  eventId: string,
  organizerId: string,
): Promise<DashboardCounts | null> {
  if (!isId('evt', eventId)) return null;
  const { rows } = await db.query<DashboardRow>(DASHBOARD_QUERY, [eventId, organizerId]);
  const row = rows[0];
  if (!row) return null;
  return {
    capacity: row.capacity,
    eventStatus: row.status,
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.check_ins,
    refunded: row.refunded,
    revenueCents: Number(row.revenue_cents),
  };
}
