// Integração da compra na vitrine (PURCHASE-01, R05, R06, R07): POST /eventos/:id/comprar, a área de
// compra da página pública e a marca "Ingressos esgotados" da vitrine, por HTTP contra o app real e o
// Postgres dos gates (worker ligado, CATRACA_GATEWAY_DELAY_FACTOR=0.05).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, type TestUser } from '../support/auth.ts';
import { type HttpResponse, request, sessionCookieFrom } from '../support/http.ts';

const CARD_MESSAGE = 'O número do cartão precisa ter 16 dígitos';
const NOT_AVAILABLE = 'Evento não disponível para compra';
const SOLD_OUT_AREA = '<p class="sold-out">Ingressos esgotados</p>';
const SOLD_OUT_BADGE = '<span class="sold-out">Ingressos esgotados</span>';
const ORGANIZER_NOTE = 'Compras são feitas com uma conta de participante.';

let ctx: TestApp;
let organizerCookie: string;
let participant: TestUser;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  participant = await createUser(ctx.pool, { role: 'participant' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria o próprio evento (nome com marcador único) e conta só os ingressos dele.
// Esperas pelo worker: consulta repetida com limite de tempo, nunca uma pausa fixa.

interface CreatedEvent {
  id: string;
  name: string;
}

/** Cria um evento pelo formulário do organizador (lança se a criação não redirecionar). */
async function createEvent(overrides: Record<string, string> = {}): Promise<CreatedEvent> {
  const name = `Compra ${randomBytes(4).toString('hex')}`;
  const form = { nome: name, inicio: '2030-04-12T21:00', local: 'Clube', lotacao: '2', preco: '100,00', ...overrides };
  const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(response.location ?? '')?.[1];
  if (response.status !== 303 || !id) throw new Error(`criação falhou: ${response.status} ${response.location}`);
  return { id, name };
}

async function publish(event: CreatedEvent): Promise<void> {
  const response = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, {
    method: 'POST',
    cookie: organizerCookie,
  });
  if (response.status !== 303) throw new Error(`publicação falhou: ${response.status}`);
}

async function createPublished(overrides: Record<string, string> = {}): Promise<CreatedEvent> {
  const event = await createEvent(overrides);
  await publish(event);
  return event;
}

/** Compra com a sessão dada (padrão: o participante; `null`: visitante). */
function buy(eventId: string, card: string, cookie: string | null = participantCookie): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao: card }, cookie: cookie ?? undefined });
}

/** Compra que precisa ser aceita (preparo); lança se não for. */
async function mustBuy(eventId: string, card: string): Promise<void> {
  const response = await buy(eventId, card);
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
}

async function ticketCount(eventId: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ total: number }>(
    'SELECT count(*)::int AS total FROM tickets WHERE event_id = $1',
    [eventId],
  );
  return rows[0]?.total ?? -1;
}

/** Consulta repetida a cada 25 ms até `done`, com limite de 10 s; devolve a última leitura. */
async function waitUntil<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await delay(25);
    value = await read();
  }
  return value;
}

