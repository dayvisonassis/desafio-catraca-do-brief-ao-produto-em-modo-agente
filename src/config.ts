export interface Config {
  databaseUrl: string;
  port: number;
  /** Multiplicador dos atrasos do gateway simulado e da varredura do worker; 1 = tempos do brief. */
  gatewayDelayFactor: number;
}

/** Variável que encurta os atrasos do gateway. Só o comando dos testes a define; o `up`, nunca. */
export const GATEWAY_DELAY_FACTOR_VAR = 'CATRACA_GATEWAY_DELAY_FACTOR';

const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/**
 * Fator de atraso do gateway a partir do ambiente: 1 quando a variável não existe (ou está vazia);
 * senão um número em `(0, 1]`. Qualquer outro valor faz o app falhar ao subir, nomeando a variável.
 */
export function readGatewayDelayFactor(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[GATEWAY_DELAY_FACTOR_VAR];
  if (raw === undefined || raw.trim() === '') return 1;
  const text = raw.trim();
  // Só decimal simples ("0.05", "1"): sem o hexadecimal, o expoente e o sinal que `Number` aceitaria.
  const factor = DECIMAL.test(text) ? Number(text) : Number.NaN;
  if (!Number.isFinite(factor) || factor <= 0 || factor > 1) {
    throw new Error(`${GATEWAY_DELAY_FACTOR_VAR} inválida: ${raw} (use um número maior que 0 e até 1)`);
  }
  return factor;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL não está definida');
  }
  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }
  return { databaseUrl, port, gatewayDelayFactor: readGatewayDelayFactor(env) };
}
