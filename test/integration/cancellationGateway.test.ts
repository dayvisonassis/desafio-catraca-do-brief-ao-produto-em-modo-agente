// Integração do cancelamento com o worker de pagamentos da F03 (CANCEL-01, R11): a resposta do gateway
// que chega depois do cancelamento não muda nenhum ingresso, e o cancelamento e o worker ao mesmo tempo
// nunca deixam ingresso confirmado ou pendente num evento cancelado. Por HTTP contra o app real e o
// Postgres dos gates (worker ligado, fator 0,05). Nenhum teste depende de uma janela de tempo: os
// pendentes duram porque são comprados pelo serviço com o fator 1 (30 a 40 s) ou porque o prazo do
// pagamento é empurrado para o futuro logo depois da compra; a resposta tardia é simulada trazendo o
// prazo para now() e esperando o worker por consulta repetida (spec, A10).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { purchaseTicket } from '../../src/tickets/purchase.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, type TestUser } from '../support/auth.ts';
import { readDashboard } from '../support/dashboard.ts';
import { type HttpResponse, request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos e lê só os ingressos deles.

const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;

let ctx: TestApp;
let owner: TestUser;
let ownerCookie: string;
let buyer: TestUser;
let buyerCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  owner = await createUser(ctx.pool, { role: 'organizer' });
  buyer = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  buyerCookie = await loginCookie(ctx.baseUrl, buyer.email, buyer.password);
});

after(async () => {
  await ctx.close();
});

function panelOf(c: number, p: number, k: number, v: number, revenue: string, e: number): string[][] {
  const values = [String(c), String(p), String(k), String(v), revenue, String(e)];
  return LABELS.map((label, index) => [label, values[index] ?? '']);
}

async function loadPanel(eventId: string): Promise<string[][]> {
  const page = await request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
  assert.equal(page.status, 200);
  return readDashboard(page.text).map((entry) => [entry.label, entry.value]);
}

function newEvent(capacity: number, price: string): Promise<CreatedEvent> {
  return createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity, price });
}

