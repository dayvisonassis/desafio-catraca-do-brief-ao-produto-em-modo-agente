import { createHash } from 'node:crypto';

/** A chave de parceiro é guardada só como SHA-256 em hexadecimal. */
export function hashPartnerKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
