import { type Pool, withTransaction } from '../db/pool.ts';
import { lockOwnedEvent } from '../events/repository.ts';
import type { EventRecord } from '../events/types.ts';
import { TICKET_CODE_PATTERN } from '../tickets/codes.ts';
import { lockEventTicketByCode, markCheckedIn } from './repository.ts';
import { type CheckinReply, decideCheckin, normalizeTicketCode } from './rules.ts';

export interface CheckinRequest {
  /** Organizador da sessão. */
  organizerId: string;
  /** Id do evento, como veio da URL. */
  eventId: string;
  /** Código como veio do formulário; normalizado aqui. */
  code: unknown;
}

export type CheckinResult = { ok: false; reason: 'not_found' } | { ok: true; event: EventRecord; reply: CheckinReply };

/**
 * Lê um código na portaria do evento (R10), numa transação: trava o evento do dono (evento alheio,
 * inexistente ou id mal formado → `not_found`, nada gravado), busca o ingresso com esse código só
 * neste evento travando a linha, decide pela ordem da R10 e, só em "Entrada liberada", grava o
 * check-in. Leituras simultâneas do mesmo código passam pela trava do evento uma de cada vez: no
 * máximo uma libera a entrada.
 */
export async function checkInTicket(pool: Pool, { organizerId, eventId, code }: CheckinRequest): Promise<CheckinResult> {
  return withTransaction(pool, async (client): Promise<CheckinResult> => {
    const event = await lockOwnedEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found' };

    const normalized = normalizeTicketCode(code);
    if (normalized === '') return { ok: true, event, reply: 'empty' };

    // Código fora do formato não existe: "inválido" sem consultar o banco (byte NUL, texto enorme).
    const ticket = TICKET_CODE_PATTERN.test(normalized)
      ? await lockEventTicketByCode(client, event.id, normalized)
      : null;
    const outcome = decideCheckin(ticket, event.status);
    if (outcome !== 'admitted' || !ticket) return { ok: true, event, reply: outcome };

    const recorded = await markCheckedIn(client, ticket.id);
    return { ok: true, event, reply: recorded ? 'admitted' : 'already_used' };
  });
}
