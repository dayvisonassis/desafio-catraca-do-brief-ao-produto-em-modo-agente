// Integração de `requirePartnerKey` (src/partner/apiKey.ts), que a F04 monta nas rotas da API de
// parceiros. Aqui ele é montado numa rota só deste arquivo, no app real (`buildApp`), antes do
// `listen` — por isso o app é montado aqui e não com `startTestApp()`.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.ts';
import { seed } from '../../src/db/seed.ts';
import { requirePartnerKey } from '../../src/partner/apiKey.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { closeTestPool, getTestPool } from '../support/db.ts';
import { request, type HttpResponse } from '../support/http.ts';

const PROTECTED_PATH = '/api/teste/rota-com-chave-de-parceiro';
const UNAUTHORIZED_BODY = '{"error":"unauthorized"}';

let app: FastifyInstance;
let baseUrl: string;

before(async () => {
  const pool = await getTestPool();
  await seed(pool);
  app = await buildApp({ pool });
  app.get(PROTECTED_PATH, { preHandler: requirePartnerKey }, async () => ({ ok: true }));
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app.close();
  await closeTestPool();
});

function assertUnauthorized(response: HttpResponse): void {
  assert.equal(response.status, 401);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(response.text, UNAUTHORIZED_BODY);
}

describe('requirePartnerKey', () => {
  test('sem o cabeçalho X-Api-Key responde 401 {"error":"unauthorized"}', async () => {
    const response = await request(baseUrl, PROTECTED_PATH);

    assertUnauthorized(response);
  });

  test('com X-Api-Key vazio responde 401 {"error":"unauthorized"}', async () => {
    const response = await request(baseUrl, PROTECTED_PATH, { headers: { 'x-api-key': '' } });

    assertUnauthorized(response);
  });

  test('com chave errada responde 401 {"error":"unauthorized"}', async () => {
    const response = await request(baseUrl, PROTECTED_PATH, { headers: { 'x-api-key': 'chave-errada' } });

    assertUnauthorized(response);
  });

  test('com a chave da seed em outra caixa responde 401 (comparação exata)', async () => {
    const response = await request(baseUrl, PROTECTED_PATH, { headers: { 'x-api-key': 'CATRACA-PARCEIRO-LOCAL' } });

    assertUnauthorized(response);
  });

  test("com SQL na chave (' OR '1'='1) responde 401", async () => {
    const response = await request(baseUrl, PROTECTED_PATH, { headers: { 'x-api-key': "' OR '1'='1" } });

    assertUnauthorized(response);
  });

  test('com sessão de organizador e sem chave responde 401 (a sessão não substitui a chave)', async () => {
    const pool = await getTestPool();
    const organizer = await createUser(pool, { role: 'organizer' });
    const cookie = await loginCookie(baseUrl, organizer.email, organizer.password);

    const response = await request(baseUrl, PROTECTED_PATH, { cookie });

    assertUnauthorized(response);
  });

  test('com a chave catraca-parceiro-local deixa a requisição seguir até a rota', async () => {
    const response = await request(baseUrl, PROTECTED_PATH, { headers: { 'x-api-key': 'catraca-parceiro-local' } });

    assert.equal(response.status, 200);
    assert.deepEqual(response.json(), { ok: true });
  });
});