function cancel(eventId: string): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/organizador/eventos/${eventId}/cancelar`, { method: 'POST', cookie: ownerCookie });
}

interface Bought {
  id: string;
  code: string;
}

async function buyAtShowcase(eventId: string, card: string): Promise<Bought> {
  const response = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao: card }, cookie: buyerCookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
  const { rows } = await ctx.pool.query<Bought>(
    'SELECT id, code FROM tickets WHERE event_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
    [eventId],
  );
  if (!rows[0]) throw new Error('ingresso não encontrado depois da compra');
  return rows[0];
}

/** Compra pelo serviço com o fator 1 (spec, A10): o pagamento só vence em 2 a 40 s, conforme o final. */
async function buyWithRealDelay(eventId: string, card: string, channel: 'web' | 'api'): Promise<Bought> {
  const purchase =
    channel === 'web'
      ? { eventId, cardNumber: card, channel, userId: buyer.id, buyerEmail: buyer.email }
      : { eventId, cardNumber: card, channel, userId: null, buyerEmail: 'lento@example.com' };
  const result = await purchaseTicket(ctx.pool, purchase, { delayFactor: 1 });
  if (!result.ok) throw new Error(`compra recusada: ${result.reason}`);
  return { id: result.ticket.id, code: result.ticket.code };
}

async function ticketOf(ticketId: string): Promise<{ status: string; outcome: string; processed: boolean }> {
  const { rows } = await ctx.pool.query<{ status: string; outcome: string; processed: boolean }>(
    `SELECT t.status, p.outcome, p.processed_at IS NOT NULL AS processed
       FROM tickets t JOIN payments p ON p.ticket_id = t.id
      WHERE t.id = $1`,
    [ticketId],
  );
  if (!rows[0]) throw new Error(`ingresso ${ticketId} não existe`);
  return rows[0];
}

async function waitStatus(ticketId: string, status: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let current = (await ticketOf(ticketId)).status;
  while (current !== status && Date.now() < deadline) {
    await delay(POLL_MS);
    current = (await ticketOf(ticketId)).status;
  }
  if (current !== status) throw new Error(`ingresso ${ticketId} ficou ${current}, esperado ${status}`);
}

/**
 * Segura o pagamento ainda não processado: empurra o prazo para daqui a uma hora, logo depois da
 * compra. Devolve o atraso original (prazo − gravação, em segundos). Lança se o worker já o processou.
 */
async function holdPayment(ticketId: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ delay_s: number }>(
    `WITH old AS (SELECT id, due_at, created_at FROM payments WHERE ticket_id = $1 AND processed_at IS NULL)
     UPDATE payments p SET due_at = now() + interval '1 hour'
       FROM old
      WHERE p.id = old.id AND p.processed_at IS NULL
     RETURNING extract(epoch FROM old.due_at - old.created_at)::float8 AS delay_s`,
    [ticketId],
  );
  if (!rows[0]) throw new Error(`pagamento do ingresso ${ticketId} já processado ou inexistente`);
  return rows[0].delay_s;
}

/** Resposta tardia simulada: traz o prazo do pagamento ainda não processado para agora. */
async function releasePayment(ticketId: string): Promise<number> {
  const { rowCount } = await ctx.pool.query(
    'UPDATE payments SET due_at = now() WHERE ticket_id = $1 AND processed_at IS NULL',
    [ticketId],
  );
  return rowCount ?? 0;
}

async function waitProcessed(ticketId: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let processed = (await ticketOf(ticketId)).processed;
  while (!processed && Date.now() < deadline) {
    await delay(POLL_MS);
    processed = (await ticketOf(ticketId)).processed;
  }
  if (!processed) throw new Error(`pagamento do ingresso ${ticketId} não foi processado em ${WAIT_LIMIT_MS} ms`);
}

async function eventStatus(eventId: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [eventId]);
  if (!rows[0]) throw new Error(`evento ${eventId} não existe`);
  return rows[0].status;
}

describe('cancelamento × worker de pagamentos (R11)', () => {
  test('resposta tardia do gateway, aprovada ou recusada, não muda ingresso cancelado (AC-F07-05)', async () => {
    const event = await newEvent(5, '25,00');
    const g1 = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(g1.id, 'confirmed');
    const l1 = await buyWithRealDelay(event.id, '4000000000000003', 'web');
    const l2 = await buyWithRealDelay(event.id, '4000000000000004', 'api');
    assert.equal((await ticketOf(l1.id)).status, 'pending');
    assert.equal((await ticketOf(l2.id)).status, 'pending');

    const response = await cancel(event.id);
    assert.equal(response.status, 303);
    assert.equal((await ticketOf(l1.id)).status, 'cancelled');
    assert.equal((await ticketOf(l2.id)).status, 'cancelled');

    // O gateway responde agora: aprova L1 e recusa L2.
    assert.equal(await releasePayment(l1.id), 1);
    assert.equal(await releasePayment(l2.id), 1);
    await waitProcessed(l1.id);
    await waitProcessed(l2.id);

    assert.deepEqual(await ticketOf(l1.id), { status: 'cancelled', outcome: 'approved', processed: true });
    assert.deepEqual(await ticketOf(l2.id), { status: 'cancelled', outcome: 'declined', processed: true });
    assert.equal((await ticketOf(g1.id)).status, 'refunded');
    const l1Api = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${l1.id}`);
    assert.equal(l1Api.status, 200);
    assert.deepEqual(l1Api.json(), { ticketId: l1.id, code: l1.code, eventId: event.id, status: 'cancelled', checkedIn: false });
    const l2Api = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${l2.id}`);
    assert.equal(l2Api.status, 200);
    assert.deepEqual(l2Api.json(), { ticketId: l2.id, code: l2.code, eventId: event.id, status: 'cancelled', checkedIn: false });
    assert.deepEqual(await loadPanel(event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', 1));
  });

  test('com o fator do gate, o 0003 comprado pela API e cancelado continua cancelled depois do prazo do gateway (AC-F07-05)', async () => {
    const event = await newEvent(3, '25,00');
    const purchase = await partnerRequest(ctx.baseUrl, `/api/partner/events/${event.id}/purchases`, {
      json: { buyerEmail: 'api.lento@example.com', cardNumber: '4000000000000003' },
    });
    assert.equal(purchase.status, 202);
    const ticket = purchase.json() as { ticketId: string; code: string; status: string };
    assert.equal(ticket.status, 'pending');
    // Segura o pagamento antes do prazo do gateway (1,5 a 2 s com o fator 0,05): o teste não depende
    // de cancelar dentro dessa janela.
    const originalDelay = await holdPayment(ticket.ticketId);
    assert.ok(originalDelay >= 1.5 && originalDelay < 2.5, `prazo original de ${originalDelay} s`);
    const before = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${ticket.ticketId}`);
    assert.equal((before.json() as { status: string }).status, 'pending');
    assert.equal((await ticketOf(ticket.ticketId)).processed, false);

    const response = await cancel(event.id);

    assert.equal(response.status, 303);
    assert.equal((await ticketOf(ticket.ticketId)).status, 'cancelled');
    // O prazo do gateway chega: o worker processa o pagamento (aprovado) e não muda o ingresso.
    assert.equal(await releasePayment(ticket.ticketId), 1);
    await waitProcessed(ticket.ticketId);
    assert.deepEqual(await ticketOf(ticket.ticketId), { status: 'cancelled', outcome: 'approved', processed: true });
    const afterApi = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${ticket.ticketId}`);
    assert.equal(afterApi.status, 200);
    assert.deepEqual(afterApi.json(), {
      ticketId: ticket.ticketId,
      code: ticket.code,
      eventId: event.id,
      status: 'cancelled',
      checkedIn: false,
    });
  });

  test('cancelamento e resposta do gateway ao mesmo tempo nunca deixam ingresso confirmado ou pendente em evento cancelado (R11)', async (t) => {
    const outcomes: string[] = [];
    for (let round = 0; round < 10; round += 1) {
      const event = await newEvent(2, '10,00');
      const ticket = await buyWithRealDelay(event.id, '4000000000000001', 'web');

      const [, response] = await Promise.all([releasePayment(ticket.id), cancel(event.id)]);
      await waitProcessed(ticket.id);

      assert.equal(response.status, 303, `rodada ${round}`);
      assert.equal(await eventStatus(event.id), 'cancelled', `rodada ${round}`);
      const { status } = await ticketOf(ticket.id);
      assert.ok(status === 'refunded' || status === 'cancelled', `rodada ${round}: ingresso ${status}`);
      outcomes.push(status);
      const refunded = status === 'refunded' ? 1 : 0;
      assert.deepEqual(await loadPanel(event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', refunded), `rodada ${round}`);
    }
    assert.equal(outcomes.length, 10);
    const refundedRounds = outcomes.filter((status) => status === 'refunded').length;
    t.diagnostic(`worker antes do cancelamento (refunded): ${refundedRounds}; cancelamento antes (cancelled): ${10 - refundedRounds}`);
  });
});
