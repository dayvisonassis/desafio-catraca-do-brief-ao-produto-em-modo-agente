// Harness da suíte de integração: banco de teste do projeto de gates.
import { migrate } from '../../src/db/migrate.ts';
import { createPool, type Pool } from '../../src/db/pool.ts';

let shared: Promise<Pool> | undefined;

export function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL não definida: rode os testes de integração com `npm run gates`.');
  }
  return url;
}

/** Pool do banco de teste, migrado uma vez por processo (cada arquivo de teste é um processo). */
export function getTestPool(): Promise<Pool> {
  shared ??= (async () => {
    const pool = createPool(testDatabaseUrl());
    await migrate(pool);
    return pool;
  })();
  return shared;
}

export async function closeTestPool(): Promise<void> {
  if (!shared) return;
  const pool = await shared;
  shared = undefined;
  await pool.end();
}
