// npm run up — sobe a stack inteira (banco, migrações, seed e app) e espera o produto responder.
import { SEED_INFO, compose, composeTee, ensureDocker, hostPort } from './lib/compose.mjs';

ensureDocker();

const port = hostPort();
const { status, output } = await composeTee(['up', '-d', '--build', '--wait', '--wait-timeout', '180']);

if (status !== 0) {
  console.error('\nA subida falhou.');
  if (/port is already allocated|address already in use|ports are not available/i.test(output)) {
    console.error(
      `A porta ${port} do host já está em uso. Libere-a ou escolha outra, por exemplo: ` +
        'CATRACA_PORT=3100 npm run up',
    );
  } else {
    console.error('Últimas linhas do log do app:');
    compose(['logs', '--tail', '80', 'app']);
  }
  process.exit(status ?? 1);
}

const origin = `http://localhost:${port}`;
console.log(`
Catraca no ar.
  $WEB  ${origin}
  $API  ${origin}

Contas da seed (senha ${SEED_INFO.password}):
${SEED_INFO.accounts.map(([name, email]) => `  ${name.padEnd(14)} ${email}`).join('\n')}

Chave de parceiro (X-Api-Key): ${SEED_INFO.partnerKey}

Para derrubar: npm run down
`);
