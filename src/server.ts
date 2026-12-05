import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db/pool.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

const app = await buildApp({ pool, logger: true });
await app.listen({ host: '0.0.0.0', port: config.port });

async function shutdown(): Promise<void> {
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