/** Espera o pagamento de todos os ingressos do evento ser processado pelo worker. */
async function waitPaymentsProcessed(eventId: string): Promise<void> {
  const result = await waitUntil(
    () =>
      ctx.pool.query<{ pending: number }>(
        `SELECT count(*)::int AS pending FROM payments p JOIN tickets t ON t.id = p.ticket_id
          WHERE t.event_id = $1 AND p.processed_at IS NULL`,
        [eventId],
      ),
    (value) => value.rows[0]?.pending === 0,
  );
  if (result.rows[0]?.pending !== 0) throw new Error('pagamentos não processados dentro do limite');
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

/** O item da vitrine do evento, ou `''`. */
function showcaseItem(page: string, event: CreatedEvent): string {
  return new RegExp(`<li class="event">(?:(?!</li>)[\\s\\S])*/eventos/${event.id}"[\\s\\S]*?</li>`).exec(page)?.[0] ?? '';
}

function hasPurchaseForm(page: string, event: CreatedEvent): boolean {
  return page.includes(`<form method="post" action="/eventos/${event.id}/comprar"`);
}

describe('POST /eventos/:id/comprar', () => {
  test('compra na vitrine nasce pendente e vai a Meus ingressos com o aviso', async () => {
    const event = await createPublished();

    const response = await buy(event.id, '4000000000000003');
    const page = await request(ctx.baseUrl, response.location ?? '/meus-ingressos', { cookie: participantCookie });
    const { rows } = await ctx.pool.query<Record<string, unknown>>(
      `SELECT t.status, t.channel, t.price_cents, t.user_id, t.buyer_email, p.card_last4, p.outcome
         FROM tickets t JOIN payments p ON p.ticket_id = t.id WHERE t.event_id = $1`,
      [event.id],
    );
    const codes = await ctx.pool.query<{ code: string }>('SELECT code FROM tickets WHERE event_id = $1', [event.id]);
    const code = codes.rows[0]?.code ?? '';
    const main = mainOf(page.text);

    assert.deepEqual(
      {
        status: response.status,
        location: response.location,
        pageStatus: page.status,
        notice: main.includes('<p class="notice">Compra registrada. Aguardando o pagamento.</p>'),
        item: main.includes(`<span class="event">${event.name}</span>`) && main.includes(`<span class="code">${code}</span>`),
        label: main.includes('<span class="status">pendente</span>'),
        codeFormat: /^[A-HJ-NP-Z2-9]{8}$/.test(code),
        rows,
      },
      {
        status: 303,
        location: '/meus-ingressos?aviso=compra',
        pageStatus: 200,
        notice: true,
        item: true,
        label: true,
        codeFormat: true,
        rows: [
          {
            status: 'pending',
            channel: 'web',
            price_cents: 10000,
            user_id: participant.id,
            buyer_email: participant.email,
            card_last4: '0003',
            outcome: 'approved',
          },
        ],
      },
    );
  });

  test('compra responde antes do gateway: o ingresso está pendente logo depois da resposta', async () => {
    const event = await createPublished();

    const response = await buy(event.id, '4000000000000001');
    const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [event.id]);

    assert.deepEqual({ status: response.status, tickets: rows.map((row) => row.status) }, { status: 303, tickets: ['pending'] });
  });

  test('cartão sem 16 dígitos (123, 15 e 17 dígitos, letras) responde 422 com a mensagem junto do campo, sem criar ingresso', async () => {
    const event = await createPublished();

    const results = [];
    for (const card of ['123', '400000000000000', '40000000000000011', '4000abcd00000001']) {
      const response = await buy(event.id, card);
      results.push({
        card,
        status: response.status,
        message: mainOf(response.text).includes(`<span class="field-error">${CARD_MESSAGE}</span>`),
        form: hasPurchaseForm(response.text, event),
      });
    }

    assert.deepEqual(
      { results, tickets: await ticketCount(event.id) },
      {
        results: ['123', '400000000000000', '40000000000000011', '4000abcd00000001'].map((card) => ({
          card,
          status: 422,
          message: true,
          form: true,
        })),
        tickets: 0,
      },
    );
  });

  test('cartão ausente, vazio ou repetido no corpo responde 422 com a mensagem, sem criar ingresso', async () => {
    const event = await createPublished();
    const path = `/eventos/${event.id}/comprar`;

    const responses = [
      await request(ctx.baseUrl, path, { form: {}, cookie: participantCookie }),
      await request(ctx.baseUrl, path, { form: { cartao: '' }, cookie: participantCookie }),
      await request(ctx.baseUrl, path, {
        body: 'cartao=4000000000000001&cartao=4000000000000002',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        cookie: participantCookie,
      }),
    ];

    assert.deepEqual(
      {
        responses: responses.map((r) => ({ status: r.status, message: r.text.includes(CARD_MESSAGE) })),
        tickets: await ticketCount(event.id),
      },
      { responses: Array.from({ length: 3 }, () => ({ status: 422, message: true })), tickets: 0 },
    );
  });

  test('cartão com espaços ou hífens no meio é recusado e com espaços nas pontas é aceito', async () => {
    const event = await createPublished();

    const spaced = await buy(event.id, '4000 0000 0000 0001');
    const dashed = await buy(event.id, '4000-0000-0000-0001');
    const padded = await buy(event.id, '  4000000000000003  ');

    assert.deepEqual(
      { spaced: spaced.status, dashed: dashed.status, padded: padded.status, tickets: await ticketCount(event.id) },
      { spaced: 422, dashed: 422, padded: 303, tickets: 1 },
    );
  });

  test('rascunho não tem página nem vende, e depois de publicado vende (XF-03)', async () => {
    const event = await createEvent();

    const draftPage = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    const draftBuy = await buy(event.id, '4000000000000001');
    const draftTickets = await ticketCount(event.id);
    await publish(event);
    const publishedPage = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    const publishedBuy = await buy(event.id, '4000000000000001');

    assert.deepEqual(
      {
        draftPage: [draftPage.status, mainOf(draftPage.text).includes('Evento não encontrado'), hasPurchaseForm(draftPage.text, event)],
        draftBuy: [draftBuy.status, mainOf(draftBuy.text).includes(`<p class="error">${NOT_AVAILABLE}</p>`)],
        draftTickets,
        publishedPage: [publishedPage.status, hasPurchaseForm(publishedPage.text, event)],
        publishedBuy: [publishedBuy.status, publishedBuy.location],
        publishedTickets: await ticketCount(event.id),
      },
      {
        draftPage: [404, true, false],
        draftBuy: [404, true],
        draftTickets: 0,
        publishedPage: [200, true],
        publishedBuy: [303, '/meus-ingressos?aviso=compra'],
        publishedTickets: 1,
      },
    );
  });

  test('evento cancelado, inexistente, com id mal formado ou com byte NUL responde 404 "Evento não disponível para compra"', async () => {
    const cancelled = await createPublished();
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelled.id]);

    const results = [];
    for (const id of [cancelled.id, 'evt_aaaaaaaaaaaaaaaa', 'qualquer', '%00']) {
      const response = await buy(id, '4000000000000001');
      results.push({ id, status: response.status, message: mainOf(response.text).includes(`<p class="error">${NOT_AVAILABLE}</p>`) });
    }

    assert.deepEqual(
      { results, cancelledTickets: await ticketCount(cancelled.id) },
      {
        results: [cancelled.id, 'evt_aaaaaaaaaaaaaaaa', 'qualquer', '%00'].map((id) => ({ id, status: 404, message: true })),
        cancelledTickets: 0,
      },
    );
  });

  test('cartão inválido em evento que não está à venda responde 404 "Evento não disponível para compra"', async () => {
    const draft = await createEvent();

    const response = await buy(draft.id, '123');

    assert.deepEqual(
      { status: response.status, message: mainOf(response.text).includes(`<p class="error">${NOT_AVAILABLE}</p>`), tickets: await ticketCount(draft.id) },
      { status: 404, message: true, tickets: 0 },
    );
  });
});

