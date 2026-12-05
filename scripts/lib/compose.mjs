// Utilitários dos scripts de host. Só módulos nativos do Node: o `npm run up` roda num
// clone limpo, sem `npm install`.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SEED_INFO = {
  password: 'catraca123',
  accounts: [
    ['Organizador A', 'organizador.a@catraca.local'],
    ['Organizador B', 'organizador.b@catraca.local'],
    ['Participante', 'participante@catraca.local'],
  ],
  partnerKey: 'catraca-parceiro-local',
};

export function hostPort() {
  return process.env.CATRACA_PORT || '3000';
}

/** Nome de projeto que o Docker Compose deriva da pasta (minúsculas, só [a-z0-9_-]). */
export function defaultProjectName(dir = repoRoot) {
  return path
    .basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^[^a-z0-9]+/, '');
}

export function ensureDocker() {
  const result = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    console.error('Docker com Docker Compose v2 é necessário e precisa estar em execução.');
    process.exit(1);
  }
}

/** Roda `docker compose <args>` na raiz do repositório, com a saída na tela. */
export function compose(args, options = {}) {
  const result = spawnSync('docker', ['compose', ...args], {
    cwd: repoRoot,
    stdio: options.quiet ? 'pipe' : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, ...(options.env ?? {}) },
  });
  if (result.error) throw result.error;
  return result;
}

/** Como `compose`, mas mostra a saída ao vivo e também a devolve (para diagnosticar falhas). */
export function composeTee(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['compose', ...args], { cwd: repoRoot, env: process.env });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
      process.stderr.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, output }));
  });
}

/** Projetos compose de gates desta pasta que ficaram no ar (ex.: execução interrompida). */
export function leftoverGateProjects() {
  const result = spawnSync('docker', ['compose', 'ls', '-a', '--format', 'json'], { encoding: 'utf8' });
  if (result.status !== 0) return [];
  const prefix = `${defaultProjectName()}-gates`;
  try {
    return JSON.parse(result.stdout || '[]')
      .map((project) => project.Name)
      .filter((name) => typeof name === 'string' && name.startsWith(prefix));
  } catch {
    return [];
  }
}
