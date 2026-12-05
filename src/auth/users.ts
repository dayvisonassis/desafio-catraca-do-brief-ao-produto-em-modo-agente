import type { Queryable } from '../db/pool.ts';
import { newId } from '../lib/ids.ts';
import type { Role } from './types.ts';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
}

export async function findUserByEmail(db: Queryable, email: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(
    'SELECT id, name, email, password_hash, role FROM users WHERE email = $1',
    [email.trim().toLowerCase()],
  );
  return rows[0] ?? null;
}

/** Cria uma conta de participante. Devolve `null` se o e-mail já estiver cadastrado. */
export async function createParticipant(
  db: Queryable,
  input: { name: string; email: string; passwordHash: string },
): Promise<{ id: string } | null> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES ($1, $2, $3, $4, 'participant')
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [newId('usr'), input.name, input.email.trim().toLowerCase(), input.passwordHash],
  );
  return rows[0] ?? null;
}
