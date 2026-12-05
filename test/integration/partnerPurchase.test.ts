// Integração de POST /api/partner/events/:eventId/purchases (API-PURCHASE-01, AC-F04-03 a 06 e 09,
// XF-07): a compra pela API pelo serviço único da F03, por HTTP contra o app real e o Postgres dos
// gates, com a ordem 422 → 404 → 409 e as vagas divididas com a vitrine.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, uniqueEmail } from '../support/auth.ts';
import { type HttpResponse, request, sessionCookieFrom } from '../support/http.ts';
import { createPublishedEvent, partnerRequest, type PartnerRequestOptions } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e conta só os ingressos
// deles; os e-mails de comprador levam um marcador único quando o teste os procura no banco.

const JSON_TYPE = 'application/json; charset=utf-8';
const INVALID_REQUEST = '{"error":"invalid_request"}';
const EVENT_NOT_AVAILABLE = '{"error":"event_not_available"}';
const SOLD_OUT = '{"error":"sold_out"}';
const SOLD_OUT_AREA = '<p class="sold-out">Ingressos esgotados</p>';
const SOLD_OUT_BADGE = '<span class="sold-out">Ingressos esgotados</span>';
const NO_TICKETS = 'Você ainda não tem ingressos.';
const CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const MISSING_EVENT = 'evt_aaaaaaaaaaaaaaaa';

interface Accepted {
  ticketId: string;
  code: string;
  status: string;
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

function purchase(eventId: string, options: PartnerRequestOptions): Promise<HttpResponse> {
  return partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, options);
}

function buy(eventId: string, buyerEmail: string, cardNumber: string): Promise<HttpResponse> {
  return purchase(eventId, { json: { buyerEmail, cardNumber } });
}

/** Compra pela API que precisa ser aceita (preparo); lança se não for. */
async function mustBuy(eventId: string, buyerEmail: string, cardNumber: string): Promise<Accepted> {
  const response = await buy(eventId, buyerEmail, cardNumber);
  if (response.status !== 202) throw new Error(`compra com ${cardNumber} não foi aceita: ${response.status} ${response.text}`);
  return response.json() as Accepted;
}

async function ticketCount(eventIds: string[]): Promise<number> {
  const { rows } = await ctx.pool.query<{ total: number }>(
    'SELECT count(*)::int AS total FROM tickets WHERE event_id = ANY($1)',
    [eventIds],
  );
  return rows[0]?.total ?? -1;
}

async function availableSeatsOf(eventId: string): Promise<number | undefined> {
  const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  if (response.status !== 200) throw new Error(`listagem respondeu ${response.status}`);
  return (response.json() as Array<{ id: string; availableSeats: number }>).find((event) => event.id === eventId)
    ?.availableSeats;
}

function showcaseItem(page: string, eventId: string): string {
  return new RegExp(`<li class="event">(?:(?!</li>)[\\s\\S])*/eventos/${eventId}"[\\s\\S]*?</li>`).exec(page)?.[0] ?? '';
}

