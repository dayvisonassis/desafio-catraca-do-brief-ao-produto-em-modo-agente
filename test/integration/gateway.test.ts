// Integração do worker de pagamentos do gateway simulado (GATEWAY-01): o app real sobe com o worker
// (`buildApp`, `onReady`/`onClose`), as compras entram por HTTP e o status é lido do Postgres dos
// gates. O gate roda com CATRACA_GATEWAY_DELAY_FACTOR=0.05: rápido 100 a 225 ms, lento 1,5 a 2 s,
// varredura a cada 20 ms. Os prazos reais (5 s, 30 a 40 s, 45 s) não são provados aqui (spec, seção 7).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.ts';
import type { Pool } from '../../src/db/pool.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { closeTestPool, getTestPool } from '../support/db.ts';
import { request } from '../support/http.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria o próprio evento (nome com marcador único) e lê só os ingressos dele.
// Esperas pelo worker: consulta repetida a cada 25 ms com limite de tempo, nunca uma pausa fixa.

const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;

interface TicketRow {
  id: string;
  status: string;
  card_last4: string;
  processed: boolean;
}

interface Session {
  baseUrl: string;
  pool: Pool;
  organizerCookie: string;
  participantCookie: string;
}

async function openSession(baseUrl: string, pool: Pool): Promise<Session> {
  const organizer = await createUser(pool, { role: 'organizer' });
  const participant = await createUser(pool, { role: 'participant' });
  return {
    baseUrl,
    pool,
    organizerCookie: await loginCookie(baseUrl, organizer.email, organizer.password),
    participantCookie: await loginCookie(baseUrl, participant.email, participant.password),
  };
}

/** Cria e publica um evento pelos formulários do organizador; lança se algo falhar. */
async function createPublishedEvent(session: Session, capacity = 5): Promise<string> {
  const form = {
    nome: `Gateway ${randomBytes(4).toString('hex')}`,
    inicio: '2030-06-15T20:00',
    local: 'Teatro',
    lotacao: String(capacity),
    preco: '80,00',
  };
  const created = await request(session.baseUrl, '/organizador/eventos', { form, cookie: session.organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(session.baseUrl, `/organizador/eventos/${id}/publicar`, {
    method: 'POST',
    cookie: session.organizerCookie,
  });
  if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  return id;
}

/** Compra como participante; devolve o status da resposta (303 aceita, 409 esgotado…). */
async function buy(session: Session, eventId: string, card: string): Promise<number> {
  const response = await request(session.baseUrl, `/eventos/${eventId}/comprar`, {
    form: { cartao: card },
    cookie: session.participantCookie,
  });
  return response.status;
}

/** Compra que precisa ser aceita (arrange); lança se não for. */
async function mustBuy(session: Session, eventId: string, card: string): Promise<void> {
  const status = await buy(session, eventId, card);
  if (status !== 303) throw new Error(`compra com ${card} não foi aceita: ${status}`);
}

/** Ingressos do evento com o final do cartão do pagamento, por final. */
async function ticketsByCard(pool: Pool, eventId: string): Promise<Map<string, TicketRow>> {
  const { rows } = await pool.query<TicketRow>(
    `SELECT t.id, t.status, p.card_last4, p.processed_at IS NOT NULL AS processed
       FROM tickets t JOIN payments p ON p.ticket_id = t.id
      WHERE t.event_id = $1`,
    [eventId],
  );
  return new Map(rows.map((row) => [row.card_last4, row]));
}

/** Consulta repetida até `done`, com limite de tempo; devolve a última leitura. */
async function waitUntil<T>(read: () => Promise<T>, done: (value: T) => boolean, limitMs = WAIT_LIMIT_MS): Promise<T> {
  const deadline = Date.now() + limitMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await delay(POLL_MS);
    value = await read();
  }
  return value;
}

/** Status de cada final, depois que os finais pedidos tiverem o pagamento processado. */
async function settledStatuses(pool: Pool, eventId: string, cards: string[]): Promise<Record<string, string>> {
  const tickets = await waitUntil(
    () => ticketsByCard(pool, eventId),
    (map) => cards.every((card) => map.get(card)?.processed === true),
  );
  return Object.fromEntries(cards.map((card) => [card, tickets.get(card)?.status ?? 'ausente']));
}

describe('worker de pagamentos com o app no ar', () => {
  let ctx: TestApp;
  let session: Session;

  before(async () => {
    ctx = await startTestApp();
    session = await openSession(ctx.baseUrl, ctx.pool);
  });

  after(async () => {
    await ctx.close();
  });

  test('final 0001 fica confirmado (R08)', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000001');

    assert.deepEqual(await settledStatuses(ctx.pool, eventId, ['0001']), { '0001': 'confirmed' });
  });

  test('finais 0002 e 0009 ficam recusados (R08)', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000002');
    await mustBuy(session, eventId, '4000000000000009');

    assert.deepEqual(await settledStatuses(ctx.pool, eventId, ['0002', '0009']), {
      '0002': 'declined',
      '0009': 'declined',
    });
  });

  test('finais 0003 e 0004 continuam pendentes quando um pagamento rápido já foi processado, e depois ficam confirmado e recusado', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000003');
    await mustBuy(session, eventId, '4000000000000004');
    await mustBuy(session, eventId, '4000000000000002');

    const afterFast = await settledStatuses(ctx.pool, eventId, ['0002']);
    const slowWhileFast = await ticketsByCard(ctx.pool, eventId);
    const final = await settledStatuses(ctx.pool, eventId, ['0003', '0004']);

    assert.deepEqual(
      {
        afterFast,
        '0003 quando o rápido resolveu': slowWhileFast.get('0003')?.status,
        '0004 quando o rápido resolveu': slowWhileFast.get('0004')?.status,
        final,
      },
      {
        afterFast: { '0002': 'declined' },
        '0003 quando o rápido resolveu': 'pending',
        '0004 quando o rápido resolveu': 'pending',
        final: { '0003': 'confirmed', '0004': 'declined' },
      },
    );
  });

  test('cartão lento não atrasa outro: 0001 comprado depois de um 0003 confirma enquanto o 0003 segue pendente (AC-F03-09)', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000003');
    await mustBuy(session, eventId, '4000000000000001');

    const fast = await settledStatuses(ctx.pool, eventId, ['0001']);
    const slow = (await ticketsByCard(ctx.pool, eventId)).get('0003');

    assert.deepEqual({ fast, slow: slow?.status }, { fast: { '0001': 'confirmed' }, slow: 'pending' });
  });

  test('pendente ocupa vaga até o gateway responder e a recusa libera a vaga para outra compra (R05, R08)', async () => {
    // Final 0004 (recusa lenta, 1,5 a 2 s com o fator 0,05): a segunda compra chega com o primeiro
    // ingresso certamente pendente.
    const eventId = await createPublishedEvent(session, 1);
    await mustBuy(session, eventId, '4000000000000004');

    const whilePending = await buy(session, eventId, '4000000000000001');
    await settledStatuses(ctx.pool, eventId, ['0004']);
    const afterDecline = await buy(session, eventId, '4000000000000001');

    assert.deepEqual({ whilePending, afterDecline }, { whilePending: 409, afterDecline: 303 });
  });

  test('dez pagamentos vencidos ao mesmo tempo se resolvem todos', async () => {
    const eventId = await createPublishedEvent(session, 10);
    const statuses = await Promise.all(
      Array.from({ length: 10 }, () => buy(session, eventId, '4000000000000001')),
    );
    if (statuses.some((status) => status !== 303)) throw new Error(`compras não aceitas: ${statuses.join(', ')}`);

    const tickets = await waitUntil(
      () => ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [eventId]),
      (result) => result.rows.length === 10 && result.rows.every((row) => row.status !== 'pending'),
    );

    assert.deepEqual(
      tickets.rows.map((row) => row.status),
      Array.from({ length: 10 }, () => 'confirmed'),
    );
  });

  test('resposta do gateway só muda ingresso pendente: cancelado e estornado continuam como estão (R11)', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000003');
    await mustBuy(session, eventId, '4000000000000004');
    const bought = await ticketsByCard(ctx.pool, eventId);
    await ctx.pool.query("UPDATE tickets SET status = 'cancelled' WHERE id = $1", [bought.get('0003')?.id]);
    await ctx.pool.query("UPDATE tickets SET status = 'refunded' WHERE id = $1", [bought.get('0004')?.id]);

    const statuses = await settledStatuses(ctx.pool, eventId, ['0003', '0004']);
    const processed = await ticketsByCard(ctx.pool, eventId);

    assert.deepEqual(
      { statuses, processed: [processed.get('0003')?.processed, processed.get('0004')?.processed] },
      { statuses: { '0003': 'cancelled', '0004': 'refunded' }, processed: [true, true] },
    );
  });

  test('evento cancelado não recebe a resposta do gateway: o ingresso continua pendente e o pagamento é marcado processado', async () => {
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000003');
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [eventId]);

    const statuses = await settledStatuses(ctx.pool, eventId, ['0003']);

    assert.deepEqual(statuses, { '0003': 'pending' });
  });
});

