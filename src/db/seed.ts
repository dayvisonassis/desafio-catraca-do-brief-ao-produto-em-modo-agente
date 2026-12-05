import { pathToFileURL } from 'node:url';
import { hashPassword } from '../auth/passwords.ts';
import type { Role } from '../auth/types.ts';
import { loadConfig } from '../config.ts';
import { newId } from '../lib/ids.ts';
import { hashPartnerKey } from '../partner/apiKey.ts';
import { migrate } from './migrate.ts';
import { createPool, type Queryable } from './pool.ts';

export const SEED_PASSWORD = 'catraca123';
export const PARTNER_KEY = 'catraca-parceiro-local';

export const SEED_ACCOUNTS: ReadonlyArray<{ name: string; email: string; role: Role }> = [
  { name: 'Organizador A', email: 'organizador.a@catraca.local', role: 'organizer' },
  { name: 'Organizador B', email: 'organizador.b@catraca.local', role: 'organizer' },
  { name: 'Participante', email: 'participante@catraca.local', role: 'participant' },
];

/**
 * Cria as contas fixas e a chave de parceiro. Idempotente: o que já existe não é duplicado nem
 * alterado (senhas e chave continuam as mesmas).
 */
export async function seed(db: Queryable): Promise<void> {
  for (const account of SEED_ACCOUNTS) {
    const existing = await db.query('SELECT 1 FROM users WHERE email = $1', [account.email]);
    if (existing.rowCount) continue;
    const passwordHash = await hashPassword(SEED_PASSWORD);
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [newId('usr'), account.name, account.email, passwordHash, account.role],
    );
  }

  await db.query(
    `INSERT INTO partner_keys (id, name, key_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (key_hash) DO NOTHING`,
    [newId('pk'), 'Parceiro local', hashPartnerKey(PARTNER_KEY)],
  );
}

// Execução direta (`node src/db/seed.ts`, usada por `npm run seed`).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pool = createPool(loadConfig().databaseUrl);
  try {
    await migrate(pool);
    await seed(pool);
    console.log('Seed aplicada: 2 organizadores, 1 participante e a chave de parceiro.');
  } finally {
    await pool.end();
  }
}
