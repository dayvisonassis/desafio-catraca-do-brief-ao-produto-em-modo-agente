// Integração de GET /healthz. O caso "200 {"status":"ok"} com o banco no ar" já está em
// harness.test.ts; aqui fica o caso do banco que não responde (spec, seção 5).
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { describe, test } from 'node:test';
import { buildApp } from '../../src/app.ts';
import { createPool } from '../../src/db/pool.ts';
import { request } from '../support/http.ts';

describe('GET /healthz', () => {
  test('responde 503 {"status":"unavailable"} quando o banco não responde', async () => {
    // Pool real apontado para uma porta onde nenhum Postgres escuta: o banco "fora do ar".
    const unreachablePool = createPool('postgres://catraca:catraca@127.0.0.1:1/catraca_test');
    const app = await buildApp({ pool: unreachablePool });
    try {
      await app.listen({ host: '127.0.0.1', port: 0 });
      const { port } = app.server.address() as AddressInfo;

      const response = await request(`http://127.0.0.1:${port}`, '/healthz');

      assert.equal(response.status, 503);
      assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
      assert.deepEqual(response.json(), { status: 'unavailable' });
    } finally {
      await app.close();
      await unreachablePool.end();
    }
  });
});
