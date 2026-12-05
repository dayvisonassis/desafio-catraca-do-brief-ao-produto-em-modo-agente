// Integração do painel do evento (DASHBOARD-01, R05, R12, R03): a seção "Painel" da página de gestão
// /organizador/eventos/:id no GET e nas respostas do check-in e das recusas da edição e da publicação,
// por HTTP contra o app real e o Postgres dos gates (worker de pagamentos ligado, fator 0,05: rápido
// 100–200 ms, lento 1,5–2 s), e a consulta agregada única (loadDashboardCounts).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import type { SessionUser } from '../../src/auth/types.ts';
import { loadDashboardCounts } from '../../src/dashboard/repository.ts';
import type { Queryable } from '../../src/db/pool.ts';
import { renderManagementPage } from '../../src/events/management.ts';
import { findOwnedEvent } from '../../src/events/repository.ts';
import { purchaseTicket } from '../../src/tickets/purchase.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, type TestUser } from '../support/auth.ts';
import { readDashboard } from '../support/dashboard.ts';
import { request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent } from '../support/partner.ts';

// Rótulos exatos da R12 (brief), na ordem da spec (seção 5). Não vêm de DASHBOARD_LABELS.
const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];

let ctx: TestApp;
let owner: TestUser;
let ownerCookie: string;
let buyer: TestUser;
let buyerCookie: string;

