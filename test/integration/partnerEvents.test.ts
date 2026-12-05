// Integração de GET /api/partner/events (API-EVENTS-01, AC-F04-02, XF-06): a listagem dos eventos à
// venda com as vagas da R05, por HTTP contra o app real, com eventos criados pelos formulários da F02.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e procura só os seus na
// listagem, que também mostra eventos de outros testes (V4). Espera pelo worker: consulta repetida a
// cada 25 ms com limite de tempo, nunca uma pausa fixa.

const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;

interface ListedEvent {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

let ctx: TestApp;
let organizerCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
});

after(async () => {
  await ctx.close();
});

/** A listagem como o parceiro a recebe; lança se a resposta não for 200 (preparo e esperas). */
async function list(): Promise<ListedEvent[]> {
  const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  if (response.status !== 200) throw new Error(`listagem respondeu ${response.status}: ${response.text}`);
  return response.json() as ListedEvent[];
}

async function listed(eventId: string): Promise<ListedEvent | undefined> {
  return (await list()).find((event) => event.id === eventId);
}

/** Compra pela API que precisa ser aceita (preparo); lança se não for. */
async function mustBuy(eventId: string, cardNumber: string): Promise<void> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, {
    json: { buyerEmail: 'comprador@example.com', cardNumber },
  });
  if (response.status !== 202) throw new Error(`compra com ${cardNumber} não foi aceita: ${response.status} ${response.text}`);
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

describe('GET /api/partner/events', () => {
  test('responde 200 em JSON com um array de objetos com exatamente id, name, startsAt, priceCents e availableSeats', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, {
      startsAt: '2030-05-20T21:00',
      capacity: 2,
      price: '100,00',
    });

    const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    const body = response.json() as unknown[];
    assert.ok(Array.isArray(body), 'o corpo é um array no topo');
    const keySets = new Set(body.map((item) => Object.keys(item as object).sort().join(',')));
    assert.deepEqual([...keySets], ['availableSeats,id,name,priceCents,startsAt']);
    assert.deepEqual(
      (body as ListedEvent[]).find((item) => item.id === event.id),
      {
        id: event.id,
        name: event.form.nome,
        startsAt: '2030-05-20T21:00:00-03:00',
        priceCents: 10000,
        availableSeats: 2,
      },
    );
  });

  test('rascunho criado na interface fica fora e, publicado, aparece com o mesmo id, priceCents 10000 e availableSeats 2 (XF-06)', async () => {
    const draft = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2, price: '100,00', publish: false });

    const whileDraft = await listed(draft.id);
    const published = await request(ctx.baseUrl, `/organizador/eventos/${draft.id}/publicar`, {
      method: 'POST',
      cookie: organizerCookie,
    });
    const afterPublish = await listed(draft.id);

    assert.equal(whileDraft, undefined);
    assert.equal(published.status, 303);
    assert.deepEqual(
      { id: afterPublish?.id, priceCents: afterPublish?.priceCents, availableSeats: afterPublish?.availableSeats },
      { id: draft.id, priceCents: 10000, availableSeats: 2 },
    );
  });

  test('evento cancelado sai da listagem', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie);
    const beforeCancel = await listed(event.id);
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [event.id]);

    const afterCancel = await listed(event.id);

    assert.equal(beforeCancel?.id, event.id);
    assert.equal(afterCancel, undefined);
  });

  test('availableSeats segue a R05: o pendente ocupa vaga e o esgotado continua listado com 0', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2 });

    await mustBuy(event.id, '4000000000000003');
    const afterOne = await listed(event.id);
    await mustBuy(event.id, '4000000000000003');
    const afterTwo = await listed(event.id);

    assert.deepEqual(
      { afterOne: afterOne?.availableSeats, afterTwo: afterTwo?.availableSeats, stillListed: afterTwo?.id },
      { afterOne: 1, afterTwo: 0, stillListed: event.id },
    );
  });

  test('a recusa do gateway libera a vaga: availableSeats vai de 1 a 2', async () => {
    const event: CreatedEvent = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 2 });

    await mustBuy(event.id, '4000000000000002');
    const rightAfter = await listed(event.id);
    const afterDecline = await waitUntil(
      () => listed(event.id),
      (item) => item?.availableSeats === 2,
    );

    assert.deepEqual(
      { rightAfter: rightAfter?.availableSeats, afterDecline: afterDecline?.availableSeats },
      { rightAfter: 1, afterDecline: 2 },
    );
  });

  test('priceCents acompanha o preço atual depois da edição para 150,00', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { price: '100,00' });

    const edited = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
      form: { ...event.form, preco: '150,00' },
      cookie: organizerCookie,
    });
    const afterEdit = await listed(event.id);

    assert.equal(edited.status, 303);
    assert.equal(afterEdit?.priceCents, 15000);
  });
});
