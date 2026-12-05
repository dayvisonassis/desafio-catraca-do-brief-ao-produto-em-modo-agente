// Cadeias até o cancelamento (CANCEL-XF-01, XF-15 a XF-19): os passos 12 a 14 do Fluxo do avaliador
// por HTTP contra o app real e o Postgres dos gates (worker de pagamentos ligado, fator 0,05) — E3 com
// T5 (0003) e T6 (0001) comprados pela API, a página de gestão carregada antes das compras, o
// cancelamento pela confirmação e a leitura na superfície de cada feature provedora (vitrine e gestão,
// gateway, API de parceiros, check-in e painel). Nenhum teste depende de uma janela de tempo: logo
// depois de cada compra pendente com o fator 0,05, o prazo do pagamento é empurrado para o futuro, e a
// resposta tardia do gateway é simulada trazendo o prazo para now() e esperando o worker (spec, A10).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { readDashboard } from '../support/dashboard.ts';
import { type HttpResponse, request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e lê só os ingressos deles.

const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;

let ctx: TestApp;
let ownerCookie: string;
let buyerCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const buyer = await createUser(ctx.pool, { role: 'participant' });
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

function panel(page: string): string[][] {
  return readDashboard(page).map((entry) => [entry.label, entry.value]);
}

function management(eventId: string): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
}

async function loadPanel(eventId: string): Promise<string[][]> {
  const page = await management(eventId);
  assert.equal(page.status, 200);
  return panel(page.text);
}

interface ApiTicket {
  ticketId: string;
  code: string;
  status: string;
}

interface Consulted {
  ticketId: string;
  code: string;
  eventId: string;
  status: string;
  checkedIn: boolean;
}

/** Compra pela API de parceiros que precisa ser aceita como pendente (preparo). */
async function buyByApi(eventId: string, buyerEmail: string, cardNumber: string): Promise<ApiTicket> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, {
    json: { buyerEmail, cardNumber },
  });
  if (response.status !== 202) throw new Error(`compra com ${cardNumber} não foi aceita: ${response.status} ${response.text}`);
  const ticket = response.json() as ApiTicket;
  if (ticket.status !== 'pending') throw new Error(`compra nasceu ${ticket.status}`);
  return ticket;
}

