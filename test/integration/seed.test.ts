// Integração de src/db/seed.ts (SEED-01): contas fixas, chave de parceiro, idempotência e login das
// contas da seed. Política de dados: as contas `@catraca.local` só aparecem porque este arquivo roda
// `seed(pool)`; as contagens são só delas (critério da própria seed), nunca da tabela inteira.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { request, sessionCookieFrom } from '../support/http.ts';

/** SHA-256 hex de `catraca-parceiro-local`, calculado fora do produto (contrato, `partner-key-seeded`). */
const PARTNER_KEY_SHA256 = '2cf111c6c74518adc4b3c000877340f33282c6a6479a0a0c3b51522d036112c8';
const SEED_PASSWORD = 'catraca123';

let ctx: TestApp;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
});

after(async () => {
  await ctx.close();
});

interface SeedAccountRow {
  id: string;
  email: string;
  name: string;
  role: string;
  password_hash: string;
}

async function seedAccounts(): Promise<SeedAccountRow[]> {
  const { rows } = await ctx.pool.query<SeedAccountRow>(
    "SELECT id, email, name, role, password_hash FROM users WHERE email LIKE '%@catraca.local' ORDER BY email",
  );
  return rows;
}

async function seededPartnerKeys(): Promise<Array<{ id: string; name: string; key_hash: string }>> {
  const { rows } = await ctx.pool.query<{ id: string; name: string; key_hash: string }>(
    "SELECT id, name, key_hash FROM partner_keys WHERE name = 'Parceiro local' ORDER BY id",
  );
  return rows;
}

describe('seed', () => {
  test('cria os dois organizadores e o participante com nomes, e-mails e papéis fixos', async () => {
    const accounts = await seedAccounts();

    assert.deepEqual(
      accounts.map(({ email, name, role }) => ({ email, name, role })),
      [
        { email: 'organizador.a@catraca.local', name: 'Organizador A', role: 'organizer' },
        { email: 'organizador.b@catraca.local', name: 'Organizador B', role: 'organizer' },
        { email: 'participante@catraca.local', name: 'Participante', role: 'participant' },
      ],
    );
    for (const account of accounts) {
      assert.match(account.password_hash, /^scrypt\$16384\$8\$1\$[^$]+\$[^$]+$/);
    }
  });

  test('guarda a chave catraca-parceiro-local só como SHA-256 hex', async () => {
    const keys = await seededPartnerKeys();

    assert.deepEqual(
      keys.map(({ name, key_hash }) => ({ name, key_hash })),
      [{ name: 'Parceiro local', key_hash: PARTNER_KEY_SHA256 }],
    );
  });

  test('rodada mais duas vezes continua com 3 contas @catraca.local e 1 chave de parceiro', async () => {
    await seed(ctx.pool);
    await seed(ctx.pool);

    const { rows } = await ctx.pool.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM users WHERE email LIKE '%@catraca.local'",
    );
    assert.equal(rows[0]?.total, 3);
    assert.equal((await seededPartnerKeys()).length, 1);
  });

  test('rodada de novo não altera ids, hashes de senha nem a chave', async () => {
    const accountsBefore = await seedAccounts();
    const keysBefore = await seededPartnerKeys();

    await seed(ctx.pool);

    assert.deepEqual(await seedAccounts(), accountsBefore);
    assert.deepEqual(await seededPartnerKeys(), keysBefore);
  });
});

describe('POST /entrar com as contas da seed', () => {
  test('organizador.a@catraca.local entra com catraca123 e vai para /organizador', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'organizador.a@catraca.local', senha: SEED_PASSWORD },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/organizador');
    assert.ok(sessionCookieFrom(response), 'o login devolve o cookie de sessão');
  });

  test('organizador.b@catraca.local entra com catraca123 e vai para /organizador', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'organizador.b@catraca.local', senha: SEED_PASSWORD },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/organizador');
    assert.ok(sessionCookieFrom(response), 'o login devolve o cookie de sessão');
  });

  test('participante@catraca.local entra com catraca123 e vai para /', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'participante@catraca.local', senha: SEED_PASSWORD },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/');
    assert.ok(sessionCookieFrom(response), 'o login devolve o cookie de sessão');
  });
});
