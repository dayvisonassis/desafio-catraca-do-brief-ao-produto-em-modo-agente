import type { Queryable } from '../db/pool.ts';
import { isId, newId, type RandomSource } from '../lib/ids.ts';
import { newTicketCode } from './codes.ts';
import type { PaymentOutcome } from './gateway.ts';
import type { TicketChannel, TicketRecord, TicketStatus } from './types.ts';

interface TicketRow {
  id: string;
  code: string;
  event_id: string;
  user_id: string | null;
  buyer_email: string;
  channel: TicketChannel;
  status: TicketStatus;
  checked_in: boolean;
  price_cents: number;
  created_at: Date;
}

const COLUMNS = 'id, code, event_id, user_id, buyer_email, channel, status, checked_in, price_cents, created_at';

/** Tentativas de código novo quando o sorteado já existe (índice único `ux_tickets_code`). */
export const CODE_ATTEMPTS = 5;

function toTicketRecord(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    code: row.code,
    eventId: row.event_id,
    userId: row.user_id,
    buyerEmail: row.buyer_email,
    channel: row.channel,
    status: row.status,
    checkedIn: row.checked_in,
    priceCents: row.price_cents,
    createdAt: row.created_at,
  };
}

export interface NewTicket {
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  channel: TicketChannel;
  priceCents: number;
}

/**
 * Grava o ingresso `pending` com um código novo. Em colisão do código (`ON CONFLICT DO NOTHING`),
 * sorteia outro, até `CODE_ATTEMPTS` vezes. Chame dentro da transação que travou o evento.
 */
export async function insertTicket(db: Queryable, ticket: NewTicket, random?: RandomSource): Promise<TicketRecord> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const { rows } = await db.query<TicketRow>(
      `INSERT INTO tickets (id, code, event_id, user_id, buyer_email, channel, status, price_cents)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
       ON CONFLICT (code) DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        newId('tkt'),
        newTicketCode(random),
        ticket.eventId,
        ticket.userId,
        ticket.buyerEmail,
        ticket.channel,
        ticket.priceCents,
      ],
    );
    if (rows[0]) return toTicketRecord(rows[0]);
  }
  throw new Error(`Não foi possível gerar um código de ingresso único em ${CODE_ATTEMPTS} tentativas`);
}

export interface NewPayment {
  ticketId: string;
  cardLast4: string;
  outcome: PaymentOutcome;
  delayMs: number;
}

/**
 * Grava o pagamento com o resultado e o prazo do gateway. O prazo conta do relógio do banco no
 * momento da gravação (`clock_timestamp()`), já com a trava do evento: espera na fila da trava não
 * encurta o tempo em que o ingresso fica pendente depois da resposta da compra.
 */
export async function insertPayment(db: Queryable, payment: NewPayment): Promise<string> {
  const id = newId('pay');
  await db.query(
    `INSERT INTO payments (id, ticket_id, card_last4, outcome, due_at)
     VALUES ($1, $2, $3, $4, clock_timestamp() + make_interval(secs => $5))`,
    [id, payment.ticketId, payment.cardLast4, payment.outcome, payment.delayMs / 1000],
  );
  return id;
}

/** Ingresso de "Meus ingressos": o registro com o nome e a data do evento. */
export interface UserTicket extends TicketRecord {
  eventName: string;
  eventStartsAt: Date;
}

/** Ingressos de uma conta (vitrine), do mais recente ao mais antigo, com nome e data do evento. */
export async function listTicketsByUser(db: Queryable, userId: string): Promise<UserTicket[]> {
  const { rows } = await db.query<TicketRow & { event_name: string; event_starts_at: Date }>(
    `SELECT t.id, t.code, t.event_id, t.user_id, t.buyer_email, t.channel, t.status, t.checked_in,
            t.price_cents, t.created_at, e.name AS event_name, e.starts_at AS event_starts_at
       FROM tickets t
       JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1
      ORDER BY t.created_at DESC, t.id DESC`,
    [userId],
  );
  return rows.map((row) => ({ ...toTicketRecord(row), eventName: row.event_name, eventStartsAt: row.event_starts_at }));
}

/** Ingresso de qualquer canal pelo id (F04, F05), ou `null`; id mal formado não consulta o banco. */
export async function findTicketById(db: Queryable, id: string): Promise<TicketRecord | null> {
  if (!isId('tkt', id)) return null;
  const { rows } = await db.query<TicketRow>(`SELECT ${COLUMNS} FROM tickets WHERE id = $1`, [id]);
  return rows[0] ? toTicketRecord(rows[0]) : null;
}

/** Pagamentos com o prazo vencido e ainda não processados, do prazo mais antigo ao mais novo. */
export async function duePaymentIds(db: Queryable, limit = 100): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM payments
      WHERE processed_at IS NULL AND due_at <= now()
      ORDER BY due_at, id
      LIMIT $1`,
    [limit],
  );
  return rows.map((row) => row.id);
}

/** O que aconteceu ao processar um pagamento. */
export type SettleOutcome =
  /** Pagamento inexistente ou já processado por outra volta: nada muda. */
  | 'skipped'
  /** O ingresso ainda estava pendente e virou confirmado ou recusado. */
  | 'applied'
  /** Pagamento marcado como processado sem mudar o ingresso (não pendente, ou evento cancelado). */
  | 'ignored';

/**
 * Aplica a resposta do gateway de um pagamento vencido. Chame dentro de uma transação. Ordem de
 * travas, a mesma da compra, da edição e do cancelamento: evento (`FOR UPDATE`) → pagamento →
 * ingresso. O ingresso só muda se ainda estiver `pending` e o evento não estiver cancelado (R11):
 * uma resposta tardia nunca ressuscita ingresso cancelado ou estornado.
 */
export async function settlePaymentRow(db: Queryable, paymentId: string): Promise<SettleOutcome> {
  const { rows } = await db.query<{ ticket_id: string; outcome: PaymentOutcome; event_status: string }>(
    `SELECT p.ticket_id, p.outcome, e.status AS event_status
       FROM payments p
       JOIN tickets t ON t.id = p.ticket_id
       JOIN events e ON e.id = t.event_id
      WHERE p.id = $1
        FOR UPDATE OF e`,
    [paymentId],
  );
  const payment = rows[0];
  if (!payment) return 'skipped';

  const marked = await db.query('UPDATE payments SET processed_at = now() WHERE id = $1 AND processed_at IS NULL', [
    paymentId,
  ]);
  if ((marked.rowCount ?? 0) === 0) return 'skipped';
  if (payment.event_status === 'cancelled') return 'ignored';

  const status: TicketStatus = payment.outcome === 'approved' ? 'confirmed' : 'declined';
  const updated = await db.query(
    "UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1 AND status = 'pending'",
    [payment.ticket_id, status],
  );
  return (updated.rowCount ?? 0) > 0 ? 'applied' : 'ignored';
}
