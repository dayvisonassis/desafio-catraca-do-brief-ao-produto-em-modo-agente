// Integração do check-in (CHECKIN-01, R10, XF-10): a seção "Check-in" da página de gestão e as rotas
// POST/GET /organizador/eventos/:id/checkin, por HTTP contra o app real e o Postgres dos gates
// (worker de pagamentos ligado, fator 0,05: rápido 100–200 ms, lento 1,5–2 s).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { purchaseTicket } from '../../src/tickets/purchase.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, uniqueEmail } from '../support/auth.ts';
import { request } from '../support/http.ts';

// Textos exatos da R10 (brief) e da spec da F05, seção 5.
const MSG = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  admitted: 'Entrada liberada',
  empty: 'Informe o código do ingresso',
  notFound: 'Evento não encontrado',
};

let ctx: TestApp;
let ownerCookie: string;
let otherOrganizerCookie: string;
let buyerCookie: string;

before(async () => {
  ctx = await startTestApp();
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const otherOrganizer = await createUser(ctx.pool, { role: 'organizer' });
  const buyer = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  otherOrganizerCookie = await loginCookie(ctx.baseUrl, otherOrganizer.email, otherOrganizer.password);
  buyerCookie = await loginCookie(ctx.baseUrl, buyer.email, buyer.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e lê só os próprios ingressos.

interface CreatedEvent {
  id: string;
  name: string;
}

/** Cria um evento pelo formulário do organizador e, salvo `draft`, o publica (lança se algo falhar). */
async function createEvent(cookie: string, options: { draft?: boolean } = {}): Promise<CreatedEvent> {
  const name = `Portaria ${randomBytes(4).toString('hex')}`;
  const form = { nome: name, inicio: '2030-09-12T20:00', local: 'Galpão', lotacao: '10', preco: '80,00' };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  if (!options.draft) {
    const published = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, { method: 'POST', cookie });
    if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  }
  return { id, name };
}

/** Compra aceita pela vitrine (preparo); devolve o código do ingresso, lido do banco. */
async function buy(eventId: string, card: string): Promise<string> {
  const response = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao: card }, cookie: buyerCookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
  const { rows } = await ctx.pool.query<{ code: string }>(
    'SELECT code FROM tickets WHERE event_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
    [eventId],
  );
  if (!rows[0]) throw new Error('ingresso não encontrado depois da compra');
  return rows[0].code;
}

interface TicketState {
  status: string;
  checkedIn: boolean;
}

async function ticketState(code: string): Promise<TicketState> {
  const { rows } = await ctx.pool.query<{ status: string; checked_in: boolean }>(
    'SELECT status, checked_in FROM tickets WHERE code = $1',
    [code],
  );
  if (!rows[0]) throw new Error(`ingresso ${code} não existe`);
  return { status: rows[0].status, checkedIn: rows[0].checked_in };
}

/** Espera o worker levar o ingresso ao `status`, por consulta repetida (limite de 10 s). */
async function waitStatus(code: string, status: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  let state = await ticketState(code);
  while (state.status !== status && Date.now() < deadline) {
    await delay(25);
    state = await ticketState(code);
  }
  if (state.status !== status) throw new Error(`ingresso ${code} ficou ${state.status}, esperado ${status}`);
}

/** Compra pela vitrine e espera o ingresso confirmado (final 0001). */
async function confirmedTicket(eventId: string): Promise<string> {
  const code = await buy(eventId, '4000000000000001');
  await waitStatus(code, 'confirmed');
  return code;
}

async function setEventStatus(eventId: string, status: string): Promise<void> {
  const { rowCount } = await ctx.pool.query('UPDATE events SET status = $2 WHERE id = $1', [eventId, status]);
  if (rowCount !== 1) throw new Error(`evento ${eventId} não encontrado`);
}

async function setTicketStatus(code: string, status: string): Promise<void> {
  const { rowCount } = await ctx.pool.query('UPDATE tickets SET status = $2 WHERE code = $1', [code, status]);
  if (rowCount !== 1) throw new Error(`ingresso ${code} não encontrado`);
}

/** `checked_in` de cada ingresso de um evento, por código. */
async function checkedInByCode(eventId: string): Promise<Record<string, boolean>> {
  const { rows } = await ctx.pool.query<{ code: string; checked_in: boolean }>(
    'SELECT code, checked_in FROM tickets WHERE event_id = $1',
    [eventId],
  );
  return Object.fromEntries(rows.map((row) => [row.code, row.checked_in]));
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

interface CheckinPage {
  status: number;
  main: string;
  /** `data-outcome` e texto de `.checkin-result` (A10), ou `null` sem resultado. */
  outcome: string | null;
  message: string | null;
  /** A tag `<input name="codigo" …>`. */
  input: string | null;
}

function readCheckinPage(status: number, text: string): CheckinPage {
  const main = mainOf(text);
  const result = /<p class="checkin-result" data-outcome="([^"]*)" role="status"><strong>([^<]*)<\/strong><\/p>/.exec(main);
  return {
    status,
    main,
    outcome: result?.[1] ?? null,
    message: result?.[2] ?? null,
    input: /<input name="codigo"[^>]*>/.exec(main)?.[0] ?? null,
  };
}

