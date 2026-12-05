import { randomBytes } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** ID em string: prefixo + `_` + 16 caracteres base32 aleatórios (ex.: `usr_k3m9q2x7ab4cd5ef`). */
export function newId(prefix: string): string {
  const bytes = randomBytes(16);
  let suffix = '';
  for (const byte of bytes) {
    suffix += ALPHABET[byte & 31];
  }
  return `${prefix}_${suffix}`;
}
