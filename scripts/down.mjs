// npm run down — derruba tudo que o `npm run up` iniciou (o volume do banco é mantido).
import { compose, ensureDocker, leftoverGateProjects } from './lib/compose.mjs';

ensureDocker();

const { status } = compose(['down', '--remove-orphans']);

// Um projeto de gates interrompido no meio também é encerrado.
for (const project of leftoverGateProjects()) {
  compose(['-p', project, 'down', '-v', '--remove-orphans'], { quiet: true });
}

if (status !== 0) process.exit(status ?? 1);
console.log('Catraca derrubada.');
