import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate } from './db/migrate.ts';
import { createPool } from './db/pool.ts';
import { seed } from './db/seed.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

// Migrações e seed rodam a cada subida; as duas são idempotentes.
await migrate(pool);
await seed(pool);

const app = await buildApp({ pool, logger: true, gatewayDelayFactor: config.gatewayDelayFactor });
await app.listen({ host: '0.0.0.0', port: config.port });

async function shutdown(): Promise<void> {
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
