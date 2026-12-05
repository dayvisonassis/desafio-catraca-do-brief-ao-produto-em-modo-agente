// Ordem dos gates, executada DENTRO do container de gates (ver scripts/runGate.mjs).
// Uso: node scripts/check.mjs [ids...] [arquivos .test.ts...]
//   sem ids  → todos, na ordem lint → typecheck → test-unit → test-integration
//   arquivos → restringem as suítes de teste a esses arquivos
// Para na primeira falha e sai com código diferente de zero.
//
// CATRACA_GATEWAY_DELAY_FACTOR (F03) encurta os atrasos do gateway simulado e a varredura do worker
// de pagamentos. Só o gate test-integration a define (0.05); os outros gates rodam sem ela, e o
// `npm run up` nunca a define (ver GATES.md).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const GATEWAY_DELAY_FACTOR_VAR = 'CATRACA_GATEWAY_DELAY_FACTOR';
const INTEGRATION_GATEWAY_DELAY_FACTOR = '0.05';

/** Ambiente do processo sem a variável de atraso do gateway, mais `extra`. */
function gateEnv(extra = {}) {
  const env = { ...process.env };
  delete env[GATEWAY_DELAY_FACTOR_VAR];
  return { ...env, ...extra };
}

function sh(command, args, env = gateEnv()) {
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  return result.status === 0;
}

function listTests(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.ts'))
    .map((entry) => path.posix.join(entry.parentPath.replaceAll('\\', '/'), entry.name))
    .sort();
}

function suite(dir, extraArgs, selected, env = gateEnv()) {
  const all = listTests(dir);
  const files = selected.length ? all.filter((file) => selected.includes(file)) : all;
  if (selected.length && files.length === 0) {
    console.log(`(nenhum dos arquivos pedidos está em ${dir}/ — suíte pulada)`);
    return true;
  }
  if (files.length === 0) {
    console.error(`Nenhum teste encontrado em ${dir}/ (*.test.ts). Uma suíte vazia não prova nada.`);
    return false;
  }
  return sh('node', ['--test', '--test-reporter=spec', ...extraArgs, ...files], env);
}

const GATES = [
  { id: 'lint', label: 'Lint (ESLint, zero warnings)', run: (_files) => sh('npx', ['--no-install', 'eslint', '.', '--max-warnings=0']) },
  { id: 'typecheck', label: 'Typecheck (tsc --noEmit)', run: (_files) => sh('npx', ['--no-install', 'tsc', '--noEmit']) },
  { id: 'test-unit', label: 'Testes unitários (node:test)', run: (files) => suite('test/unit', [], files) },
  {
    id: 'test-integration',
    label: 'Testes de integração (node:test, Postgres real)',
    run: (files) =>
      suite('test/integration', ['--test-concurrency=1'], files, gateEnv({ [GATEWAY_DELAY_FACTOR_VAR]: INTEGRATION_GATEWAY_DELAY_FACTOR })),
  },
];

const args = process.argv.slice(2);
const files = args.filter((arg) => arg.endsWith('.test.ts')).map((file) => file.replaceAll('\\', '/'));
const ids = args.filter((arg) => !arg.endsWith('.test.ts'));
const unknown = ids.filter((id) => !GATES.some((gate) => gate.id === id));
if (unknown.length) {
  console.error(`Gate desconhecido: ${unknown.join(', ')}. Ids válidos: ${GATES.map((g) => g.id).join(', ')}`);
  process.exit(2);
}

const selected = ids.length ? GATES.filter((gate) => ids.includes(gate.id)) : GATES;
const results = [];
for (const gate of selected) {
  console.log(`\n=== [${gate.id}] ${gate.label} ===`);
  const ok = gate.run(files);
  results.push({ id: gate.id, ok });
  if (!ok) break;
}

console.log('\nResumo dos gates:');
for (const { id, ok } of results) console.log(`  ${ok ? '✓' : '✗'} ${id}`);
for (const gate of selected.slice(results.length)) console.log(`  — ${gate.id} (não executado)`);

process.exit(results.every((result) => result.ok) && results.length === selected.length ? 0 : 1);
