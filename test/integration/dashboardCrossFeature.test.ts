// Integração das cadeias entre features que terminam no painel (DASHBOARD-XF-01, XF-11 a XF-14): edição
// de lotação e preço (F02), compras pela vitrine (F03) e pela API de parceiros (F04) e check-in (F05)
// chegando à seção "Painel" da gestão. Por HTTP contra o app real e o Postgres dos gates (worker de
// pagamentos ligado, fator 0,05: rápido 100–200 ms, lento 1,5–2 s).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { readDashboard } from '../support/dashboard.ts';
import { type HttpResponse, request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Rótulos exatos da R12 (brief), na ordem da spec. Mensagens exatas da R10 e da R03.
const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const BELOW_OCCUPIED_2 = 'A lotação não pode ficar menor que as vagas ocupadas (2)';
const SOLD_OUT = '{"error":"sold_out"}';

let ctx: TestApp;
let ownerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e lê só os ingressos deles.

function panelOf(c: number, p: number, k: number, v: number, revenue: string, e: number): string[][] {
  const values = [String(c), String(p), String(k), String(v), revenue, String(e)];
  return LABELS.map((label, index) => [label, values[index] ?? '']);
}

function panel(page: string): string[][] {
  return readDashboard(page).map((entry) => [entry.label, entry.value]);
}

async function loadPanel(eventId: string): Promise<string[][]> {
  const page = await request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
  assert.equal(page.status, 200);
  return panel(page.text);
}

/** `availableSeats` do evento em `GET /api/partner/events` (asserta o 200). */
async function apiSeats(eventId: string): Promise<number | undefined> {
  const listing = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  assert.equal(listing.status, 200);
  return (listing.json() as Array<{ id: string; availableSeats: number }>).find((item) => item.id === eventId)?.availableSeats;
}

/** Compra aceita pela vitrine com a sessão dada (preparo); devolve o código do ingresso. */
async function buyAtShowcase(eventId: string, card: string, cookie: string): Promise<string> {
  const response = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao: card }, cookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
  const { rows } = await ctx.pool.query<{ code: string }>(
    'SELECT code FROM tickets WHERE event_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
    [eventId],
  );
  if (!rows[0]) throw new Error('ingresso não encontrado depois da compra');
  return rows[0].code;
}

interface ApiTicket {
  ticketId: string;
  code: string;
  status: string;
}

/** Compra pela API de parceiros (asserta o 202 pending). */
async function buyByApi(eventId: string, buyerEmail: string, cardNumber: string): Promise<ApiTicket> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, {
    json: { buyerEmail, cardNumber },
  });
  assert.equal(response.status, 202);
  const ticket = response.json() as ApiTicket;
  assert.equal(ticket.status, 'pending');
  return ticket;
}

async function statusOf(code: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE code = $1', [code]);
  if (!rows[0]) throw new Error(`ingresso ${code} não existe`);
  return rows[0].status;
}

/** Espera o worker levar o ingresso ao `status`, por consulta repetida (limite de 10 s). */
async function waitStatus(code: string, status: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  let current = await statusOf(code);
  while (current !== status && Date.now() < deadline) {
    await delay(25);
    current = await statusOf(code);
  }
  if (current !== status) throw new Error(`ingresso ${code} ficou ${current}, esperado ${status}`);
}

function edit(event: CreatedEvent, changes: Record<string, string>): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
    form: { ...event.form, ...changes },
    cookie: ownerCookie,
  });
}

