// npm run seed — roda a seed de novo dentro do container do app. É idempotente.
import { compose, ensureDocker } from './lib/compose.mjs';

ensureDocker();

const running = compose(['ps', '--status', 'running', '--services'], { quiet: true });
if (!running.stdout.split(/\r?\n/).includes('app')) {
  console.error('A stack não está no ar. Rode `npm run up` primeiro.');
  process.exit(1);
}

const { status } = compose(['exec', '-T', 'app', 'node', 'src/db/seed.ts']);
process.exit(status ?? 1);
