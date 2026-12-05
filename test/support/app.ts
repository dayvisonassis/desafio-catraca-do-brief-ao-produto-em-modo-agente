// Harness da suíte de integração: o app real, numa porta aleatória, contra o banco de teste.
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.ts';
import type { Pool } from '../../src/db/pool.ts';
import { closeTestPool, getTestPool } from './db.ts';

export interface TestApp {
  /** Origem do app, ex.: `http://127.0.0.1:41234` (o mesmo papel de `$WEB` e `$API`). */
  baseUrl: string;
  pool: Pool;
  app: FastifyInstance;
  /** Fecha o servidor e o pool. Chame no `after()` do arquivo. */
  close(): Promise<void>;
}

export async function startTestApp(): Promise<TestApp> {
  const pool = await getTestPool();
  const app = await buildApp({ pool });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    pool,
    app,
    async close() {
      await app.close();
      await closeTestPool();
    },
  };
}