function checkin(eventId: string, code: string): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/organizador/eventos/${eventId}/checkin`, { form: { codigo: code }, cookie: ownerCookie });
}

function checkinMessage(page: string): string | null {
  return /class="checkin-result"[^>]*><strong>([^<]*)<\/strong>/.exec(page)?.[1] ?? null;
}

interface E1Run {
  event: CreatedEvent;
  /** C1 (vitrine, 0001), C2 = T2 (API, 0004), T3 e T4 (API, 0001). */
  codes: { c1: string; c2: string; t3: string; t4: string };
  /** Painéis lidos em cada passo, na ordem dos passos 4 a 9. */
  panels: string[][][];
  /** `availableSeats` da API com T2 pendente e depois de recusado. */
  seats: Array<number | undefined>;
  /** Status de T2 no banco logo depois da leitura do painel com ele pendente. */
  t2AfterRead: string;
  refusedEdit: HttpResponse;
  acceptedEdit: HttpResponse;
  /** `ticketId` de T2 (resposta da compra) e `GET /api/partner/tickets/{T2}` depois da recusa do gateway. */
  t2TicketId: string;
  t2Api: HttpResponse;
  /** HTML da última leitura da gestão (passo 9). */
  finalPage: string;
}

/**
 * Passos 4 a 9 do Fluxo do avaliador em E1 (lotação 2, R$ 100,00): conta nova compra C1 pela vitrine
 * (0001); T2 pela API (0004, pendente e depois recusado); T3 pela API (0001); edição recusada
 * (lotação 1) e aceita (preço 150,00, lotação 3); T4 pela API (0001).
 */
async function runE1ThroughStep9(): Promise<E1Run> {
  const event = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 2, price: '100,00' });
  const panels: string[][][] = [await loadPanel(event.id)];

  const newcomer = await createUser(ctx.pool, { role: 'participant' });
  const newcomerCookie = await loginCookie(ctx.baseUrl, newcomer.email, newcomer.password);
  const c1 = await buyAtShowcase(event.id, '4000000000000001', newcomerCookie);
  await waitStatus(c1, 'confirmed');
  panels.push(await loadPanel(event.id));

  const t2 = await buyByApi(event.id, 't2@example.com', '4000000000000004');
  panels.push(await loadPanel(event.id));
  const t2AfterRead = await statusOf(t2.code);
  const seats = [await apiSeats(event.id)];
  await waitStatus(t2.code, 'declined');
  const t2Api = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${t2.ticketId}`);
  panels.push(await loadPanel(event.id));
  seats.push(await apiSeats(event.id));

  const t3 = await buyByApi(event.id, 't3@example.com', '4000000000000001');
  await waitStatus(t3.code, 'confirmed');
  panels.push(await loadPanel(event.id));

  const refusedEdit = await edit(event, { lotacao: '1' });
  panels.push(panel(refusedEdit.text));
  const acceptedEdit = await edit(event, { lotacao: '3', preco: '150,00' });
  panels.push(await loadPanel(event.id));

  const t4 = await buyByApi(event.id, 't4@example.com', '4000000000000001');
  await waitStatus(t4.code, 'confirmed');
  const final = await request(ctx.baseUrl, `/organizador/eventos/${event.id}`, { cookie: ownerCookie });
  assert.equal(final.status, 200);
  panels.push(panel(final.text));

  return {
    event,
    codes: { c1, c2: t2.code, t3: t3.code, t4: t4.code },
    panels,
    seats,
    t2AfterRead,
    refusedEdit,
    acceptedEdit,
    t2TicketId: t2.ticketId,
    t2Api,
    finalPage: final.text,
  };
}

/** 30 compras simultâneas pela API (0001) num evento novo de lotação 5 e R$ 10,00. */
async function burst(): Promise<{ event: CreatedEvent; accepted: ApiTicket[]; soldOut: number; others: string[] }> {
  const event = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 5, price: '10,00' });
  const responses = await Promise.all(
    Array.from({ length: 30 }, (_, index) =>
      partnerRequest(ctx.baseUrl, `/api/partner/events/${event.id}/purchases`, {
        json: { buyerEmail: `carga${index}@example.com`, cardNumber: '4000000000000001' },
      }),
    ),
  );
  const accepted = responses.filter((r) => r.status === 202).map((r) => r.json() as ApiTicket);
  const soldOut = responses.filter((r) => r.status === 409 && r.text === SOLD_OUT).length;
  const others = responses.filter((r) => r.status !== 202 && !(r.status === 409 && r.text === SOLD_OUT)).map((r) => `${r.status} ${r.text}`);
  return { event, accepted, soldOut, others };
}

