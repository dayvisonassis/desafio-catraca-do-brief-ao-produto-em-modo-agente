import { hasControlChars } from '../auth/validation.ts';
import { parseStartsAt } from '../lib/datetime.ts';
import { parsePriceToCents } from '../lib/money.ts';
import type { EventInput } from './types.ts';

export const EVENT_MESSAGES = {
  name: 'Informe o nome do evento',
  nameTooLong: 'O nome pode ter até 120 caracteres',
  startsAt: 'Informe a data e hora de início',
  startsAtPast: 'A data de início precisa estar no futuro',
  venue: 'Informe o local',
  venueTooLong: 'O local pode ter até 200 caracteres',
  capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
  capacityTooHigh: 'A lotação pode ser de no máximo 100.000',
  price: 'O preço precisa ser maior que zero',
  priceTooHigh: 'O preço pode ser de no máximo R$ 100.000,00',
  notFound: 'Evento não encontrado',
  cancelled: 'Evento cancelado não pode ser editado',
} as const;

export const EVENT_LIMITS = {
  nameLength: 120,
  venueLength: 200,
  capacity: 100_000,
  priceCents: 10_000_000,
} as const;

/** Nomes dos campos do formulário de evento (criação e edição). */
export type EventField = 'nome' | 'inicio' | 'local' | 'lotacao' | 'preco';
export type EventFormValues = Record<EventField, string>;
export type EventFormErrors = Partial<Record<EventField, string>>;

export type EventFormResult =
  | { ok: true; value: EventInput }
  | { ok: false; errors: EventFormErrors; values: EventFormValues };

type Check<T> = { ok: true; value: T } | { ok: false; error: string };

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Texto obrigatório: `trim`, sem caracteres de controle, até `max` caracteres (como o Postgres conta). */
function checkText(raw: string, max: number, empty: string, tooLong: string): Check<string> {
  const value = raw.trim();
  if (!value || hasControlChars(value)) return { ok: false, error: empty };
  if ([...value].length > max) return { ok: false, error: tooLong };
  return { ok: true, value };
}

function checkStartsAt(raw: string, now: Date): Check<Date> {
  const startsAt = parseStartsAt(raw);
  if (!startsAt) return { ok: false, error: EVENT_MESSAGES.startsAt };
  if (startsAt.getTime() <= now.getTime()) return { ok: false, error: EVENT_MESSAGES.startsAtPast };
  return { ok: true, value: startsAt };
}

function checkCapacity(raw: string): Check<number> {
  const value = raw.trim();
  if (!/^\d+$/.test(value) || Number(value) < 1) return { ok: false, error: EVENT_MESSAGES.capacity };
  if (Number(value) > EVENT_LIMITS.capacity) return { ok: false, error: EVENT_MESSAGES.capacityTooHigh };
  return { ok: true, value: Number(value) };
}

function checkPrice(raw: string): Check<number> {
  const cents = parsePriceToCents(raw);
  if (cents === null || cents < 1) return { ok: false, error: EVENT_MESSAGES.price };
  if (cents > EVENT_LIMITS.priceCents) return { ok: false, error: EVENT_MESSAGES.priceTooHigh };
  return { ok: true, value: cents };
}

/** Valores digitados no formulário, como vieram (campo ausente ou de outro tipo vira texto vazio). */
export function readEventForm(body: Record<string, unknown>): EventFormValues {
  return {
    nome: text(body.nome),
    inicio: text(body.inicio),
    local: text(body.local),
    lotacao: text(body.lotacao),
    preco: text(body.preco),
  };
}

/**
 * Valida o formulário de evento (R01). `now` é o instante da requisição: a data de início precisa
 * ser estritamente posterior a ele. Em erro, devolve uma mensagem por campo e os valores digitados.
 */
export function parseEventForm(body: Record<string, unknown>, now: Date): EventFormResult {
  const values = readEventForm(body);

  const name = checkText(values.nome, EVENT_LIMITS.nameLength, EVENT_MESSAGES.name, EVENT_MESSAGES.nameTooLong);
  const startsAt = checkStartsAt(values.inicio, now);
  const venue = checkText(values.local, EVENT_LIMITS.venueLength, EVENT_MESSAGES.venue, EVENT_MESSAGES.venueTooLong);
  const capacity = checkCapacity(values.lotacao);
  const price = checkPrice(values.preco);

  if (name.ok && startsAt.ok && venue.ok && capacity.ok && price.ok) {
    return {
      ok: true,
      value: {
        name: name.value,
        startsAt: startsAt.value,
        venue: venue.value,
        capacity: capacity.value,
        priceCents: price.value,
      },
    };
  }

  const errors: EventFormErrors = {};
  if (!name.ok) errors.nome = name.error;
  if (!startsAt.ok) errors.inicio = startsAt.error;
  if (!venue.ok) errors.local = venue.error;
  if (!capacity.ok) errors.lotacao = capacity.error;
  if (!price.ok) errors.preco = price.error;
  return { ok: false, errors, values };
}
