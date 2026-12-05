import type { EventStatus } from '../events/types.ts';
import type { TicketStatus } from '../tickets/types.ts';

/** Resultado de uma leitura de código, pela ordem da R10 (a primeira situação verdadeira vale). */
export type CheckinOutcome = 'invalid' | 'cancelled' | 'not_confirmed' | 'already_used' | 'admitted';

/** O que a seção de check-in mostra depois de um envio: um resultado da R10 ou o código vazio. */
export type CheckinReply = CheckinOutcome | 'empty';

/** Textos exatos da R10 (`AGENTS.md`, seção 5.3) e o do código vazio. */
export const CHECKIN_MESSAGES: Readonly<Record<CheckinReply, string>> = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  already_used: 'Ingresso já utilizado',
  admitted: 'Entrada liberada',
  empty: 'Informe o código do ingresso',
};

/** O que a decisão precisa saber do ingresso encontrado no evento. */
export interface CheckinTicket {
  status: TicketStatus;
  checkedIn: boolean;
}

/**
 * Código como o organizador digitou → código para a busca: sem espaços nas pontas e em maiúsculas
 * (os códigos são gravados em maiúsculas). Valor que não é texto (campo ausente ou repetido) vira
 * vazio.
 */
export function normalizeTicketCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

/**
 * Ordem da R10: 1) sem ingresso com esse código neste evento → `invalid`; 2) evento cancelado →
 * `cancelled`; 3) ingresso não confirmado → `not_confirmed`; 4) já passou pelo check-in →
 * `already_used`; 5) nenhuma → `admitted`.
 */
export function decideCheckin(ticket: CheckinTicket | null, eventStatus: EventStatus): CheckinOutcome {
  if (!ticket) return 'invalid';
  if (eventStatus === 'cancelled') return 'cancelled';
  if (ticket.status !== 'confirmed') return 'not_confirmed';
  if (ticket.checkedIn) return 'already_used';
  return 'admitted';
}
