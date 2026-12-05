// Integração de "Meus ingressos" (MYTICKETS-01, R09, XF-02): GET /meus-ingressos com compras reais pela
// vitrine, por HTTP contra o app real e o Postgres dos gates (worker ligado, fator 0,05).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { purchaseTicket } from '../../src/tickets/purchase.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, type TestUser, uniqueEmail } from '../support/auth.ts';
import { request, sessionCookieFrom } from '../support/http.ts';

const NOTICE = '<p class="notice">Compra registrada. Aguardando o pagamento.</p>';
const CODE = /^[A-HJ-NP-Z2-9]{8}$/;

let ctx: TestApp;
let organizerCookie: string;

before(async () => {
  ctx = await startTestApp();
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria as próprias contas (`createUser`) e eventos (nome com marcador único).

interface Buyer {
  user: TestUser;
  cookie: string;
}

interface CreatedEvent {
  id: string;
  name: string;
}

async function newBuyer(): Promise<Buyer> {
  const user = await createUser(ctx.pool, { role: 'participant' });
  return { user, cookie: await loginCookie(ctx.baseUrl, user.email, user.password) };
}

/** Cria e publica um evento pelos formulários do organizador (lança se algo falhar). */
async function createPublished(overrides: Record<string, string> = {}): Promise<CreatedEvent> {
  const name = `Ingresso ${randomBytes(4).toString('hex')}`;
  const form = { nome: name, inicio: '2030-07-01T20:00', local: 'Arena', lotacao: '5', preco: '100,00', ...overrides };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, { method: 'POST', cookie: organizerCookie });
  if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  return { id, name };
}

/** Compra aceita (preparo) e devolve o código do ingresso, lido do banco pelo evento e pela conta. */
async function buy(buyer: Buyer, event: CreatedEvent, card: string): Promise<string> {
  const response = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, { form: { cartao: card }, cookie: buyer.cookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
  const { rows } = await ctx.pool.query<{ code: string }>(
    'SELECT code FROM tickets WHERE event_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 1',
    [event.id, buyer.user.id],
  );
  if (!rows[0]) throw new Error('ingresso não encontrado depois da compra');
  return rows[0].code;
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

async function waitProcessed(codes: string[]): Promise<void> {
  const result = await waitUntil(
    () =>
      ctx.pool.query<{ pending: number }>(
        `SELECT count(*)::int AS pending FROM payments p JOIN tickets t ON t.id = p.ticket_id
          WHERE t.code = ANY($1) AND p.processed_at IS NULL`,
        [codes],
      ),
    (value) => value.rows[0]?.pending === 0,
  );
  if (result.rows[0]?.pending !== 0) throw new Error('pagamentos não processados dentro do limite');
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

/** Códigos dos itens de "Meus ingressos", na ordem da página. */
function codesOf(page: string): string[] {
  return [...mainOf(page).matchAll(/<span class="code">([^<]*)<\/span>/g)].map((match) => match[1] ?? '');
}

function myTickets(cookie: string, query = ''): ReturnType<typeof request> {
  return request(ctx.baseUrl, `/meus-ingressos${query}`, { cookie });
}

describe('GET /meus-ingressos', () => {
  test('lista só os ingressos da conta, do mais recente ao mais antigo', async () => {
    const p = await newBuyer();
    const q = await newBuyer();
    const first = await createPublished();
    const second = await createPublished();
    const p1 = await buy(p, first, '4000000000000003');
    const q1 = await buy(q, first, '4000000000000003');
    const p2 = await buy(p, second, '4000000000000003');
    const q2 = await buy(q, second, '4000000000000003');

    const pPage = await myTickets(p.cookie);
    const qPage = await myTickets(q.cookie);

    assert.deepEqual(
      { p: [pPage.status, codesOf(pPage.text)], q: [qPage.status, codesOf(qPage.text)] },
      { p: [200, [p2, p1]], q: [200, [q2, q1]] },
    );
  });

  test('cada item mostra o nome e a data do evento, o rótulo exato do status, o código e o valor pago', async () => {
    const buyer = await newBuyer();
    const confirmedEvent = await createPublished({ inicio: '2030-07-01T20:00', preco: '100,00' });
    const declinedEvent = await createPublished({ inicio: '2030-09-10T19:15', preco: '35,50' });
    const pendingEvent = await createPublished({ inicio: '2030-08-02T21:30', preco: '150,00' });
    const confirmed = await buy(buyer, confirmedEvent, '4000000000000001');
    const declined = await buy(buyer, declinedEvent, '4000000000000002');
    await waitProcessed([confirmed, declined]);
    const pending = await buy(buyer, pendingEvent, '4000000000000003');

    const page = await myTickets(buyer.cookie);
    const main = mainOf(page.text);
    const item = (event: CreatedEvent, date: string, label: string, code: string, price: string) =>
      `<li class="ticket"><span class="event">${event.name}</span> <span class="date">${date}</span>\n` +
      `<span class="status">${label}</span> Código: <span class="code">${code}</span>\n` +
      `Valor pago: <span class="price">${price}</span></li>`;

    assert.deepEqual(
      {
        status: page.status,
        confirmed: main.includes(item(confirmedEvent, '01/07/2030 20:00', 'confirmado', confirmed, 'R$ 100,00')),
        declined: main.includes(item(declinedEvent, '10/09/2030 19:15', 'recusado', declined, 'R$ 35,50')),
        pending: main.includes(item(pendingEvent, '02/08/2030 21:30', 'pendente', pending, 'R$ 150,00')),
      },
      { status: 200, confirmed: true, declined: true, pending: true },
    );
  });

  test('sem ingressos mostra "Você ainda não tem ingressos." e nenhuma lista', async () => {
    const buyer = await newBuyer();

    const page = await myTickets(buyer.cookie);
    const main = mainOf(page.text);

    assert.deepEqual(
      { status: page.status, empty: main.includes('<p>Você ainda não tem ingressos.</p>'), list: main.includes('class="tickets"') },
      { status: 200, empty: true, list: false },
    );
  });

  test('mostra "Compra registrada. Aguardando o pagamento." só com aviso=compra; outro aviso é ignorado', async () => {
    const buyer = await newBuyer();

    const withNotice = await myTickets(buyer.cookie, '?aviso=compra');
    const unknown = await myTickets(buyer.cookie, '?aviso=%3Cb%3Exyz%3C%2Fb%3E');
    const without = await myTickets(buyer.cookie);

    assert.deepEqual(
      {
        withNotice: [withNotice.status, mainOf(withNotice.text).includes(NOTICE)],
        unknown: [unknown.status, unknown.text.includes('class="notice"'), unknown.text.includes('xyz')],
        without: [without.status, without.text.includes('class="notice"')],
      },
      { withNotice: [200, true], unknown: [200, false, false], without: [200, false] },
    );
  });

  test('compra feita pela API com o e-mail do participante não aparece em Meus ingressos dele', async () => {
    const buyer = await newBuyer();
    const event = await createPublished();
    const apiPurchase = await purchaseTicket(
      ctx.pool,
      { eventId: event.id, cardNumber: '4000000000000003', channel: 'api', userId: null, buyerEmail: buyer.user.email },
      { delayFactor: 0.05 },
    );
    if (!apiPurchase.ok) throw new Error(`compra pela API recusada: ${apiPurchase.reason}`);

    const page = await myTickets(buyer.cookie);

    assert.deepEqual(
      { status: page.status, codes: codesOf(page.text), empty: mainOf(page.text).includes('Você ainda não tem ingressos.') },
      { status: 200, codes: [], empty: true },
    );
  });

  test('os códigos de dez compras têm 8 caracteres do alfabeto, são distintos e o banco tem índice único', async () => {
    const buyer = await newBuyer();
    const event = await createPublished({ lotacao: '10' });
    for (let i = 0; i < 10; i += 1) await buy(buyer, event, '4000000000000003');

    const page = await myTickets(buyer.cookie);
    const codes = codesOf(page.text);
    const index = await ctx.pool.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE tablename = 'tickets' AND indexname = 'ux_tickets_code'",
    );

    assert.deepEqual(
      {
        status: page.status,
        count: codes.length,
        format: codes.every((code) => CODE.test(code)),
        distinct: new Set(codes).size,
        uniqueIndex: /^CREATE UNIQUE INDEX ux_tickets_code ON (\w+\.)?tickets USING btree \(code\)$/.test(index.rows[0]?.indexdef ?? ''),
      },
      { status: 200, count: 10, format: true, distinct: 10, uniqueIndex: true },
    );
  });

  test('conta criada pela interface compra e vê o ingresso pendente e depois confirmado; outra conta não o vê (XF-02)', async () => {
    const other = await newBuyer();
    const event = await createPublished();
    const signup = await request(ctx.baseUrl, '/cadastro', {
      form: { nome: 'Pessoa Nova', email: uniqueEmail('xf02'), senha: 'senha-segura' },
    });
    const cookie = sessionCookieFrom(signup);
    if (signup.status !== 303 || !cookie) throw new Error(`cadastro falhou: ${signup.status}`);

    const purchase = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, { form: { cartao: '4000000000000001' }, cookie });
    const first = await myTickets(cookie);
    const later = await waitUntil(
      () => myTickets(cookie),
      (page) => page.text.includes('<span class="status">confirmado</span>'),
    );
    const otherPage = await myTickets(other.cookie);
    const code = codesOf(first.text)[0] ?? '';

    assert.deepEqual(
      {
        purchase: [purchase.status, purchase.location],
        first: {
          status: first.status,
          event: mainOf(first.text).includes(`<span class="event">${event.name}</span>`),
          label: mainOf(first.text).includes('<span class="status">pendente</span>'),
          code: CODE.test(code),
        },
        later: [codesOf(later.text), mainOf(later.text).includes('<span class="status">confirmado</span>')],
        otherSees: otherPage.text.includes(code) || otherPage.text.includes(event.name),
      },
      {
        purchase: [303, '/meus-ingressos?aviso=compra'],
        first: { status: 200, event: true, label: true, code: true },
        later: [[code], true],
        otherSees: false,
      },
    );
  });
});
