import { type Pool, withTransaction } from '../db/pool.ts';
import { duePaymentIds, type SettleOutcome, settlePaymentRow } from './repository.ts';

/** Pagamentos lidos por volta; com o lote cheio, a volta seguinte começa sem esperar o intervalo. */
export const SWEEP_BATCH = 100;

/**
 * Aplica a resposta do gateway de um pagamento, numa transação própria (trava o evento, marca o
 * pagamento e só muda ingresso ainda pendente de evento não cancelado).
 */
export function settlePayment(pool: Pool, paymentId: string): Promise<SettleOutcome> {
  return withTransaction(pool, (client) => settlePaymentRow(client, paymentId));
}

export interface PaymentWorkerOptions {
  /** Intervalo entre o fim de uma volta e o começo da seguinte. */
  intervalMs: number;
  /** Registro de erro (uma volta com erro não para o worker). */
  log: (error: unknown) => void;
}

export interface PaymentWorker {
  /** Para o worker e espera a volta em andamento terminar. */
  stop(): Promise<void>;
}

/**
 * Worker de pagamentos, no processo do app: a cada `intervalMs` lê os pagamentos vencidos
 * (`due_at <= now()`, `processed_at` nulo) e aplica cada um na sua transação. Voltas encadeadas
 * (a seguinte só é agendada quando a anterior termina, sem sobreposição); a primeira roda já ao
 * iniciar, e resolve o que venceu enquanto o app estava parado. Cada pagamento tem o seu prazo no
 * banco: um pagamento lento nunca atrasa outro.
 */
export function startPaymentWorker(pool: Pool, { intervalMs, log }: PaymentWorkerOptions): PaymentWorker {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();

  async function sweep(): Promise<number> {
    const ids = await duePaymentIds(pool, SWEEP_BATCH);
    for (const id of ids) {
      if (stopped) break;
      try {
        await settlePayment(pool, id);
      } catch (error) {
        log(error);
      }
    }
    return ids.length;
  }

  function lap(): void {
    timer = undefined;
    running = sweep()
      .catch((error: unknown) => {
        log(error);
        return 0;
      })
      .then((processed) => {
        if (stopped) return;
        timer = setTimeout(lap, processed >= SWEEP_BATCH ? 0 : intervalMs);
      });
  }

  lap();

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}