before(async () => {
  ctx = await startTestApp();
  owner = await createUser(ctx.pool, { role: 'organizer' });
  buyer = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  buyerCookie = await loginCookie(ctx.baseUrl, buyer.email, buyer.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e lê só os ingressos deles.

/** ⟨Confirmados; Pendentes; Check-ins; Vagas disponíveis; Receita; Estornados⟩ como pares rótulo/valor. */
function panelOf(c: number, p: number, k: number, v: number, revenue: string, e: number): string[][] {
  const values = [String(c), String(p), String(k), String(v), revenue, String(e)];
  return LABELS.map((label, index) => [label, values[index] ?? '']);
}

/** Pares rótulo/valor do painel de uma página, na ordem da página. */
function panel(page: string): string[][] {
  return readDashboard(page).map((entry) => [entry.label, entry.value]);
}

function newEvent(options: { capacity: number; price: string; publish?: boolean }): Promise<CreatedEvent> {
  return createPublishedEvent(ctx.baseUrl, ownerCookie, options);
}

async function management(eventId: string): Promise<{ status: number; text: string }> {
  return request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
}

/** Painel de um carregamento novo da gestão (asserta o 200). */
async function loadPanel(eventId: string): Promise<string[][]> {
  const page = await management(eventId);
  assert.equal(page.status, 200);
  return panel(page.text);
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

/**
 * Compra pendente que dura: o serviço de compra com o fator padrão (1) deixa o final 0003 pendente
 * por 30 a 40 s (spec, A8). Devolve o código.
 */
async function longPending(eventId: string): Promise<string> {
  const result = await purchaseTicket(
    ctx.pool,
    { eventId, cardNumber: '4000000000000003', channel: 'web', userId: buyer.id, buyerEmail: buyer.email },
    { delayFactor: 1 },
  );
  if (!result.ok) throw new Error(`compra pendente recusada: ${result.reason}`);
  return result.ticket.code;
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

async function setEventStatus(eventId: string, status: string): Promise<void> {
  const { rowCount } = await ctx.pool.query('UPDATE events SET status = $2 WHERE id = $1', [eventId, status]);
  if (rowCount !== 1) throw new Error(`evento ${eventId} não encontrado`);
}

async function setTicketStatus(code: string, status: string): Promise<void> {
  const { rowCount } = await ctx.pool.query('UPDATE tickets SET status = $2 WHERE code = $1', [code, status]);
  if (rowCount !== 1) throw new Error(`ingresso ${code} não encontrado`);
}

function checkinMessage(page: string): string | null {
  return /class="checkin-result"[^>]*><strong>([^<]*)<\/strong>/.exec(page)?.[1] ?? null;
}

/** Valor da Receita lido da página. */
function revenueOf(page: string): string | undefined {
  return readDashboard(page).find((entry) => entry.label === 'Receita')?.value;
}

/** Queryable sobre o pool que guarda o texto de cada instrução que passa por ele. */
function countingDb(): { db: Queryable; statements: string[] } {
  const statements: string[] = [];
  const query = (text: unknown, values?: unknown) => {
    statements.push(typeof text === 'string' ? text : JSON.stringify(text));
    return ctx.pool.query(text as string, values as unknown[]);
  };
  return { db: { query: query as unknown as Queryable['query'] }, statements };
}

function sessionUser(user: TestUser): SessionUser {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

describe('painel na página de gestão (/organizador/eventos/:id)', () => {
  test('a gestão do dono mostra a seção Painel depois do Check-in, com os seis rótulos na ordem, em rascunho, publicado e cancelado (AC-F06-01)', async () => {
    const draft = await newEvent({ capacity: 10, price: '80,00', publish: false });
    const published = await newEvent({ capacity: 10, price: '80,00' });

    const pages = [await management(draft.id), await management(published.id)];
    await setEventStatus(published.id, 'cancelled');
    pages.push(await management(published.id));

    assert.deepEqual(
      pages.map((page) => page.status),
      [200, 200, 200],
    );
    for (const page of pages) {
      assert.ok(page.text.includes('<h2>Painel</h2>'), 'título "Painel"');
      const checkin = page.text.indexOf('id="check-in"');
      const dashboard = page.text.indexOf('id="painel"');
      assert.ok(checkin > -1 && dashboard > checkin, 'a seção do painel vem depois da seção de check-in');
      assert.ok(
        /<\/section>\s*<section class="dashboard" id="painel">/.test(page.text.slice(checkin)),
        'logo depois da seção de check-in, sem outra seção entre elas',
      );
      assert.deepEqual(
        readDashboard(page.text).map((entry) => entry.label),
        LABELS,
      );
      assert.deepEqual(
        readDashboard(page.text).map((entry) => entry.metric),
        ['confirmed', 'pending', 'check_ins', 'available_seats', 'revenue', 'refunded'],
      );
    }
    assert.ok(pages[2]?.text.includes('Estado: <strong class="status">Cancelado</strong>'));
    assert.deepEqual(
      pages.map((page) => readDashboard(page.text).find((entry) => entry.label === 'Vagas disponíveis')?.value),
      ['10', '10', '0'],
    );
    assert.deepEqual(
      pages.map((page) => panel(page.text)),
      [panelOf(0, 0, 0, 10, 'R$ 0,00', 0), panelOf(0, 0, 0, 10, 'R$ 0,00', 0), panelOf(0, 0, 0, 0, 'R$ 0,00', 0)],
    );
  });

  test('o painel aparece na resposta do check-in e nas recusas da edição (AC-F06-01)', async () => {
    const event = await newEvent({ capacity: 10, price: '80,00' });

    const checkin = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/checkin`, {
      form: { codigo: 'ZZZZZZZZ' },
      cookie: ownerCookie,
    });
    const refusedEdit = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
      form: { ...event.form, lotacao: 'abc' },
      cookie: ownerCookie,
    });

    assert.deepEqual([checkin.status, refusedEdit.status], [200, 422]);
    assert.equal(checkinMessage(checkin.text), 'Ingresso inválido para este evento');
    assert.deepEqual(panel(checkin.text), panelOf(0, 0, 0, 10, 'R$ 0,00', 0));
    assert.deepEqual(panel(refusedEdit.text), panelOf(0, 0, 0, 10, 'R$ 0,00', 0));
  });

  test('o painel aparece nas recusas da edição e da publicação de evento cancelado (409)', async () => {
    const event = await newEvent({ capacity: 4, price: '50,00' });
    const code = await buy(event.id, '4000000000000001');
    await waitStatus(code, 'confirmed');
    await setEventStatus(event.id, 'cancelled');

    const refusedEdit = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
      form: { ...event.form, lotacao: '8' },
      cookie: ownerCookie,
    });
    const refusedPublish = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, {
      method: 'POST',
      cookie: ownerCookie,
    });

    assert.deepEqual([refusedEdit.status, refusedPublish.status], [409, 409]);
    assert.deepEqual(panel(refusedEdit.text), panelOf(1, 0, 0, 0, 'R$ 50,00', 0));
    assert.deepEqual(panel(refusedPublish.text), panelOf(1, 0, 0, 0, 'R$ 50,00', 0));
  });

  test('evento sem vendas mostra zeros, Vagas disponíveis igual à lotação e Receita R$ 0,00 (AC-F06-05)', async () => {
    const event = await newEvent({ capacity: 7, price: '25,00', publish: false });

    const asDraft = await management(event.id);
    const published = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, {
      method: 'POST',
      cookie: ownerCookie,
    });
    const asPublished = await management(event.id);

    assert.deepEqual([asDraft.status, published.status, asPublished.status], [200, 303, 200]);
    assert.ok(asDraft.text.includes('Estado: <strong class="status">Rascunho</strong>'));
    assert.ok(asPublished.text.includes('Estado: <strong class="status">Publicado</strong>'));
    assert.deepEqual(panel(asDraft.text), panelOf(0, 0, 0, 7, 'R$ 0,00', 0));
    assert.deepEqual(panel(asPublished.text), panelOf(0, 0, 0, 7, 'R$ 0,00', 0));
    assert.equal(revenueOf(asPublished.text), 'R$\u00200,00');
    assert.equal(asPublished.text.includes('\u00a0'), false, 'nenhum espaço não separável na página');
  });

  test('Confirmados inclui os que têm check-in, Check-ins só confirmados com check-in, Pendentes os pendentes e Vagas disponíveis segue a R05 (AC-F06-02)', async () => {
    const event = await newEvent({ capacity: 10, price: '80,00' });
    const k1 = await buy(event.id, '4000000000000001');
    const k2 = await buy(event.id, '4000000000000001');
    const k3 = await buy(event.id, '4000000000000001');
    const k4 = await buy(event.id, '4000000000000002');
    await Promise.all([waitStatus(k1, 'confirmed'), waitStatus(k2, 'confirmed'), waitStatus(k3, 'confirmed'), waitStatus(k4, 'declined')]);
    const checkin = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/checkin`, {
      form: { codigo: k1 },
      cookie: ownerCookie,
    });
    assert.equal(checkin.status, 200);
    assert.equal(checkinMessage(checkin.text), 'Entrada liberada');
    await longPending(event.id);

    assert.deepEqual(await loadPanel(event.id), panelOf(3, 1, 1, 6, 'R$ 240,00', 0));
    const { rows } = await ctx.pool.query<{ status: string; checked_in: boolean; total: number }>(
      `SELECT status, checked_in, count(*)::int AS total FROM tickets WHERE event_id = $1
        GROUP BY status, checked_in ORDER BY status, checked_in`,
      [event.id],
    );
    assert.deepEqual(rows, [
      { status: 'confirmed', checked_in: false, total: 2 },
      { status: 'confirmed', checked_in: true, total: 1 },
      { status: 'declined', checked_in: false, total: 1 },
      { status: 'pending', checked_in: false, total: 1 },
    ]);

    // Estornado com check-in (estado que a F07 produz): sai de Confirmados, de Check-ins, das vagas e da Receita.
    await setTicketStatus(k1, 'refunded');
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 1, 0, 7, 'R$ 160,00', 1));
  });

  test('Receita soma só os confirmados pelo preço pago, com espaço comum; pendente, recusado, cancelado e estornado não entram (AC-F06-03)', async () => {
    const event = await newEvent({ capacity: 10, price: '100,00' });
    const r3 = await buy(event.id, '4000000000000001');
    const r4 = await buy(event.id, '4000000000000001');
    const r2 = await buy(event.id, '4000000000000002');
    await Promise.all([waitStatus(r3, 'confirmed'), waitStatus(r4, 'confirmed'), waitStatus(r2, 'declined')]);
    const r1 = await longPending(event.id);

    const first = await management(event.id);
    assert.equal(first.status, 200);
    assert.deepEqual(panel(first.text), panelOf(2, 1, 0, 7, 'R$ 200,00', 0));
    assert.equal(revenueOf(first.text), 'R$\u0020200,00');
    assert.equal(first.text.includes('\u00a0'), false, 'nenhum espaço não separável na página');

    await setTicketStatus(r3, 'refunded');
    assert.deepEqual(await loadPanel(event.id), panelOf(1, 1, 0, 8, 'R$ 100,00', 1));

    await setTicketStatus(r1, 'cancelled');
    assert.deepEqual(await loadPanel(event.id), panelOf(1, 0, 0, 9, 'R$ 100,00', 1));

    await setTicketStatus(r4, 'refunded');
    const last = await management(event.id);
    assert.equal(last.status, 200);
    assert.deepEqual(panel(last.text), panelOf(0, 0, 0, 10, 'R$ 0,00', 2));
    assert.equal(revenueOf(last.text), 'R$\u00200,00');
    assert.equal(last.text.includes('\u00a0'), false, 'nenhum espaço não separável na página');
  });

  test('com dois confirmados a R$ 100,00 e um depois da mudança para R$ 150,00, a Receita é R$ 350,00 (AC-F06-04)', async () => {
    const event = await newEvent({ capacity: 3, price: '100,00' });
    const p1 = await buy(event.id, '4000000000000001');
    const p2 = await buy(event.id, '4000000000000001');
    await Promise.all([waitStatus(p1, 'confirmed'), waitStatus(p2, 'confirmed')]);
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 0, 0, 1, 'R$ 200,00', 0));

    const edited = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
      form: { ...event.form, preco: '150,00' },
      cookie: ownerCookie,
    });
    assert.deepEqual([edited.status, edited.location], [303, `/organizador/eventos/${event.id}?aviso=salvo`]);
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 0, 0, 1, 'R$ 200,00', 0));

    const p3 = await buy(event.id, '4000000000000001');
    await waitStatus(p3, 'confirmed');
    const last = await management(event.id);
    assert.equal(last.status, 200);
    assert.deepEqual(panel(last.text), panelOf(3, 0, 0, 0, 'R$ 350,00', 0));
    assert.equal(revenueOf(last.text), 'R$\u0020350,00');
    assert.equal(last.text.includes('\u00a0'), false, 'nenhum espaço não separável na página');

    const { rows } = await ctx.pool.query<{ price_cents: number }>(
      'SELECT price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
      [event.id],
    );
    assert.deepEqual(
      rows.map((row) => row.price_cents),
      [10000, 10000, 15000],
    );
  });

  test('em evento cancelado Vagas disponíveis é 0 e, com a conversão dos ingressos, a Receita volta a R$ 0,00 (AC-F06-02, AC-F06-03)', async () => {
    const event = await newEvent({ capacity: 5, price: '40,00' });
    const x1 = await buy(event.id, '4000000000000001');
    const x2 = await buy(event.id, '4000000000000001');
    await Promise.all([waitStatus(x1, 'confirmed'), waitStatus(x2, 'confirmed')]);
    await longPending(event.id);
    await setEventStatus(event.id, 'cancelled');

    const cancelled = await management(event.id);
    assert.equal(cancelled.status, 200);
    assert.ok(cancelled.text.includes('Estado: <strong class="status">Cancelado</strong>'));
    assert.ok(cancelled.text.includes('<h2>Painel</h2>'));
    assert.deepEqual(panel(cancelled.text), panelOf(2, 1, 0, 0, 'R$ 80,00', 0));

    // Conversão da F07 simulada no banco: pendentes → cancelados, confirmados → estornados.
    await ctx.pool.query("UPDATE tickets SET status = 'cancelled' WHERE event_id = $1 AND status = 'pending'", [event.id]);
    await ctx.pool.query("UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed'", [event.id]);
    assert.deepEqual(await loadPanel(event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', 2));
  });

  test('o painel vem de uma só consulta agregada, qualquer que seja o número de ingressos', async () => {
    const empty = await newEvent({ capacity: 20, price: '15,00' });
    const full = await newEvent({ capacity: 20, price: '15,00' });
    const codes: string[] = [];
    for (let index = 0; index < 12; index += 1) codes.push(await longPending(full.id));
    // 2 pendentes, 3 confirmados sem check-in, 2 confirmados com check-in, 2 recusados, 1 cancelado, 2 estornados.
    const states: Array<[string, boolean]> = [
      ['pending', false],
      ['pending', false],
      ['confirmed', false],
      ['confirmed', false],
      ['confirmed', false],
      ['confirmed', true],
      ['confirmed', true],
      ['declined', false],
      ['declined', false],
      ['cancelled', false],
      ['refunded', false],
      ['refunded', true],
    ];
    for (const [index, [status, checkedIn]] of states.entries()) {
      await ctx.pool.query('UPDATE tickets SET status = $2, checked_in = $3 WHERE code = $1', [codes[index], status, checkedIn]);
    }

    const forEmpty = countingDb();
    const emptyCounts = await loadDashboardCounts(forEmpty.db, empty.id, owner.id);
    const forFull = countingDb();
    const fullCounts = await loadDashboardCounts(forFull.db, full.id, owner.id);

    assert.equal(forEmpty.statements.length, 1);
    assert.equal(forFull.statements.length, 1, forFull.statements.join('\n---\n'));
    assert.deepEqual(emptyCounts, {
      capacity: 20,
      eventStatus: 'published',
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      refunded: 0,
      revenueCents: 0,
    });
    assert.deepEqual(fullCounts, {
      capacity: 20,
      eventStatus: 'published',
      confirmed: 5,
      pending: 2,
      checkIns: 2,
      refunded: 2,
      revenueCents: 7500,
    });

    const emptyEvent = await findOwnedEvent(ctx.pool, empty.id, owner.id);
    const fullEvent = await findOwnedEvent(ctx.pool, full.id, owner.id);
    assert.ok(emptyEvent && fullEvent);
    const renderEmpty = countingDb();
    const emptyPage = await renderManagementPage(renderEmpty.db, { user: sessionUser(owner), event: emptyEvent });
    const renderFull = countingDb();
    const fullPage = await renderManagementPage(renderFull.db, { user: sessionUser(owner), event: fullEvent });

    assert.equal(renderFull.statements.length, renderEmpty.statements.length, renderFull.statements.join('\n---\n'));
    assert.deepEqual(panel(emptyPage), panelOf(0, 0, 0, 20, 'R$ 0,00', 0));
    assert.deepEqual(panel(fullPage), panelOf(5, 2, 2, 13, 'R$ 75,00', 2));
  });

  test('loadDashboardCounts devolve null para id mal formado sem consultar e para evento de outro organizador, e a gestão não é montada sem o dono (A4)', async () => {
    const event = await newEvent({ capacity: 3, price: '10,00' });
    const stranger = await createUser(ctx.pool, { role: 'organizer' });

    const malformed = countingDb();
    const malformedResult = await loadDashboardCounts(malformed.db, 'qualquer', owner.id);
    const ofOther = countingDb();
    const otherResult = await loadDashboardCounts(ofOther.db, event.id, stranger.id);

    assert.equal(malformedResult, null);
    assert.equal(malformed.statements.length, 0);
    assert.equal(otherResult, null);
    assert.equal(ofOther.statements.length, 1);

    const record = await findOwnedEvent(ctx.pool, event.id, owner.id);
    assert.ok(record);
    await assert.rejects(renderManagementPage(ctx.pool, { user: sessionUser(stranger), event: record }), {
      message: 'Painel sem o evento do organizador da sessão (dono não conferido)',
    });
  });
});
