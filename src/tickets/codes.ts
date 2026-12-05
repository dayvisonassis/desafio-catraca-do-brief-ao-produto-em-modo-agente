import { randomBytes } from 'node:crypto';
import type { RandomSource } from '../lib/ids.ts';

/** 32 caracteres: letras maiúsculas sem `O` e `I`, e os dígitos de 2 a 9 (sem `0` e `1`). */
export const TICKET_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const TICKET_CODE_LENGTH = 8;

/** Formato do código do ingresso (o mesmo do `CHECK` do banco). */
export const TICKET_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;

/**
 * Código do ingresso (R09): 8 caracteres de `TICKET_CODE_ALPHABET`, 5 bits de cada byte aleatório.
 * A unicidade é garantida pelo índice único do banco (o repositório tenta outro em colisão).
 */
export function newTicketCode(random: RandomSource = randomBytes): string {
  const bytes = random(TICKET_CODE_LENGTH);
  let code = '';
  for (const byte of bytes) {
    code += TICKET_CODE_ALPHABET[byte & 31];
  }
  return code;
}
