import type { Queryable } from '../db/pool.ts';

/**
 * Ponto de validação da lotação na edição (R03), chamado por `updateEvent` com a linha do evento
 * já travada. Devolve a mensagem de recusa, ou `null` se a nova lotação é aceita.
 *
 * F02: ainda não existem ingressos, então nenhuma lotação válida (≥ 1) fica abaixo das vagas
 * ocupadas. A F03 substitui este corpo pela contagem de vagas ocupadas (pendentes + confirmados)
 * e pela mensagem "A lotação não pode ficar menor que as vagas ocupadas (N)".
 */
export async function capacityEditError(_db: Queryable, _eventId: string, _capacity: number): Promise<string | null> {
  return null;
}
