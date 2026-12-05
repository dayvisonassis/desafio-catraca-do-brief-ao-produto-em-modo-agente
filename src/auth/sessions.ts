import { createHash, randomBytes } from 'node:crypto';
import type { Queryable } from '../db/pool.ts';
import { newId } from '../lib/ids.ts';
import type { Role, SessionUser } from './types.ts';

export const SESSION_COOKIE = 'catraca_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionCookieOptions() {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, maxAge: SESSION_TTL_SECONDS };
}

/** Cria a sessão e devolve o token do cookie (só o hash dele vai para o banco). */
export async function createSession(db: Queryable, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (id, token_hash, user_id, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [newId('ses'), hashToken(token), userId, SESSION_TTL_SECONDS],
  );
  return token;
}

/** Usuário da sessão válida do token, ou `null`. */
export async function resolveSession(db: Queryable, token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const { rows } = await db.query<{ id: string; name: string; email: string; role: Role }>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function destroySession(db: Queryable, token: string | undefined): Promise<void> {
  if (!token) return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}