/** Envia o check-in como formulário (`codigo`), ou com um corpo cru já codificado. */
async function checkin(eventId: string, code: string | { raw: string }, cookie = ownerCookie): Promise<CheckinPage> {
  const path = `/organizador/eventos/${eventId}/checkin`;
  const response =
    typeof code === 'string'
      ? await request(ctx.baseUrl, path, { form: { codigo: code }, cookie })
      : await request(ctx.baseUrl, path, {
          method: 'POST',
          body: code.raw,
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          cookie,
        });
  return readCheckinPage(response.status, response.text);
}

async function managementPage(eventId: string): Promise<CheckinPage> {
  const response = await request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
  return readCheckinPage(response.status, response.text);
}

describe('seção Check-in na página de gestão', () => {
  test('a gestão do dono tem a seção Check-in com o campo e o botão, em rascunho, publicado e cancelado', async () => {
    const draft = await createEvent(ownerCookie, { draft: true });
    const published = await createEvent(ownerCookie);
    const cancelled = await createEvent(ownerCookie);
    await setEventStatus(cancelled.id, 'cancelled');

    for (const event of [draft, published, cancelled]) {
      const page = await managementPage(event.id);

      assert.equal(page.status, 200, `gestão de ${event.name}`);
      assert.ok(page.main.includes('<h2>Check-in</h2>'), 'título "Check-in"');
      assert.ok(page.main.includes('Código do ingresso <input name="codigo"'), 'campo "Código do ingresso"');
      assert.ok(page.main.includes('<button type="submit">Registrar entrada</button>'), 'botão "Registrar entrada"');
      assert.ok(page.main.includes(`action="/organizador/eventos/${event.id}/checkin`), 'formulário envia para a ação');
      assert.ok(!page.main.includes('checkin-result'), 'sem resultado no GET');
      assert.ok(page.input && !page.input.includes('autofocus'), 'sem foco automático no GET');
      const eventSection = page.main.indexOf('id="evento"');
      const checkinSection = page.main.indexOf('id="check-in"');
      assert.ok(eventSection >= 0 && checkinSection > eventSection, 'seção de check-in depois da seção do evento');
    }
  });
});