describe('POST /eventos/:id/comprar — sem vaga, papéis e entrada hostil', () => {
  test('tentativa enviada de uma página carregada antes do esgotamento recebe 409 "Ingressos esgotados" sem criar ingresso', async () => {
    const event = await createPublished({ lotacao: '1' });
    const loadedBefore = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    if (!hasPurchaseForm(loadedBefore.text, event)) throw new Error('a página carregada antes não tinha o formulário');
    await mustBuy(event.id, '4000000000000001');

    const late = await buy(event.id, '4000000000000001');

    assert.deepEqual(
      {
        status: late.status,
        soldOut: mainOf(late.text).includes(SOLD_OUT_AREA),
        form: hasPurchaseForm(late.text, event),
        tickets: await ticketCount(event.id),
      },
      { status: 409, soldOut: true, form: false, tickets: 1 },
    );
  });

  test('organizador não compra: 403 "Acesso restrito a participantes", sem criar ingresso', async () => {
    const event = await createPublished();

    const response = await buy(event.id, '4000000000000001', organizerCookie);

    assert.deepEqual(
      {
        status: response.status,
        message: mainOf(response.text).includes('<p class="error">Acesso restrito a participantes</p>'),
        tickets: await ticketCount(event.id),
      },
      { status: 403, message: true, tickets: 0 },
    );
  });

  test('visitante que envia a compra vai ao login e volta à página do evento depois de entrar (AC-F03-13)', async () => {
    const event = await createPublished();

    const anonymous = await buy(event.id, '4000000000000001', null);
    const loginPage = await request(ctx.baseUrl, anonymous.location ?? '/entrar');
    const login = await request(ctx.baseUrl, '/entrar', {
      form: { email: participant.email, senha: participant.password, next: `/eventos/${event.id}` },
    });
    const back = await request(ctx.baseUrl, login.location ?? '/', { cookie: sessionCookieFrom(login) ?? undefined });

    assert.deepEqual(
      {
        anonymous: [anonymous.status, anonymous.location],
        hiddenNext: loginPage.text.includes(`<input type="hidden" name="next" value="/eventos/${event.id}">`),
        login: [login.status, login.location],
        back: [back.status, hasPurchaseForm(back.text, event)],
        tickets: await ticketCount(event.id),
      },
      {
        anonymous: [303, `/entrar?next=%2Feventos%2F${event.id}`],
        hiddenNext: true,
        login: [303, `/eventos/${event.id}`],
        back: [200, true],
        tickets: 0,
      },
    );
  });

  test('entrada hostil no cartão (HTML e SQL) responde 422 sem repetir o texto na página', async () => {
    const event = await createPublished();

    const markup = await buy(event.id, '<script>alert(1)</script>');
    const sql = await buy(event.id, "4000000000000001' OR '1'='1");

    assert.deepEqual(
      {
        markup: [markup.status, markup.text.includes('<script>alert(1)</script>'), markup.text.includes(CARD_MESSAGE)],
        sql: [sql.status, sql.text.includes("' OR '1'='1"), sql.text.includes(CARD_MESSAGE)],
        tickets: await ticketCount(event.id),
      },
      { markup: [422, false, true], sql: [422, false, true], tickets: 0 },
    );
  });
});