describe('pagamento pendente quando o app para (AC-F03-12)', () => {
  let pool: Pool;

  before(async () => {
    pool = await getTestPool();
  });

  after(async () => {
    await closeTestPool();
  });

  async function listen(app: FastifyInstance): Promise<string> {
    await app.listen({ host: '127.0.0.1', port: 0 });
    return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  }

  test('pagamento pendente com o app parado é resolvido pelo worker do app que sobe depois', async () => {
    // App 1, com o worker: recebe a compra lenta e para antes do prazo.
    const first = await buildApp({ pool });
    const session = await openSession(await listen(first), pool);
    const eventId = await createPublishedEvent(session);
    await mustBuy(session, eventId, '4000000000000003');
    await first.close();

    // Com o app parado, o prazo vence e ninguém responde.
    const due = await waitUntil(
      () =>
        pool.query<{ due: boolean }>(
          `SELECT p.due_at <= now() AS due FROM payments p JOIN tickets t ON t.id = p.ticket_id WHERE t.event_id = $1`,
          [eventId],
        ),
      (result) => result.rows[0]?.due === true,
    );
    if (due.rows[0]?.due !== true) throw new Error('o prazo do pagamento não venceu dentro do limite');
    const whileDown = (await ticketsByCard(pool, eventId)).get('0003');

    // App 2: o worker sobe com ele e resolve o que venceu.
    const second = await buildApp({ pool });
    try {
      await listen(second);
      const afterRestart = await settledStatuses(pool, eventId, ['0003']);

      assert.deepEqual(
        { whileDown: { status: whileDown?.status, processed: whileDown?.processed }, afterRestart },
        { whileDown: { status: 'pending', processed: false }, afterRestart: { '0003': 'confirmed' } },
      );
    } finally {
      await second.close();
    }
  });
});