describe('GET /organizador/eventos/:id/checkin', () => {
  test('GET …/checkin leva o dono à gestão e responde 404 para evento alheio ou id mal formado', async () => {
    const own = await createEvent(ownerCookie);
    const foreign = await createEvent(otherOrganizerCookie);

    const toManagement = await request(ctx.baseUrl, `/organizador/eventos/${own.id}/checkin`, { cookie: ownerCookie });
    assert.equal(toManagement.status, 303);
    assert.equal(toManagement.location, `/organizador/eventos/${own.id}`);

    for (const id of [foreign.id, 'evt_aaaaaaaaaaaaaaaa', 'qualquer', '%00']) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/checkin`, { cookie: ownerCookie });
      assert.equal(response.status, 404, `id ${id}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.notFound}</p>`), `"Evento não encontrado" para ${id}`);
      assert.ok(!response.text.includes(foreign.name), 'sem o nome do evento alheio');
    }
  });
});

describe('POST /organizador/eventos/:id/checkin', () => {
  test('ingresso confirmado sem check-in resulta em Entrada liberada e o campo volta limpo (AC-F05-01)', async () => {
    const event = await createEvent(ownerCookie);
    const code = await confirmedTicket(event.id);
    assert.deepEqual(await ticketState(code), { status: 'confirmed', checkedIn: false });

    const page = await checkin(event.id, code);

    assert.equal(page.status, 200);
    assert.equal(page.outcome, 'admitted');
    assert.equal(page.message, MSG.admitted);
    assert.ok(page.input, 'campo presente');
    assert.ok(!page.input.includes('value='), 'campo sem valor');
    assert.ok(page.input.includes('autofocus'), 'campo com foco para o próximo código');
    const resultAt = page.main.indexOf('class="checkin-result"');
    assert.ok(page.main.indexOf('name="codigo"') < resultAt, 'resultado logo abaixo do campo');
    assert.ok(resultAt < page.main.indexOf('>Registrar entrada</button>'), 'resultado antes do botão');
    assert.deepEqual(await ticketState(code), { status: 'confirmed', checkedIn: true });
  });

  test('o mesmo código de novo resulta em Ingresso já utilizado (AC-F05-02)', async () => {
    const event = await createEvent(ownerCookie);
    const code = await confirmedTicket(event.id);
    const first = await checkin(event.id, code);
    assert.equal(first.message, MSG.admitted);

    const again = await checkin(event.id, code);

    assert.equal(again.status, 200);
    assert.equal(again.outcome, 'already_used');
    assert.equal(again.message, MSG.alreadyUsed);
    assert.deepEqual(await ticketState(code), { status: 'confirmed', checkedIn: true });
  });

  test('ingresso pendente e ingresso recusado resultam em Ingresso não confirmado (AC-F05-03)', async () => {
    const event = await createEvent(ownerCookie);
    const declined = await buy(event.id, '4000000000000002');
    await waitStatus(declined, 'declined');
    const pending = await buy(event.id, '4000000000000003');

    const pendingPage = await checkin(event.id, pending);
    assert.equal((await ticketState(pending)).status, 'pending', 'ainda pendente depois da leitura');
    const declinedPage = await checkin(event.id, declined);

    for (const page of [pendingPage, declinedPage]) {
      assert.equal(page.status, 200);
      assert.equal(page.outcome, 'not_confirmed');
      assert.equal(page.message, MSG.notConfirmed);
    }
    assert.equal((await ticketState(pending)).checkedIn, false);
    assert.deepEqual(await ticketState(declined), { status: 'declined', checkedIn: false });
  });

  test('ZZZZZZZZ e códigos fora do formato resultam em Ingresso inválido para este evento, nunca 500 (AC-F05-04)', async () => {
    const event = await createEvent(ownerCookie);
    const code = await confirmedTicket(event.id);
    const hostile = ["' OR '1'='1", '<script>alert(1)</script>'];
    const inputs = ['ZZZZZZZZ', 'ABC', 'K7Q2M9XAB', 'OOOOOOOO', 'IIIIIIII', '\u0000', `${code}\u0000`, 'A'.repeat(10_000), ...hostile];

    for (const input of inputs) {
      const page = await checkin(event.id, input);
      assert.equal(page.status, 200, `código ${JSON.stringify(input.slice(0, 12))}`);
      assert.equal(page.outcome, 'invalid');
      assert.equal(page.message, MSG.invalid);
      assert.ok(!page.main.includes('<script>'), 'o código digitado não volta à página');
    }
    assert.deepEqual(await checkedInByCode(event.id), { [code]: false }, 'nenhum check-in registrado');
  });

  test('código confirmado de outro evento é inválido e não registra check-in em nenhum evento (AC-F05-05)', async () => {
    const event = await createEvent(ownerCookie);
    const sibling = await createEvent(ownerCookie);
    const foreign = await createEvent(otherOrganizerCookie);
    const siblingCode = await confirmedTicket(sibling.id);
    const foreignCode = await confirmedTicket(foreign.id);

    for (const code of [siblingCode, foreignCode]) {
      const page = await checkin(event.id, code);
      assert.equal(page.status, 200);
      assert.equal(page.outcome, 'invalid');
      assert.equal(page.message, MSG.invalid);
    }
    assert.equal((await ticketState(siblingCode)).checkedIn, false);
    assert.equal((await ticketState(foreignCode)).checkedIn, false);

    const ownEvent = await checkin(sibling.id, siblingCode);
    assert.equal(ownEvent.message, MSG.admitted, 'no evento dele o código vale');
    assert.equal((await ticketState(siblingCode)).checkedIn, true);
  });

  test('código com espaços nas pontas e em minúsculas é reconhecido (AC-F05-07)', async () => {
    const event = await createEvent(ownerCookie);
    const code = await confirmedTicket(event.id);

    const page = await checkin(event.id, `  ${code.toLowerCase()}  `);

    assert.equal(page.status, 200);
    assert.equal(page.outcome, 'admitted');
    assert.equal(page.message, MSG.admitted);
    assert.equal((await ticketState(code)).checkedIn, true);
  });

  test('código vazio ou só com espaços responde Informe o código do ingresso e nada é registrado', async () => {
    const event = await createEvent(ownerCookie);
    const code = await confirmedTicket(event.id);
    const bodies: Array<string | { raw: string }> = ['', '   ', { raw: '' }, { raw: `codigo=${code}&codigo=${code}` }];

    for (const body of bodies) {
      const page = await checkin(event.id, body);
      assert.equal(page.status, 422, `corpo ${JSON.stringify(body)}`);
      assert.equal(page.outcome, 'empty');
      assert.equal(page.message, MSG.empty);
    }
    assert.deepEqual(await checkedInByCode(event.id), { [code]: false }, 'nenhum check-in registrado');
  });

  test('ingresso vendido pelo canal API e confirmado resulta em Entrada liberada', async () => {
    const event = await createEvent(ownerCookie);
    const purchase = await purchaseTicket(
      ctx.pool,
      { eventId: event.id, cardNumber: '4000000000000001', channel: 'api', userId: null, buyerEmail: uniqueEmail('parceiro') },
      { delayFactor: 0.05 },
    );
    if (!purchase.ok) throw new Error(`compra pela API recusada: ${purchase.reason}`);
    const { code } = purchase.ticket;
    await waitStatus(code, 'confirmed');

    const page = await checkin(event.id, code);

    assert.equal(page.status, 200);
    assert.equal(page.message, MSG.admitted);
    const { rows } = await ctx.pool.query<{ channel: string; checked_in: boolean }>(
      'SELECT channel, checked_in FROM tickets WHERE code = $1',
      [code],
    );
    assert.deepEqual(rows[0], { channel: 'api', checked_in: true });
  });

  test('em evento cancelado vale a ordem da R10: Evento cancelado antes de não confirmado e de já utilizado (AC-F05-06)', async () => {
    const event = await createEvent(ownerCookie);
    const other = await createEvent(ownerCookie);
    const usedCode = await confirmedTicket(event.id);
    const confirmedCode = await confirmedTicket(event.id);
    const declinedCode = await buy(event.id, '4000000000000002');
    await waitStatus(declinedCode, 'declined');
    const otherCode = await confirmedTicket(other.id);
    assert.equal((await checkin(event.id, usedCode)).message, MSG.admitted, 'preparo: check-in antes do cancelamento');
    const pendingCode = await buy(event.id, '4000000000000003');
    await setEventStatus(event.id, 'cancelled');
    assert.equal((await ticketState(pendingCode)).status, 'pending', 'preparo: pendente no cancelamento');

    for (const code of [usedCode, confirmedCode, pendingCode, declinedCode]) {
      const page = await checkin(event.id, code);
      assert.equal(page.status, 200);
      assert.equal(page.outcome, 'cancelled', `código ${code}`);
      assert.equal(page.message, MSG.cancelled);
    }
    await setTicketStatus(confirmedCode, 'refunded');
    const refunded = await checkin(event.id, confirmedCode);
    assert.equal(refunded.message, MSG.cancelled, 'estornado também é "Evento cancelado"');

    for (const code of ['ZZZZZZZZ', otherCode]) {
      const page = await checkin(event.id, code);
      assert.equal(page.status, 200);
      assert.equal(page.message, MSG.invalid, `código ${code}`);
    }
    assert.deepEqual(await checkedInByCode(event.id), {
      [usedCode]: true,
      [confirmedCode]: false,
      [declinedCode]: false,
      [pendingCode]: false,
    });
    assert.equal((await ticketState(otherCode)).checkedIn, false);

    const page = await managementPage(event.id);
    assert.ok(page.main.includes('Estado: <strong class="status">Cancelado</strong>'), 'evento cancelado');
    assert.ok(page.input, 'campo "Código do ingresso" continua');
    assert.ok(page.main.includes('>Registrar entrada</button>'), 'botão continua');
  });

  test('XF-10 (F03 → F05): ingressos comprados na vitrine chegam ao check-in com o status do pagamento', async () => {
    const event = await createEvent(ownerCookie);
    const otherEvent = await createEvent(ownerCookie);
    const approved = await buy(event.id, '4000000000000001');
    const declined = await buy(event.id, '4000000000000002');
    const otherApproved = await buy(otherEvent.id, '4000000000000001');
    await waitStatus(approved, 'confirmed');
    await waitStatus(declined, 'declined');
    await waitStatus(otherApproved, 'confirmed');
    const pending = await buy(event.id, '4000000000000003');

    const pendingPage = await checkin(event.id, pending);
    assert.equal((await ticketState(pending)).status, 'pending', 'ainda pendente depois da leitura');
    const approvedPage = await checkin(event.id, approved);
    const declinedPage = await checkin(event.id, declined);
    const otherPage = await checkin(event.id, otherApproved);

    assert.deepEqual(
      [approvedPage, pendingPage, declinedPage, otherPage].map((page) => [page.status, page.message]),
      [
        [200, MSG.admitted],
        [200, MSG.notConfirmed],
        [200, MSG.notConfirmed],
        [200, MSG.invalid],
      ],
    );
    assert.deepEqual(await checkedInByCode(event.id), { [approved]: true, [pending]: false, [declined]: false });
    assert.equal((await ticketState(otherApproved)).checkedIn, false);
  });
});
