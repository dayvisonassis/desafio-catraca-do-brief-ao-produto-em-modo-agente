import type { Queryable } from '../db/pool.ts';
import { isId, newId } from '../lib/ids.ts';
import type { EventInput, EventRecord, EventStatus } from './types.ts';

/** Linha de `events` como o driver a devolve. Exportada para consultas de outras features (F03). */
export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  created_at: Date;
  updated_at: Date;
}

const COLUMN_NAMES = [
  'id',
  'organizer_id',
  'name',
  'starts_at',
  'venue',
  'capacity',
  'price_cents',
  'status',
  'created_at',
  'updated_at',
] as const;

/** Colunas de `EventRow`, opcionalmente qualificadas por um alias de tabela (ex.: `e.id, e.name…`). */
export function eventColumns(alias?: string): string {
  return COLUMN_NAMES.map((column) => (alias ? `${alias}.${column}` : column)).join(', ');
}

/**
 * Regra única "à venda" (R02): publicado e não cancelado. Vitrine, página pública, F03 e F04.
 * `alias` qualifica a coluna numa consulta com junção.
 */
export function onSaleCondition(alias?: string): string {
  return `${alias ? `${alias}.` : ''}status = 'published'`;
}

const COLUMNS = eventColumns();
const ON_SALE = onSaleCondition();

export function toEventRecord(row: EventRow): EventRecord {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at,
    venue: row.venue,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Cria o evento como rascunho do organizador e devolve o id. */
export async function insertEvent(db: Queryable, organizerId: string, input: EventInput): Promise<string> {
  const id = newId('evt');
  await db.query(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')`,
    [id, organizerId, input.name, input.startsAt, input.venue, input.capacity, input.priceCents],
  );
  return id;
}

/** Evento do organizador, ou `null` se não existir, for de outro dono ou o id for mal formado. */
export async function findOwnedEvent(db: Queryable, id: string, organizerId: string): Promise<EventRecord | null> {
  if (!isId('evt', id)) return null;
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [
    id,
    organizerId,
  ]);
  return rows[0] ? toEventRecord(rows[0]) : null;
}

/**
 * Como `findOwnedEvent`, travando a linha do evento até o fim da transação (`FOR UPDATE`).
 * Use dentro de `withTransaction`: edição, publicação e as ações das features seguintes.
 */
export async function lockOwnedEvent(db: Queryable, id: string, organizerId: string): Promise<EventRecord | null> {
  if (!isId('evt', id)) return null;
  const { rows } = await db.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
    [id, organizerId],
  );
  return rows[0] ? toEventRecord(rows[0]) : null;
}

/**
 * Evento pelo id, de qualquer dono e em qualquer estado, travando a linha até o fim da transação
 * (`FOR UPDATE`). Use dentro de `withTransaction`: a compra (F03) trava o evento antes de contar as
 * vagas. Id mal formado → `null`, sem consultar o banco.
 */
export async function lockEventById(db: Queryable, id: string): Promise<EventRecord | null> {
  if (!isId('evt', id)) return null;
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ? toEventRecord(rows[0]) : null;
}

/** Grava os campos editáveis. Chame com a linha já travada e o dono já conferido. */
export async function updateEventFields(db: Queryable, id: string, input: EventInput): Promise<void> {
  await db.query(
    `UPDATE events
        SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6, updated_at = now()
      WHERE id = $1`,
    [id, input.name, input.startsAt, input.venue, input.capacity, input.priceCents],
  );
}

/** Rascunho → publicado. Devolve `false` se o evento não estava em rascunho. */
export async function markPublished(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "UPDATE events SET status = 'published', updated_at = now() WHERE id = $1 AND status = 'draft'",
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** Todos os eventos do organizador, em qualquer estado, pela data de início. */
export async function listEventsByOrganizer(db: Queryable, organizerId: string): Promise<EventRecord[]> {
  const { rows } = await db.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, created_at, id`,
    [organizerId],
  );
  return rows.map(toEventRecord);
}

/** Evento à venda (publicado e não cancelado), ou `null`. */
export async function findOnSaleEvent(db: Queryable, id: string): Promise<EventRecord | null> {
  if (!isId('evt', id)) return null;
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND ${ON_SALE}`, [id]);
  return rows[0] ? toEventRecord(rows[0]) : null;
}

/** Eventos à venda, pela data de início (qualquer data: não há encerramento automático). */
export async function listOnSaleEvents(db: Queryable): Promise<EventRecord[]> {
  const { rows } = await db.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE ${ON_SALE} ORDER BY starts_at, created_at, id`,
  );
  return rows.map(toEventRecord);
}
