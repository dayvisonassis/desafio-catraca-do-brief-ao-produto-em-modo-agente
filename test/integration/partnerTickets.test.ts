// Integração de GET /api/partner/tickets/:ticketId (API-TICKETS-01, AC-F04-07, XF-08): a consulta de
// ingresso de qualquer canal, por HTTP contra o app real, com o worker de pagamentos no ar. O gate roda
// com CATRACA_GATEWAY_DELAY_FACTOR=0.05 (rápido 100 a 200 ms, lento 1,5 a 2 s); os prazos reais
// (5 s, 30 s, 45 s) ficam na verificação em tempo de execução.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';
import { createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos e ingressos e lê só os seus. Esperas pelo worker:
// consulta repetida a cada 25 ms com limite de tempo, nunca uma pausa fixa.

const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;
const JSON_TYPE = 'application/json; charset=utf-8';
const TICKET_NOT_FOUND = '{"error":"ticket_not_found"}';

interface Accepted {
  ticketId: string;
  code: string;
}

interface Consulted {
  ticketId: string;
  code: string;
  eventId: string;
  status: string;
  checkedIn: boolean;
}

let ctx: TestApp;
let organizerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

/** Compra pela API que precisa ser aceita (preparo); lança se não for. */
async function mustBuy(eventId: string, cardNumber: string): Promise<Accepted> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, {
    json: { buyerEmail: 'consulta@example.com', cardNumber },
  });
  if (response.status !== 202) throw new Error(`compra com ${cardNumber} não foi aceita: ${response.status} ${response.text}`);
  return response.json() as Accepted;
}

/** Compra na vitrine que precisa ser aceita (preparo); devolve o id e o código lidos do banco. */
async function mustBuyInShowcase(eventId: string, cartao: string): Promise<Accepted> {
  const response = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao }, cookie: participantCookie });
  if (response.status !== 303) throw new Error(`compra na vitrine falhou: ${response.status}`);
  const { rows } = await ctx.pool.query<{ id: string; code: string }>(
    "SELECT id, code FROM tickets WHERE event_id = $1 AND channel = 'web'",
    [eventId],
  );
  if (rows.length !== 1 || !rows[0]) throw new Error(`esperava 1 ingresso da vitrine no evento, achou ${rows.length}`);
  return { ticketId: rows[0].id, code: rows[0].code };
}

/** Consulta que precisa responder 200 (esperas e preparo); lança se não responder. */
async function consult(ticketId: string): Promise<Consulted> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${ticketId}`);
  if (response.status !== 200) throw new Error(`consulta respondeu ${response.status}: ${response.text}`);
  return response.json() as Consulted;
}

async function waitUntil<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await delay(POLL_MS);
    value = await read();
  }
  return value;
}

async function dbStatus(ticketId: string): Promise<string | undefined> {
  const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE id = $1', [ticketId]);
  return rows[0]?.status;
}

async function availableSeatsOf(eventId: string): Promise<number | undefined> {
  const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  if (response.status !== 200) throw new Error(`listagem respondeu ${response.status}`);
  return (response.json() as Array<{ id: string; availableSeats: number }>).find((event) => event.id === eventId)
    ?.availableSeats;
}

describe('GET /api/partner/tickets/:ticketId', () => {
  test('responde 200 em JSON com exatamente ticketId, code, eventId, status e checkedIn para ingresso da API', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const bought = await mustBuy(event.id, '4000000000000003');

    const response = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${bought.ticketId}`);
    const status = await dbStatus(bought.ticketId);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), JSON_TYPE);
    assert.equal(
      response.text,
      `{"ticketId":"${bought.ticketId}","code":"${bought.code}","eventId":"${event.id}","status":"${status}","checkedIn":false}`,
    );
  });

  test('responde com os mesmos cinco campos para ingresso comprado na vitrine', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const bought = await mustBuyInShowcase(event.id, '4000000000000003');

    const response = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${bought.ticketId}`);
    const status = await dbStatus(bought.ticketId);

    assert.equal(response.status, 200);
    assert.equal(
      response.text,
      `{"ticketId":"${bought.ticketId}","code":"${bought.code}","eventId":"${event.id}","status":"${status}","checkedIn":false}`,
    );
  });

  test('status e checkedIn refletem o ingresso: refunded com check-in e cancelled sem check-in', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const bought = await mustBuy(event.id, '4000000000000001');

    await ctx.pool.query("UPDATE tickets SET status = 'refunded', checked_in = true WHERE id = $1", [bought.ticketId]);
    const refunded = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${bought.ticketId}`);
    await ctx.pool.query("UPDATE tickets SET status = 'cancelled', checked_in = false WHERE id = $1", [bought.ticketId]);
    const cancelled = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${bought.ticketId}`);

    const pick = (body: Consulted) => ({ status: body.status, checkedIn: body.checkedIn });
    assert.deepEqual(
      [refunded.status, pick(refunded.json() as Consulted), cancelled.status, pick(cancelled.json() as Consulted)],
      [200, { status: 'refunded', checkedIn: true }, 200, { status: 'cancelled', checkedIn: false }],
    );
  });

  test('a recusa do gateway aparece na consulta como declined', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const bought = await mustBuy(event.id, '4000000000000002');

    const settled = await waitUntil(
      () => consult(bought.ticketId),
      (ticket) => ticket.status !== 'pending',
    );

    assert.equal(settled.status, 'declined');
  });

  test('ticketId inexistente, mal formado ou com SQL responde 404 {"error":"ticket_not_found"}', async () => {
    const answers: Record<string, { status: number; type: string | null; body: string }> = {};
    for (const id of ['tkt_aaaaaaaaaaaaaaaa', 'qualquer', "tkt_' OR '1'='1"]) {
      const response = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${encodeURIComponent(id)}`);
      answers[id] = { status: response.status, type: response.headers.get('content-type'), body: response.text };
    }

    const notFound = { status: 404, type: JSON_TYPE, body: TICKET_NOT_FOUND };
    assert.deepEqual(answers, {
      tkt_aaaaaaaaaaaaaaaa: notFound,
      qualquer: notFound,
      "tkt_' OR '1'='1": notFound,
    });
  });

  test('0004 da API fica pendente depois do prazo rápido e vira declined, a vaga volta e um 0001 seguinte fica confirmed (XF-08)', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2 });
    const showcaseTicket = await mustBuyInShowcase(event.id, '4000000000000001');
    const slow = await mustBuy(event.id, '4000000000000004');

    // O 0001 da vitrine resolvido mostra que o prazo rápido passou; o 0004 ainda espera o lento.
    const fast = await waitUntil(
      () => consult(showcaseTicket.ticketId),
      (ticket) => ticket.status !== 'pending',
    );
    const slowAfterFast = await consult(slow.ticketId);
    const slowSettled = await waitUntil(
      () => consult(slow.ticketId),
      (ticket) => ticket.status !== 'pending',
    );
    const seatsAfterDecline = await availableSeatsOf(event.id);
    const next = await mustBuy(event.id, '4000000000000001');
    const nextSettled = await waitUntil(
      () => consult(next.ticketId),
      (ticket) => ticket.status !== 'pending',
    );

    assert.deepEqual(
      {
        fast: fast.status,
        slowAfterFast: slowAfterFast.status,
        slowSettled: slowSettled.status,
        seatsAfterDecline,
        nextSettled: nextSettled.status,
      },
      { fast: 'confirmed', slowAfterFast: 'pending', slowSettled: 'declined', seatsAfterDecline: 1, nextSettled: 'confirmed' },
    );
  });
});
