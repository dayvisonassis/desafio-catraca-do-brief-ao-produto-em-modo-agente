import { randomBytes } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** Fonte de bytes aleatórios; testes podem passar uma fonte determinística. */
export type RandomSource = (size: number) => Buffer;

/** ID em string: prefixo + `_` + 16 caracteres base32 aleatórios (ex.: `usr_k3m9q2x7ab4cd5ef`). */
export function newId(prefix: string, random: RandomSource = randomBytes): string {
  const bytes = random(16);
  let suffix = '';
  for (const byte of bytes) {
    suffix += ALPHABET[byte & 31];
  }
  return `${prefix}_${suffix}`;
}

const ID_SUFFIX = /^[a-z2-7]{16}$/;

/**
 * Confere se `value` tem o formato de `newId(prefix)`. Ids vindos da URL passam por aqui antes de
 * chegar ao banco: um byte NUL ou texto qualquer vira "não encontrado", nunca erro 500.
 */
export function isId(prefix: string, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const head = `${prefix}_`;
  return value.startsWith(head) && ID_SUFFIX.test(value.slice(head.length));
}
