import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Queryable } from '../db/pool.ts';

/** A chave de parceiro é guardada só como SHA-256 em hexadecimal. */
export function hashPartnerKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * Confere o valor do cabeçalho `X-Api-Key` contra as chaves cadastradas. A busca é pelo hash,
 * então a chave em si nunca é comparada nem guardada.
 */
export async function verifyPartnerKey(db: Queryable, header: unknown): Promise<boolean> {
  if (typeof header !== 'string' || header.length === 0) return false;
  const { rowCount } = await db.query('SELECT 1 FROM partner_keys WHERE key_hash = $1', [hashPartnerKey(header)]);
  return (rowCount ?? 0) > 0;
}

/**
 * Hook das rotas da API de parceiros: sem chave ou com chave inválida, responde `401` com
 * `{"error":"unauthorized"}`. Não usa sessão, cookie nem CSRF. A F04 o monta como `onRequest`
 * (`src/partner/routes.ts`), que roda antes de o corpo ser lido: assim a chave vem antes do corpo.
 */
export async function requirePartnerKey(request: FastifyRequest, reply: FastifyReply) {
  const valid = await verifyPartnerKey(request.server.db, request.headers['x-api-key']);
  if (!valid) {
    return reply.code(401).type('application/json; charset=utf-8').send({ error: 'unauthorized' });
  }
}