/** Lê o painel a cada 100 ms até ele ficar igual a `expected`, com limite de 10 s; devolve o último lido. */
async function panelWithin10s(eventId: string, expected: string[][]): Promise<string[][]> {
  const deadline = Date.now() + 10_000;
  let current = await loadPanel(eventId);
  while (JSON.stringify(current) !== JSON.stringify(expected) && Date.now() < deadline) {
    await delay(100);
    current = await loadPanel(eventId);
  }
  return current;
}

describe('cadeias entre features até o painel', () => {
  test('XF-11 (F02 → F06): Vagas disponíveis acompanha a lotação editada e a recusa não muda o painel', async () => {
    const event = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 3, price: '60,00' });
    const q1 = await buyAtShowcase(event.id, '4000000000000001', participantCookie);
    const q2 = await buyAtShowcase(event.id, '4000000000000001', participantCookie);
    await Promise.all([waitStatus(q1, 'confirmed'), waitStatus(q2, 'confirmed')]);
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 0, 0, 1, 'R$ 120,00', 0));
    assert.equal(await apiSeats(event.id), 1);

    const grow = await edit(event, { lotacao: '6' });
    assert.equal(grow.status, 303);
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 0, 0, 4, 'R$ 120,00', 0));
    assert.equal(await apiSeats(event.id), 4);

    const refused = await edit(event, { lotacao: '1' });
    assert.equal(refused.status, 422);
    assert.ok(refused.text.includes(BELOW_OCCUPIED_2));
    assert.deepEqual(panel(refused.text), panelOf(2, 0, 0, 4, 'R$ 120,00', 0));
    const { rows } = await ctx.pool.query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [event.id]);
    assert.deepEqual(rows, [{ capacity: 6 }]);
    assert.equal(await apiSeats(event.id), 4);

    const shrink = await edit(event, { lotacao: '2' });
    assert.equal(shrink.status, 303);
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 0, 0, 0, 'R$ 120,00', 0));
    assert.equal(await apiSeats(event.id), 0);
  });

  test('XF-12 (F03 → F06): Fluxo do avaliador, passos 4 a 9 — Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0', async () => {
    const run = await runE1ThroughStep9();

    assert.equal(run.t2AfterRead, 'pending', 'T2 ainda pendente quando o painel foi lido');
    assert.equal(run.t2Api.status, 200);
    assert.deepEqual(run.t2Api.json(), {
      ticketId: run.t2TicketId,
      code: run.codes.c2,
      eventId: run.event.id,
      status: 'declined',
      checkedIn: false,
    });
    assert.deepEqual(run.seats, [0, 1]);
    assert.equal(run.refusedEdit.status, 422);
    assert.ok(run.refusedEdit.text.includes(BELOW_OCCUPIED_2));
    assert.deepEqual([run.acceptedEdit.status, run.acceptedEdit.location], [303, `/organizador/eventos/${run.event.id}?aviso=salvo`]);
    assert.deepEqual(run.panels, [
      panelOf(0, 0, 0, 2, 'R$ 0,00', 0),
      panelOf(1, 0, 0, 1, 'R$ 100,00', 0),
      panelOf(1, 1, 0, 0, 'R$ 100,00', 0),
      panelOf(1, 0, 0, 1, 'R$ 100,00', 0),
      panelOf(2, 0, 0, 0, 'R$ 200,00', 0),
      panelOf(2, 0, 0, 0, 'R$ 200,00', 0),
      panelOf(2, 0, 0, 1, 'R$ 200,00', 0),
      panelOf(3, 0, 0, 0, 'R$ 350,00', 0),
    ]);
    assert.ok(run.finalPage.includes('data-metric="revenue">R$\u0020350,00</dd>'), 'Receita com espaço comum');
    assert.equal(run.finalPage.includes('\u00a0'), false, 'nenhum espaço não separável na página');

    const { rows } = await ctx.pool.query<{ channel: string; status: string; price_cents: number }>(
      'SELECT channel, status, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
      [run.event.id],
    );
    assert.deepEqual(rows, [
      { channel: 'web', status: 'confirmed', price_cents: 10000 },
      { channel: 'api', status: 'declined', price_cents: 10000 },
      { channel: 'api', status: 'confirmed', price_cents: 10000 },
      { channel: 'api', status: 'confirmed', price_cents: 15000 },
    ]);
  });

  test('XF-14 (F05 → F06): Fluxo do avaliador, passo 10 — o check-in de C1 leva Check-ins a 1 e Confirmados continua 3', async () => {
    const run = await runE1ThroughStep9();
    const { id } = run.event;

    const admitted = await checkin(id, run.codes.c1);
    const reloaded = await loadPanel(id);
    const again = await checkin(id, run.codes.c1);
    const declined = await checkin(id, run.codes.c2);
    const unknown = await checkin(id, 'ZZZZZZZZ');

    const afterCheckin = panelOf(3, 0, 1, 0, 'R$ 350,00', 0);
    assert.deepEqual(
      [admitted, again, declined, unknown].map((response) => [response.status, checkinMessage(response.text)]),
      [
        [200, 'Entrada liberada'],
        [200, 'Ingresso já utilizado'],
        [200, 'Ingresso não confirmado'],
        [200, 'Ingresso inválido para este evento'],
      ],
    );
    assert.deepEqual(panel(admitted.text), afterCheckin);
    assert.deepEqual(reloaded, afterCheckin);
    assert.deepEqual(panel(again.text), afterCheckin);
    assert.deepEqual(panel(declined.text), afterCheckin);
    assert.deepEqual(panel(unknown.text), afterCheckin);
    const { rows } = await ctx.pool.query<{ code: string }>('SELECT code FROM tickets WHERE event_id = $1 AND checked_in', [id]);
    assert.deepEqual(rows, [{ code: run.codes.c1 }]);
  });

  for (let round = 1; round <= 3; round += 1) {
    test(`XF-13 (F04 → F06): rodada ${round} — 30 compras simultâneas pela API num evento de lotação 5 → em até 10 s, Confirmados 5 e Vagas disponíveis 0`, async () => {
      const result = await burst();

      assert.deepEqual(
        { accepted: result.accepted.length, soldOut: result.soldOut, others: result.others },
        { accepted: 5, soldOut: 25, others: [] },
      );
      assert.deepEqual(await panelWithin10s(result.event.id, panelOf(5, 0, 0, 0, 'R$ 50,00', 0)), panelOf(5, 0, 0, 0, 'R$ 50,00', 0));
    });
  }

  test('XF-13 (F04 → F06): ingresso da API confirmado → Entrada liberada e conta em Check-ins; recusado → Ingresso não confirmado e fora do painel', async () => {
    const result = await burst();
    assert.equal(result.accepted.length, 5);
    const done = panelOf(5, 0, 0, 0, 'R$ 50,00', 0);
    assert.deepEqual(await panelWithin10s(result.event.id, done), done);
    const first = result.accepted[0];
    assert.ok(first);

    const admitted = await checkin(result.event.id, first.code);
    const ticket = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${first.ticketId}`);

    assert.equal(admitted.status, 200);
    assert.equal(checkinMessage(admitted.text), 'Entrada liberada');
    assert.deepEqual(panel(admitted.text), panelOf(5, 0, 1, 0, 'R$ 50,00', 0));
    assert.equal(ticket.status, 200);
    assert.deepEqual(ticket.json(), {
      ticketId: first.ticketId,
      code: first.code,
      eventId: result.event.id,
      status: 'confirmed',
      checkedIn: true,
    });

    const other = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 2, price: '20,00' });
    const refused = await buyByApi(other.id, 'recusa@example.com', '4000000000000002');
    await waitStatus(refused.code, 'declined');
    const refusedTicket = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${refused.ticketId}`);
    assert.equal(refusedTicket.status, 200);
    assert.deepEqual(refusedTicket.json(), {
      ticketId: refused.ticketId,
      code: refused.code,
      eventId: other.id,
      status: 'declined',
      checkedIn: false,
    });
    const notConfirmed = await checkin(other.id, refused.code);

    assert.equal(notConfirmed.status, 200);
    assert.equal(checkinMessage(notConfirmed.text), 'Ingresso não confirmado');
    assert.deepEqual(panel(notConfirmed.text), panelOf(0, 0, 0, 2, 'R$ 0,00', 0));
  });
});
