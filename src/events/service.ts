import { type Pool, withTransaction } from '../db/pool.ts';
import { capacityEditError } from './occupancy.ts';
import { insertEvent, lockOwnedEvent, markPublished, updateEventFields } from './repository.ts';
import type { EventInput, EventRecord } from './types.ts';

/** Recusas comuns às ações sobre um evento existente. */
export type EventRefusal =
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'cancelled'; event: EventRecord }
  | { ok: false; reason: 'capacity'; event: EventRecord; message: string };

export type UpdateEventResult = { ok: true; event: EventRecord } | EventRefusal;
export type PublishEventResult = { ok: true; changed: boolean; event: EventRecord } | EventRefusal;

/** Cria o evento em rascunho, do organizador da sessão. Devolve o id. */
export async function createEvent(pool: Pool, organizerId: string, input: EventInput): Promise<string> {
  return insertEvent(pool, organizerId, input);
}

/**
 * Edita um evento do organizador (rascunho ou publicado), numa transação que trava a linha do
 * evento. Ordem: dono (`not_found`) → cancelado → lotação × vagas ocupadas (F03) → grava.
 */
export async function updateEvent(
  pool: Pool,
  organizerId: string,
  eventId: string,
  input: EventInput,
): Promise<UpdateEventResult> {
  return withTransaction(pool, async (client): Promise<UpdateEventResult> => {
    const event = await lockOwnedEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found' };
    if (event.status === 'cancelled') return { ok: false, reason: 'cancelled', event };

    const capacityError = await capacityEditError(client, event.id, input.capacity);
    if (capacityError) return { ok: false, reason: 'capacity', event, message: capacityError };

    await updateEventFields(client, event.id, input);
    return { ok: true, event: { ...event, ...input } };
  });
}

/**
 * Publica um rascunho do organizador, numa transação que trava a linha do evento. Publicar evento
 * já publicado não muda nada (`changed: false`); evento cancelado é recusado.
 */
export async function publishEvent(pool: Pool, organizerId: string, eventId: string): Promise<PublishEventResult> {
  return withTransaction(pool, async (client): Promise<PublishEventResult> => {
    const event = await lockOwnedEvent(client, eventId, organizerId);
    if (!event) return { ok: false, reason: 'not_found' };
    if (event.status === 'cancelled') return { ok: false, reason: 'cancelled', event };
    if (event.status === 'published') return { ok: true, changed: false, event };

    await markPublished(client, event.id);
    return { ok: true, changed: true, event: { ...event, status: 'published' } };
  });
}