describe('POST /api/partner/events/:eventId/purchases', () => {
  test('compra válida responde 202 com exatamente ticketId, code e status pending, sem esperar o gateway', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2, price: '100,00' });
    const buyerEmail = uniqueEmail('api');

    const response = await buy(event.id, buyerEmail, '4000000000000003');

    assert.equal(response.status, 202);
    assert.equal(response.headers.get('content-type'), JSON_TYPE);
    const body = response.json() as Accepted;
    assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'ticketId']);
    assert.equal(body.status, 'pending');
    assert.match(body.ticketId, /^tkt_[a-z2-7]{16}$/);
    assert.match(body.code, CODE_PATTERN);
    const { rows } = await ctx.pool.query(
      'SELECT code, event_id, status, channel, user_id, buyer_email, price_cents FROM tickets WHERE id = $1',
      [body.ticketId],
    );
    assert.deepEqual(rows, [
      {
        code: body.code,
        event_id: event.id,
        status: 'pending',
        channel: 'api',
        user_id: null,
        buyer_email: buyerEmail,
        price_cents: 10000,
      },
    ]);
  });

  test('buyerEmail com espaços e maiúsculas é guardado aparado e em minúsculas, e do cartão com espaços nas pontas só o final fica guardado', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const marker = randomBytes(4).toString('hex');

    const response = await buy(event.id, `  Comprador.${marker}@Example.COM `, ' 4000000000000003  ');

    assert.equal(response.status, 202);
    const { ticketId } = response.json() as Accepted;
    const { rows } = await ctx.pool.query(
      'SELECT t.buyer_email, p.card_last4 FROM tickets t JOIN payments p ON p.ticket_id = t.id WHERE t.id = $1',
      [ticketId],
    );
    assert.deepEqual(rows, [{ buyer_email: `comprador.${marker}@example.com`, card_last4: '0003' }]);
  });

  test('corpo inválido responde 422 {"error":"invalid_request"} e não cria ingresso', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const json = { 'content-type': 'application/json' };
    const cases: Record<string, PartnerRequestOptions> = {
      'sem buyerEmail': { json: { cardNumber: '4000000000000001' } },
      'sem cardNumber': { json: { buyerEmail: 'ana@example.com' } },
      'e-mail mal formado': { json: { buyerEmail: 'ana', cardNumber: '4000000000000001' } },
      'e-mail de 255 caracteres': { json: { buyerEmail: `${'a'.repeat(243)}@example.com`, cardNumber: '4000000000000001' } },
      'cartão 123': { json: { buyerEmail: 'ana@example.com', cardNumber: '123' } },
      'cartão como número': { body: '{"buyerEmail":"ana@example.com","cardNumber":4000000000000001}', headers: json },
      'buyerEmail nulo': { json: { buyerEmail: null, cardNumber: '4000000000000001' } },
      'objeto vazio': { json: {} },
      'array': { json: [] },
      'JSON mal formado': { body: '{"buyerEmail":', headers: json },
      'sem corpo': { method: 'POST', headers: json },
      '__proto__ no corpo': {
        body: '{"__proto__":{"x":1},"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}',
        headers: json,
      },
      'formulário': { form: { buyerEmail: 'ana@example.com', cardNumber: '4000000000000001' } },
      'text/plain': { body: '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}', headers: { 'content-type': 'text/plain' } },
    };

    const answers: Record<string, { status: number; type: string | null; body: string }> = {};
    for (const [name, options] of Object.entries(cases)) {
      const response = await purchase(event.id, options);
      answers[name] = { status: response.status, type: response.headers.get('content-type'), body: response.text };
    }

    const invalid = { status: 422, type: JSON_TYPE, body: INVALID_REQUEST };
    assert.deepEqual(answers, Object.fromEntries(Object.keys(cases).map((name) => [name, invalid])));
    assert.equal(await ticketCount([event.id]), 0);
  });

  test('corpo inválido para evento inexistente responde 422, não 404', async () => {
    const response = await buy(MISSING_EVENT, 'ana@example.com', '123');

    assert.deepEqual({ status: response.status, body: response.text }, { status: 422, body: INVALID_REQUEST });
  });

  test('evento inexistente, id mal formado, rascunho ou cancelado responde 404 {"error":"event_not_available"} sem criar ingresso', async () => {
    const draft = await createPublishedEvent(ctx.baseUrl, organizerCookie, { publish: false });
    const cancelled = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelled.id]);

    const answers: Record<string, { status: number; type: string | null; body: string }> = {};
    for (const [name, eventId] of Object.entries({
      inexistente: MISSING_EVENT,
      'mal formado': 'qualquer',
      rascunho: draft.id,
      cancelado: cancelled.id,
    })) {
      const response = await buy(eventId, 'ana@example.com', '4000000000000001');
      answers[name] = { status: response.status, type: response.headers.get('content-type'), body: response.text };
    }

    const notAvailable = { status: 404, type: JSON_TYPE, body: EVENT_NOT_AVAILABLE };
    assert.deepEqual(answers, {
      inexistente: notAvailable,
      'mal formado': notAvailable,
      rascunho: notAvailable,
      cancelado: notAvailable,
    });
    assert.equal(await ticketCount([draft.id, cancelled.id]), 0);
  });

  test('sem vaga responde 409 {"error":"sold_out"} sem criar ingresso, o evento continua listado com 0 e corpo inválido ainda dá 422', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 1 });
    await mustBuy(event.id, 'a@example.com', '4000000000000003');

    const soldOut = await buy(event.id, 'b@example.com', '4000000000000001');
    const invalid = await buy(event.id, 'b@example.com', '123');

    assert.deepEqual(
      { status: soldOut.status, type: soldOut.headers.get('content-type'), body: soldOut.text },
      { status: 409, type: JSON_TYPE, body: SOLD_OUT },
    );
    assert.equal(await ticketCount([event.id]), 1);
    assert.equal(await availableSeatsOf(event.id), 0);
    assert.deepEqual({ status: invalid.status, body: invalid.text }, { status: 422, body: INVALID_REQUEST });
  });

  test('o mesmo buyerEmail compra duas vezes e a compra pela API não aparece em Meus ingressos de nenhuma conta (AC-F04-09)', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 5 });
    const email = uniqueEmail('parceiro');
    const signup = await request(ctx.baseUrl, '/cadastro', { form: { nome: 'Comprador da API', email, senha: 'senha-de-teste' } });
    const accountCookie = sessionCookieFrom(signup);
    if (signup.status !== 303 || !accountCookie) throw new Error(`cadastro falhou: ${signup.status}`);

    const first = await buy(event.id, email, '4000000000000001');
    const second = await buy(event.id, email, '4000000000000001');
    const accountPage = await request(ctx.baseUrl, '/meus-ingressos', { cookie: accountCookie });
    const participantPage = await request(ctx.baseUrl, '/meus-ingressos', { cookie: participantCookie });

    assert.deepEqual([first.status, second.status], [202, 202]);
    const [a, b] = [first.json() as Accepted, second.json() as Accepted];
    assert.notEqual(a.ticketId, b.ticketId);
    assert.notEqual(a.code, b.code);
    assert.equal(accountPage.status, 200);
    assert.ok(accountPage.text.includes(NO_TICKETS), 'a conta com o mesmo e-mail vê "Você ainda não tem ingressos."');
    assert.equal(participantPage.status, 200);
    for (const code of [a.code, b.code]) {
      assert.ok(!accountPage.text.includes(code), `o código ${code} não aparece para a conta do e-mail`);
      assert.ok(!participantPage.text.includes(code), `o código ${code} não aparece para outro participante`);
    }
    const { rows } = await ctx.pool.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM tickets WHERE buyer_email = $1 AND channel = 'api' AND user_id IS NULL",
      [email],
    );
    assert.equal(rows[0]?.total, 2);
  });

  test('vitrine e API dividem as vagas: com 1 vaga ocupada pela vitrine, 0004 pela API fica pendente, esgota o evento e o 0001 seguinte recebe 409 (XF-07)', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2 });
    const showcaseBuy = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, {
      form: { cartao: '4000000000000001' },
      cookie: participantCookie,
    });
    if (showcaseBuy.status !== 303) throw new Error(`compra na vitrine falhou: ${showcaseBuy.status}`);

    const slow = await buy(event.id, 't2@example.com', '4000000000000004');
    const seatsAfterSlow = await availableSeatsOf(event.id);
    const third = await buy(event.id, 't3@example.com', '4000000000000001');
    const showcase = await request(ctx.baseUrl, '/', { cookie: participantCookie });
    const eventPage = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });

    assert.equal(slow.status, 202);
    const slowTicket = slow.json() as Accepted;
    assert.equal(slowTicket.status, 'pending');
    assert.equal(seatsAfterSlow, 0);
    assert.deepEqual({ status: third.status, body: third.text }, { status: 409, body: SOLD_OUT });
    assert.ok(showcaseItem(showcase.text, event.id).includes(SOLD_OUT_BADGE), 'a vitrine mostra "Ingressos esgotados" no evento');
    assert.equal(eventPage.status, 200);
    assert.ok(eventPage.text.includes(SOLD_OUT_AREA), 'a página do evento mostra "Ingressos esgotados" no lugar da compra');
    assert.ok(!eventPage.text.includes(`action="/eventos/${event.id}/comprar"`), 'a página do evento não tem o formulário de compra');
    const consulted = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${slowTicket.ticketId}`);
    assert.equal((consulted.json() as { status: string }).status, 'pending');
  });

  test('e-mail com SQL e marcação é guardado como texto, sem executar nada', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const hostile = `x');delete-from-tickets;--<b>${randomBytes(3).toString('hex')}</b>@example.com`;

    const response = await buy(event.id, hostile, '4000000000000003');

    assert.equal(response.status, 202);
    const { ticketId } = response.json() as Accepted;
    const { rows } = await ctx.pool.query('SELECT buyer_email FROM tickets WHERE id = $1', [ticketId]);
    assert.deepEqual(rows, [{ buyer_email: hostile }]);
    assert.equal(await ticketCount([event.id]), 1);
  });
});
