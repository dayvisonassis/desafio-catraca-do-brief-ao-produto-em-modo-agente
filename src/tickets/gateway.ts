// Gateway de pagamento simulado (AGENTS.md, seção 5.4), como regra pura: o resultado e o atraso são
// decididos na compra pelo final do cartão e gravados no pagamento; o worker aplica o resultado
// quando o prazo vence.

export type PaymentOutcome = 'approved' | 'declined';

export interface PaymentDecision {
  outcome: PaymentOutcome;
  /** Atraso da resposta do gateway, em milissegundos, já multiplicado pelo fator. */
  delayMs: number;
}

/** Fonte de números em `[0, 1)`; testes passam uma fonte fixa. */
export type RandomFraction = () => number;

interface DelayRange {
  minMs: number;
  spanMs: number;
}

/** Rápido: 2 a 4 s (folga de ~0,9 s para "confirmado em até 5 s", contando a varredura de 100 ms). */
export const FAST_DELAY: Readonly<DelayRange> = { minMs: 2000, spanMs: 2000 };
/** Lento: 30 a 40 s. */
export const SLOW_DELAY: Readonly<DelayRange> = { minMs: 30_000, spanMs: 10_000 };

/** Intervalo da varredura do worker no modo padrão, e o mínimo com qualquer fator. */
export const SWEEP_INTERVAL_MS = 100;
export const MIN_SWEEP_INTERVAL_MS = 20;

const TABLE: Readonly<Record<string, { outcome: PaymentOutcome; range: Readonly<DelayRange> }>> = {
  '0001': { outcome: 'approved', range: FAST_DELAY },
  '0002': { outcome: 'declined', range: FAST_DELAY },
  '0003': { outcome: 'approved', range: SLOW_DELAY },
  '0004': { outcome: 'declined', range: SLOW_DELAY },
};

const OTHER = { outcome: 'declined' as const, range: FAST_DELAY };

/**
 * Decide a resposta do gateway pelo final do cartão (`0001` aprovado rápido, `0002` recusado
 * rápido, `0003` aprovado lento, `0004` recusado lento, outro final recusado rápido). O atraso é
 * sorteado na faixa e multiplicado por `factor` (1 no modo padrão; os testes encurtam).
 */
export function decidePayment(cardNumber: string, random: RandomFraction = Math.random, factor = 1): PaymentDecision {
  const { outcome, range } = TABLE[cardNumber.trim().slice(-4)] ?? OTHER;
  const delayMs = Math.round((range.minMs + random() * range.spanMs) * factor);
  return { outcome, delayMs };
}

/** Intervalo entre as voltas do worker: 100 ms vezes o fator, nunca abaixo de 20 ms. */
export function sweepIntervalMs(factor = 1): number {
  return Math.max(MIN_SWEEP_INTERVAL_MS, Math.round(SWEEP_INTERVAL_MS * factor));
}
