import type { Queryable } from '../db/pool.ts';
import { occupiedSeats } from '../tickets/seats.ts';

/** Mensagem da recusa de lotação menor que as vagas ocupadas (R03), com o número de ocupadas. */
export function capacityBelowOccupiedMessage(occupied: number): string {
  return `A lotação não pode ficar menor que as vagas ocupadas (${occupied})`;
}

/**
 * Ponto de validação da lotação na edição (R03), chamado por `updateEvent` com a linha do evento
 * já travada: conta as vagas ocupadas (pendentes + confirmados) e recusa lotação menor que elas.
 * Devolve a mensagem de recusa, ou `null` se a nova lotação é aceita (igual ou maior).
 */
export async function capacityEditError(db: Queryable, eventId: string, capacity: number): Promise<string | null> {
  const occupied = await occupiedSeats(db, eventId);
  return capacity < occupied ? capacityBelowOccupiedMessage(occupied) : null;
}
