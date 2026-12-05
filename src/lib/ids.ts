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