/** Compra pela vitrine, como o participante do arquivo (preparo); devolve id e código. */
async function buyAtShowcase(eventId: string, card: string): Promise<{ id: string; code: string }> {
  const response = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, { form: { cartao: card }, cookie: buyerCookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
  const { rows } = await ctx.pool.query<{ id: string; code: string }>(
    'SELECT id, code FROM tickets WHERE event_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
    [eventId],
  );
  if (!rows[0]) throw new Error('ingresso não encontrado depois da compra');
  return rows[0];
}

/** Consulta pela API que precisa responder 200. */
async function consult(ticketId: string): Promise<Consulted> {
  const response = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${ticketId}`);
  if (response.status !== 200) throw new Error(`consulta respondeu ${response.status}: ${response.text}`);
  return response.json() as Consulted;
}

/** Espera o worker levar o ingresso ao `status`, consultando pela API (limite de 10 s). */
async function waitApiStatus(ticketId: string, status: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let current = (await consult(ticketId)).status;
  while (current !== status && Date.now() < deadline) {
    await delay(POLL_MS);
    current = (await consult(ticketId)).status;
  }
  if (current !== status) throw new Error(`ingresso ${ticketId} ficou ${current}, esperado ${status}`);
}

/**
 * Segura o pagamento ainda não processado, logo depois da compra: empurra o prazo para daqui a uma
 * hora (o fator 0,05 daria só 1,5 a 2 s). Lança se o worker já o processou.
 */
async function holdPayment(ticketId: string): Promise<void> {
  const { rowCount } = await ctx.pool.query(
    "UPDATE payments SET due_at = now() + interval '1 hour' WHERE ticket_id = $1 AND processed_at IS NULL",
    [ticketId],
  );
  if (rowCount !== 1) throw new Error(`pagamento do ingresso ${ticketId} já processado ou inexistente`);
}

/** Resposta tardia simulada: o prazo do pagamento chega agora. */
async function releasePayment(ticketId: string): Promise<void> {
  const { rowCount } = await ctx.pool.query(
    'UPDATE payments SET due_at = now() WHERE ticket_id = $1 AND processed_at IS NULL',
    [ticketId],
  );
  if (rowCount !== 1) throw new Error(`pagamento do ingresso ${ticketId} já processado ou inexistente`);
}

async function payment(ticketId: string): Promise<{ outcome: string; processed: boolean }> {
  const { rows } = await ctx.pool.query<{ outcome: string; processed: boolean }>(
    'SELECT outcome, processed_at IS NOT NULL AS processed FROM payments WHERE ticket_id = $1',
    [ticketId],
  );
  if (!rows[0]) throw new Error(`pagamento do ingresso ${ticketId} não existe`);
  return rows[0];
}

async function waitProcessed(ticketId: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let { processed } = await payment(ticketId);
  while (!processed && Date.now() < deadline) {
    await delay(POLL_MS);
    ({ processed } = await payment(ticketId));
  }
  if (!processed) throw new Error(`pagamento do ingresso ${ticketId} não foi processado em ${WAIT_LIMIT_MS} ms`);
}

async function apiSeats(eventId: string): Promise<number | undefined> {
  const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  assert.equal(response.status, 200);
  const list = response.json() as Array<{ id: string; availableSeats: number }>;
  return list.find((item) => item.id === eventId)?.availableSeats;
}

async function showcaseHas(name: string, cookie?: string): Promise<boolean> {
  const page = await request(ctx.baseUrl, '/', { cookie });
  assert.equal(page.status, 200);
  return page.text.includes(name);
}

function checkin(eventId: string, code: string): Promise<HttpResponse> {
  return request(ctx.baseUrl, `/organizador/eventos/${eventId}/checkin`, { form: { codigo: code }, cookie: ownerCookie });
}

function checkinMessage(page: string): string | null {
  return /class="checkin-result"[^>]*><strong>([^<]*)<\/strong>/.exec(page)?.[1] ?? null;
}

function myTicketEntry(page: string, code: string): { status: string; event: string } | null {
  for (const [entry] of page.matchAll(/<li class="ticket">[\s\S]*?<\/li>/g)) {
    if (!entry.includes(`<span class="code">${code}</span>`)) continue;
    const status = /<span class="status">([^<]*)<\/span>/.exec(entry)?.[1] ?? '';
    const event = /<span class="event">([^<]*)<\/span>/.exec(entry)?.[1] ?? '';
    return { status, event };
  }
  return null;
}

async function myTickets(): Promise<string> {
  const page = await request(ctx.baseUrl, '/meus-ingressos', { cookie: buyerCookie });
  assert.equal(page.status, 200);
  return page.text;
}

interface E3Run {
  event: CreatedEvent;
  t5: ApiTicket;
  t6: ApiTicket;
  /** `availableSeats` antes das compras e no passo 4 (T5 pendente, T6 confirmado). */
  seatsBefore: number | undefined;
  seatsStep4: number | undefined;
  /** T5 e T6 pela API no passo 4, e o pagamento de T5 ainda não processado. */
  t5Step4: Consulted;
  t6Step4: Consulted;
  t5ProcessedStep4: boolean;
  panelStep4: string[][];
  showcaseBefore: boolean;
  /** Confirmação aberta pelo botão "Cancelar evento" da página guardada, e a ação. */
  confirmPage: HttpResponse;
  cancelResponse: HttpResponse;
  /** T5 e T6 pela API logo depois do 303, e os ms desde o envio do cancelamento. */
  t5AfterCancel: Consulted;
  t6AfterCancel: Consulted;
  elapsedMs: number;
  /** A página do redirecionamento (`?aviso=cancelado`). */
  redirectPage: HttpResponse;
}

/**
 * Passos 12 a 14 do Fluxo do avaliador em E3 (lotação 5, R$ 50,00): guarda a gestão (página carregada
 * antes); T5 pela API (0003), segurado; T6 pela API (0001), esperado confirmado; passo 4 lido (API,
 * vagas, painel, vitrine); cancela pelo formulário da página guardada ("Cancelar evento" → "Confirmar
 * cancelamento") e lê T5 e T6 logo depois.
 */
async function runE3ThroughCancel(): Promise<E3Run> {
  const event = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 5, price: '50,00' });
  const seatsBefore = await apiSeats(event.id);
  const stale = await management(event.id);
  assert.equal(stale.status, 200);

  const t5 = await buyByApi(event.id, 't5@example.com', '4000000000000003');
  await holdPayment(t5.ticketId);
  const t6 = await buyByApi(event.id, 't6@example.com', '4000000000000001');
  await waitApiStatus(t6.ticketId, 'confirmed');
  const t6Step4 = await consult(t6.ticketId);
  const t5Step4 = await consult(t5.ticketId);
  const t5ProcessedStep4 = (await payment(t5.ticketId)).processed;
  const seatsStep4 = await apiSeats(event.id);
  const panelStep4 = await loadPanel(event.id);
  const showcaseBefore = await showcaseHas(event.form.nome);

  const getAction = /<form method="get" action="([^"#]*)#cancelamento"/.exec(stale.text)?.[1];
  if (!getAction) throw new Error('a página guardada não tem o botão "Cancelar evento"');
  const confirmPage = await request(ctx.baseUrl, getAction, { cookie: ownerCookie });
  const postAction = /<form method="post" action="([^"]*)" class="inline"><button type="submit">Confirmar cancelamento<\/button>/.exec(
    confirmPage.text,
  )?.[1];
  if (!postAction) throw new Error(`a confirmação não tem "Confirmar cancelamento" (${confirmPage.status})`);

  const sentAt = Date.now();
  const cancelResponse = await request(ctx.baseUrl, postAction, { method: 'POST', cookie: ownerCookie });
  const t6AfterCancel = await consult(t6.ticketId);
  const t5AfterCancel = await consult(t5.ticketId);
  const elapsedMs = Date.now() - sentAt;
  const redirectPage = await request(ctx.baseUrl, cancelResponse.location ?? '/', { cookie: ownerCookie });

  return {
    event,
    t5,
    t6,
    seatsBefore,
    seatsStep4,
    t5Step4,
    t6Step4,
    t5ProcessedStep4,
    panelStep4,
    showcaseBefore,
    confirmPage,
    cancelResponse,
    t5AfterCancel,
    t6AfterCancel,
    elapsedMs,
    redirectPage,
  };
}

/** O cancelamento aceito pela confirmação: 303 para a gestão com o aviso. */
function assertCancelled(run: E3Run): void {
  assert.equal(run.confirmPage.status, 200);
  assert.equal(run.cancelResponse.status, 303);
  assert.equal(run.cancelResponse.location, `/organizador/eventos/${run.event.id}?aviso=cancelado`);
  assert.equal(run.redirectPage.status, 200);
}

describe('cadeias até o cancelamento (CANCEL-XF-01)', () => {
  test('XF-15 (F02 → F07): depois do cancelamento, o evento sai da vitrine, continua em Meus eventos como Cancelado e a gestão não permite editar nem republicar', async () => {
    const run = await runE3ThroughCancel();
    assertCancelled(run);
    const { event } = run;
    assert.equal(run.showcaseBefore, true);

    assert.equal(await showcaseHas(event.form.nome), false);
    assert.equal(await showcaseHas(event.form.nome, buyerCookie), false);
    const publicPage = await request(ctx.baseUrl, `/eventos/${event.id}`);
    assert.equal(publicPage.status, 404);
    assert.ok(publicPage.text.includes('Evento não encontrado'));

    const myEvents = await request(ctx.baseUrl, '/organizador', { cookie: ownerCookie });
    assert.equal(myEvents.status, 200);
    const item = [...myEvents.text.matchAll(/<li class="event">[\s\S]*?<\/li>/g)]
      .map(([entry]) => entry)
      .find((entry) => entry.includes(`>${event.form.nome}</a>`));
    assert.ok(item, 'o evento continua em Meus eventos');
    assert.ok(item.includes('<span class="status">Cancelado</span>'));

    const page = await management(event.id);
    assert.equal(page.status, 200);
    assert.equal(page.text.includes('Salvar alterações'), false);
    assert.equal(page.text.includes('>Publicar</button>'), false);
    assert.ok(page.text.includes('<dl class="details">'));

    const edit = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, { form: event.form, cookie: ownerCookie });
    assert.equal(edit.status, 409);
    assert.ok(edit.text.includes('Evento cancelado não pode ser editado'));
    const publish = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, { method: 'POST', cookie: ownerCookie });
    assert.equal(publish.status, 409);
    assert.ok(publish.text.includes('Evento cancelado não pode ser editado'));

    const { rows } = await ctx.pool.query<{ status: string; name: string; capacity: number; price_cents: number }>(
      'SELECT status, name, capacity, price_cents FROM events WHERE id = $1',
      [event.id],
    );
    assert.deepEqual(rows, [{ status: 'cancelled', name: event.form.nome, capacity: 5, price_cents: 5000 }]);
  });

  test('XF-16 (F03 → F07): passos 12 a 14 — em até 10 s T6 refunded e T5 cancelled; depois do prazo do gateway, T5 continua cancelled; vitrine em Meus ingressos', async () => {
    const run = await runE3ThroughCancel();
    assertCancelled(run);
    assert.equal(run.t6Step4.status, 'confirmed');
    assert.equal(run.t5Step4.status, 'pending');
    assert.equal(run.t5ProcessedStep4, false);

    assert.equal(run.t6AfterCancel.status, 'refunded');
    assert.equal(run.t5AfterCancel.status, 'cancelled');
    assert.ok(run.elapsedMs < 10_000, `${run.elapsedMs} ms do envio do cancelamento`);

    // O prazo do gateway de T5 chega: aprovado, processado, e nada muda.
    await releasePayment(run.t5.ticketId);
    await waitProcessed(run.t5.ticketId);
    assert.deepEqual(await payment(run.t5.ticketId), { outcome: 'approved', processed: true });
    assert.equal((await consult(run.t5.ticketId)).status, 'cancelled');
    assert.equal((await consult(run.t6.ticketId)).status, 'refunded');

    // Pela vitrine (E3V): V1 confirmado e V2 pendente viram estornado e cancelado em "Meus ingressos".
    const e3v = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 5, price: '50,00' });
    const v1 = await buyAtShowcase(e3v.id, '4000000000000001');
    await waitApiStatus(v1.id, 'confirmed');
    const v2 = await buyAtShowcase(e3v.id, '4000000000000003');
    await holdPayment(v2.id);
    assert.equal((await consult(v2.id)).status, 'pending');
    const cancelled = await request(ctx.baseUrl, `/organizador/eventos/${e3v.id}/cancelar`, { method: 'POST', cookie: ownerCookie });
    assert.equal(cancelled.status, 303);

    const after = await myTickets();
    assert.deepEqual(myTicketEntry(after, v1.code), { status: 'estornado', event: e3v.form.nome });
    assert.deepEqual(myTicketEntry(after, v2.code), { status: 'cancelado', event: e3v.form.nome });
    await releasePayment(v2.id);
    await waitProcessed(v2.id);
    const later = await myTickets();
    assert.deepEqual(myTicketEntry(later, v2.code), { status: 'cancelado', event: e3v.form.nome });
    assert.deepEqual(myTicketEntry(later, v1.code), { status: 'estornado', event: e3v.form.nome });
  });

  test('XF-17 (F04 → F07): depois do cancelamento, o evento sai de GET /api/partner/events, a compra pela API responde 404 event_not_available e a consulta mostra refunded e cancelled', async () => {
    const run = await runE3ThroughCancel();
    assertCancelled(run);
    const { event } = run;
    assert.equal(run.seatsBefore, 5);
    assert.equal(run.seatsStep4, 3);

    assert.equal(await apiSeats(event.id), undefined);
    const purchase = await partnerRequest(ctx.baseUrl, `/api/partner/events/${event.id}/purchases`, {
      json: { buyerEmail: 't7@example.com', cardNumber: '4000000000000001' },
    });
    assert.equal(purchase.status, 404);
    assert.equal(purchase.text, '{"error":"event_not_available"}');
    const { rows } = await ctx.pool.query<{ total: number }>('SELECT count(*)::int AS total FROM tickets WHERE event_id = $1', [
      event.id,
    ]);
    assert.equal(rows[0]?.total, 2);
    const invalid = await partnerRequest(ctx.baseUrl, `/api/partner/events/${event.id}/purchases`, {
      json: { buyerEmail: 't8@example.com', cardNumber: '123' },
    });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.text, '{"error":"invalid_request"}');

    assert.deepEqual(await consult(run.t6.ticketId), {
      ticketId: run.t6.ticketId,
      code: run.t6.code,
      eventId: event.id,
      status: 'refunded',
      checkedIn: false,
    });
    assert.deepEqual(await consult(run.t5.ticketId), {
      ticketId: run.t5.ticketId,
      code: run.t5.code,
      eventId: event.id,
      status: 'cancelled',
      checkedIn: false,
    });
  });

  test('XF-18 (F05 → F07): no check-in do evento cancelado, C6 resulta em Evento cancelado e um código inexistente em Ingresso inválido para este evento', async () => {
    const other = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 2, price: '20,00' });
    const otherTicket = await buyAtShowcase(other.id, '4000000000000001');
    await waitApiStatus(otherTicket.id, 'confirmed');
    const run = await runE3ThroughCancel();
    assertCancelled(run);
    const { event } = run;

    const c6 = await checkin(event.id, run.t6.code);
    assert.equal(c6.status, 200);
    assert.equal(checkinMessage(c6.text), 'Evento cancelado');
    assert.equal(c6.text.split('name="codigo"').length - 1, 1, 'o campo continua');
    const c5 = await checkin(event.id, run.t5.code);
    assert.equal(c5.status, 200);
    assert.equal(checkinMessage(c5.text), 'Evento cancelado');
    const unknown = await checkin(event.id, 'ZZZZZZZZ');
    assert.equal(unknown.status, 200);
    assert.equal(checkinMessage(unknown.text), 'Ingresso inválido para este evento');
    const foreign = await checkin(event.id, otherTicket.code);
    assert.equal(foreign.status, 200);
    assert.equal(checkinMessage(foreign.text), 'Ingresso inválido para este evento');

    const { rows } = await ctx.pool.query<{ event_id: string; checked_in: boolean }>(
      'SELECT event_id, checked_in FROM tickets WHERE event_id = ANY($1) AND checked_in',
      [[event.id, other.id]],
    );
    assert.deepEqual(rows, []);
  });

  test('XF-19 (F06 → F07): depois do cancelamento de E3, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1', async () => {
    const run = await runE3ThroughCancel();
    assertCancelled(run);

    assert.deepEqual(run.panelStep4, panelOf(1, 1, 0, 3, 'R$ 50,00', 0));
    assert.deepEqual(panel(run.redirectPage.text), panelOf(0, 0, 0, 0, 'R$ 0,00', 1));
    const revenue = readDashboard(run.redirectPage.text).find((entry) => entry.label === 'Receita')?.value;
    assert.equal(revenue, 'R$ 0,00', 'espaço comum depois de R$');
    assert.equal(run.redirectPage.text.includes(' '), false, 'nenhum espaço não separável na página');

    await releasePayment(run.t5.ticketId);
    await waitProcessed(run.t5.ticketId);
    assert.deepEqual(await loadPanel(run.event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', 1));
  });
});
