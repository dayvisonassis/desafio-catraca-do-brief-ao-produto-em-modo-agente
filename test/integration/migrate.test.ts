// Integração de src/db/migrate.ts e do esquema da migração 001 (spec, seção 6), contra o Postgres
// do projeto de gates.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { migrate } from '../../src/db/migrate.ts';
import { createPool, type Pool } from '../../src/db/pool.ts';
import { createUser, uniqueEmail } from '../support/auth.ts';
import { closeTestPool, getTestPool, testDatabaseUrl } from '../support/db.ts';

const MIGRATIONS_DIR = new URL('../../src/db/migrations/', import.meta.url);

let pool: Pool;

before(async () => {
  pool = await getTestPool();
});

after(async () => {
  await closeTestPool();
});

/** Pool cujo `search_path` é um schema novo e vazio: um banco "do zero" dentro do banco de teste. */
async function emptySchemaPool(): Promise<{ schema: string; pool: Pool }> {
  const schema = `migrate_test_${randomBytes(4).toString('hex')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(testDatabaseUrl());
  url.searchParams.set('options', `-c search_path=${schema}`);
  return { schema, pool: createPool(url.toString()) };
}

async function migrationFiles(): Promise<string[]> {
  return (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith('.sql')).sort();
}

describe('migrate', () => {
  test('num banco vazio aplica as migrações em ordem e, rodado de novo, não aplica nada', async () => {
    const empty = await emptySchemaPool();
    try {
      const files = await migrationFiles();

      const first = await migrate(empty.pool);
      const second = await migrate(empty.pool);

      assert.equal(first[0], '001_accounts.sql');
      assert.deepEqual(first, files);
      assert.deepEqual(second, []);
      const { rows } = await empty.pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      assert.deepEqual(
        rows.map((row) => row.version),
        files,
      );
    } finally {
      await empty.pool.end();
    }
  });

  test('num banco já migrado não aplica nada e não duplica o registro da 001', async () => {
    const applied = await migrate(pool);

    assert.deepEqual(applied, []);
    const { rows } = await pool.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM schema_migrations WHERE version = '001_accounts.sql'",
    );
    assert.equal(rows[0]?.total, 1);
  });

  test('duas execuções simultâneas terminam sem erro e sem aplicar nada', async () => {
    const results = await Promise.all([migrate(pool), migrate(pool)]);

    assert.deepEqual(results, [[], []]);
  });
});

describe('esquema da migração 001', () => {
  test('users recusa e-mail com maiúsculas (ck_users_email_lower)', async () => {
    const email = uniqueEmail('caixa').toUpperCase();

    await assert.rejects(
      pool.query("INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'X', $2, 'h', 'participant')", [
        `usr_${randomBytes(8).toString('hex')}`,
        email,
      ]),
      { code: '23514', constraint: 'ck_users_email_lower' },
    );
  });

  test('users recusa papel fora de organizer e participant (ck_users_role)', async () => {
    await assert.rejects(
      pool.query("INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'X', $2, 'h', 'admin')", [
        `usr_${randomBytes(8).toString('hex')}`,
        uniqueEmail('papel'),
      ]),
      { code: '23514', constraint: 'ck_users_role' },
    );
  });

  test('sessions recusa usuário inexistente (fk_sessions_user)', async () => {
    await assert.rejects(insertSession('usr_naoexiste000000'), { code: '23503', constraint: 'fk_sessions_user' });
  });

  test('apagar a conta apaga as sessões dela (ON DELETE CASCADE)', async () => {
    const user = await createUser(pool);
    await insertSession(user.id);

    await pool.query('DELETE FROM users WHERE id = $1', [user.id]);

    const { rows } = await pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM sessions WHERE user_id = $1',
      [user.id],
    );
    assert.equal(rows[0]?.total, 0);
  });
});

function insertSession(userId: string) {
  return pool.query(
    "INSERT INTO sessions (id, token_hash, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
    [`ses_${randomBytes(8).toString('hex')}`, randomBytes(32).toString('hex'), userId],
  );
}
