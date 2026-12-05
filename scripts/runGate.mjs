// npm run gates [-- <ids...> <arquivos .test.ts...>]
// Roda os gates dentro do Docker, num projeto compose isolado e exclusivo desta execução:
// Postgres próprio sem porta no host, mesma imagem do app. Ao terminar — com sucesso, falha
// ou Ctrl+C — derruba tudo com `down -v`. Não usa as portas do `npm run up` e não altera
// arquivos versionados. Só módulos nativos do Node no host.
import { compose, defaultProjectName, ensureDocker } from './lib/compose.mjs';

ensureDocker();

const args = process.argv.slice(2);
const project = `${defaultProjectName()}-gates-${process.pid}`;
const env = { GATES_IMAGE: `${defaultProjectName()}-gates:local` };
const base = ['-p', project, '-f', 'docker-compose.gates.yml'];

// Ctrl+C chega ao `docker compose run`, que encerra; o `finally` abaixo ainda derruba o projeto.
process.on('SIGINT', () => {});

let result;
try {
  result = compose([...base, 'run', '--build', '--rm', 'gates', 'node', 'scripts/check.mjs', ...args], { env });
} finally {
  compose([...base, 'down', '-v', '--remove-orphans'], { env, quiet: true });
}

process.exit(result?.status ?? 1);