describe('GET /eventos/:id e GET / — vagas e área de compra', () => {
  test('visitante vê "Vagas disponíveis: 2" e o botão "Entrar para comprar" que leva ao login com next', async () => {
    const event = await createPublished();

    const response = await request(ctx.baseUrl, `/eventos/${event.id}`);
    const main = mainOf(response.text);

    assert.deepEqual(
      {
        status: response.status,
        seats: main.includes('<p class="seats">Vagas disponíveis: 2</p>'),
        loginForm: main.includes('<form method="get" action="/entrar" class="inline">'),
        hiddenNext: main.includes(`<input type="hidden" name="next" value="/eventos/${event.id}">`),
        button: main.includes('<button type="submit">Entrar para comprar</button>'),
        purchaseForm: hasPurchaseForm(main, event),
      },
      { status: 200, seats: true, loginForm: true, hiddenNext: true, button: true, purchaseForm: false },
    );
  });

  test('participante vê "Vagas disponíveis: 2", o campo "Número do cartão" e o botão "Comprar ingresso"', async () => {
    const event = await createPublished();

    const response = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    const main = mainOf(response.text);

    assert.deepEqual(
      {
        status: response.status,
        seats: main.includes('<p class="seats">Vagas disponíveis: 2</p>'),
        purchaseForm: hasPurchaseForm(main, event),
        field: /<label>Número do cartão <input name="cartao"[^>]*><\/label>/.test(main),
        button: main.includes('<button type="submit">Comprar ingresso</button>'),
        loginButton: main.includes('Entrar para comprar'),
      },
      { status: 200, seats: true, purchaseForm: true, field: true, button: true, loginButton: false },
    );
  });

  test('organizador vê "Vagas disponíveis: 2" e o aviso de que compras são de participante, sem formulário', async () => {
    const event = await createPublished();

    const response = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: organizerCookie });
    const main = mainOf(response.text);

    assert.deepEqual(
      {
        status: response.status,
        seats: main.includes('<p class="seats">Vagas disponíveis: 2</p>'),
        note: main.includes(`<p class="purchase-note">${ORGANIZER_NOTE}</p>`),
        purchaseForm: hasPurchaseForm(main, event),
        loginButton: main.includes('Entrar para comprar'),
      },
      { status: 200, seats: true, note: true, purchaseForm: false, loginButton: false },
    );
  });

  test('com vaga, o item da vitrine não tem a marca "Ingressos esgotados"', async () => {
    const event = await createPublished({ lotacao: '1' });

    const response = await request(ctx.baseUrl, '/', { cookie: participantCookie });
    const item = showcaseItem(response.text, event);

    assert.deepEqual({ status: response.status, listed: item !== '', badge: item.includes('Ingressos esgotados') }, {
      status: 200,
      listed: true,
      badge: false,
    });
  });

  test('sem vaga, a vitrine marca o item e a página mostra "Vagas disponíveis: 0" e "Ingressos esgotados" no lugar da compra, para qualquer sessão', async () => {
    const event = await createPublished({ lotacao: '1' });
    await mustBuy(event.id, '4000000000000001');

    const showcase = await request(ctx.baseUrl, '/');
    const pages = await Promise.all(
      [participantCookie, undefined, organizerCookie].map((cookie) => request(ctx.baseUrl, `/eventos/${event.id}`, { cookie })),
    );

    assert.deepEqual(
      {
        showcase: [showcase.status, showcaseItem(showcase.text, event).includes(SOLD_OUT_BADGE)],
        pages: pages.map((page) => {
          const main = mainOf(page.text);
          return {
            status: page.status,
            seats: main.includes('<p class="seats">Vagas disponíveis: 0</p>'),
            soldOut: main.includes(SOLD_OUT_AREA),
            purchaseForm: hasPurchaseForm(main, event),
            loginButton: main.includes('Entrar para comprar'),
            note: main.includes(ORGANIZER_NOTE),
          };
        }),
      },
      {
        showcase: [200, true],
        pages: Array.from({ length: 3 }, () => ({
          status: 200,
          seats: true,
          soldOut: true,
          purchaseForm: false,
          loginButton: false,
          note: false,
        })),
      },
    );
  });

  test('pendente ocupa vaga e recusado a libera: "Vagas disponíveis" vai de 2 a 1 e volta a 2 (AC-F03-06)', async () => {
    const event = await createPublished();

    await mustBuy(event.id, '4000000000000002');
    const whilePending = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    await waitPaymentsProcessed(event.id);
    const afterDecline = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: participantCookie });
    const myTickets = await request(ctx.baseUrl, '/meus-ingressos', { cookie: participantCookie });
    const item = new RegExp(`<li class="ticket"><span class="event">${event.name}</span>[\\s\\S]*?</li>`).exec(myTickets.text)?.[0] ?? '';

    assert.deepEqual(
      {
        whilePending: mainOf(whilePending.text).includes('<p class="seats">Vagas disponíveis: 1</p>'),
        afterDecline: mainOf(afterDecline.text).includes('<p class="seats">Vagas disponíveis: 2</p>'),
        label: item.includes('<span class="status">recusado</span>'),
      },
      { whilePending: true, afterDecline: true, label: true },
    );
  });
});
