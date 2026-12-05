// Integração do cancelamento de evento (CANCEL-01, CANCEL-ISOLATION-01; R02, R04, R05, R09, R11, R13):
// a seção "Cancelamento" da página de gestão, a confirmação GET /organizador/eventos/:id/cancelar e a
// ação POST no mesmo endereço, por HTTP contra o app real e o Postgres dos gates (worker de pagamentos
// ligado, fator 0,05: rápido 100–200 ms, lento 1,5–2 s). Os pendentes que precisam durar são comprados
// pelo serviço de compra com o fator 1 (30 a 40 s, spec A10), e a resposta tardia do gateway é simulada
// trazendo o prazo do pagamento para now() e esperando o worker por consulta repetida.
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
// por teste. Cada teste cria os próprios eventos (nome com marcador único) e lê só os ingressos deles.
// O único objeto de esquema criado (o gatilho de falha, spec A11) é removido no `finally` do teste.

// Rótulos exatos da R12 (brief), na ordem da spec da F06. Não vêm de DASHBOARD_LABELS.
const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const POLL_MS = 25;
const WAIT_LIMIT_MS = 10_000;
const NO_DIALOG = /<script|onclick|confirm\(/i;

let ctx: TestApp;
let owner: TestUser;
let ownerCookie: string;
let otherCookie: string;
let buyer: TestUser;
let buyerCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  owner = await createUser(ctx.pool, { role: 'organizer' });
  const other = await createUser(ctx.pool, { role: 'organizer' });
  buyer = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  otherCookie = await loginCookie(ctx.baseUrl, other.email, other.password);
  buyerCookie = await loginCookie(ctx.baseUrl, buyer.email, buyer.password);
});

after(async () => {
  await ctx.close();
});

/** ⟨Confirmados; Pendentes; Check-ins; Vagas disponíveis; Receita; Estornados⟩ como pares rótulo/valor. */
function panelOf(c: number, p: number, k: number, v: number, revenue: string, e: number): string[][] {
  const values = [String(c), String(p), String(k), String(v), revenue, String(e)];
  return LABELS.map((label, index) => [label, values[index] ?? '']);
}

function panel(page: string): string[][] {
  return readDashboard(page).map((entry) => [entry.label, entry.value]);
}

function newEvent(options: { capacity: number; price: string; publish?: boolean }): Promise<CreatedEvent> {
  return createPublishedEvent(ctx.baseUrl, ownerCookie, options);
}

function managementUrl(eventId: string): string {
  return `/organizador/eventos/${eventId}`;
}

function management(eventId: string, cookie = ownerCookie): Promise<HttpResponse> {
  return request(ctx.baseUrl, managementUrl(eventId), { cookie });
}

/** Confirmação: `GET /organizador/eventos/:id/cancelar`; `cookie: null` envia sem sessão. */
function confirmation(eventId: string, cookie: string | null = ownerCookie): Promise<HttpResponse> {
  return request(ctx.baseUrl, `${managementUrl(eventId)}/cancelar`, { cookie: cookie ?? undefined });
}

/** Ação: `POST /organizador/eventos/:id/cancelar`, sem corpo; `cookie: null` envia sem sessão. */
function cancel(eventId: string, cookie: string | null = ownerCookie): Promise<HttpResponse> {
  return request(ctx.baseUrl, `${managementUrl(eventId)}/cancelar`, { method: 'POST', cookie: cookie ?? undefined });
}

/** Painel de um carregamento novo da gestão (asserta o 200). */
async function loadPanel(eventId: string): Promise<string[][]> {
  const page = await management(eventId);
  assert.equal(page.status, 200);
  return panel(page.text);
}

interface Bought {
  id: string;
  code: string;
}

/** Compra aceita pela vitrine (preparo), como o participante do arquivo; devolve id e código. */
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

/**
 * Compra pendente que dura: o serviço de compra com o fator 1 deixa os finais 0003 e 0004 pendentes
 * por 30 a 40 s (spec, A10). Pela vitrine (participante do arquivo) ou pela API (`channel: 'api'`).
 */
async function longPending(eventId: string, card: string, channel: 'web' | 'api' = 'web'): Promise<Bought> {
  const purchase =
    channel === 'web'
      ? { eventId, cardNumber: card, channel, userId: buyer.id, buyerEmail: buyer.email }
      : { eventId, cardNumber: card, channel, userId: null, buyerEmail: 'k5@example.com' };
  const result = await purchaseTicket(ctx.pool, purchase, { delayFactor: 1 });
  if (!result.ok) throw new Error(`compra pendente recusada: ${result.reason}`);
  return { id: result.ticket.id, code: result.ticket.code };
}

async function statusOf(code: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE code = $1', [code]);
  if (!rows[0]) throw new Error(`ingresso ${code} não existe`);
  return rows[0].status;
}

/** Espera o worker levar o ingresso ao `status`, por consulta repetida (limite de 10 s). */
async function waitStatus(code: string, status: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  let current = await statusOf(code);
  while (current !== status && Date.now() < deadline) {
    await delay(POLL_MS);
    current = await statusOf(code);
  }
  if (current !== status) throw new Error(`ingresso ${code} ficou ${current}, esperado ${status}`);
}

/** Resposta tardia simulada: traz o prazo do pagamento ainda não processado para agora (spec, A10). */
async function releasePayment(ticketId: string): Promise<void> {
  const { rowCount } = await ctx.pool.query(
    'UPDATE payments SET due_at = now() WHERE ticket_id = $1 AND processed_at IS NULL',
    [ticketId],
  );
  if (rowCount !== 1) throw new Error(`pagamento do ingresso ${ticketId} já processado ou inexistente`);
}

/** Espera o worker marcar o pagamento como processado (limite de 10 s). */
async function waitProcessed(ticketId: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  const processed = async () => {
    const { rows } = await ctx.pool.query<{ done: boolean }>(
      'SELECT processed_at IS NOT NULL AS done FROM payments WHERE ticket_id = $1',
      [ticketId],
    );
    return rows[0]?.done === true;
  };
  let done = await processed();
  while (!done && Date.now() < deadline) {
    await delay(POLL_MS);
    done = await processed();
  }
  if (!done) throw new Error(`pagamento do ingresso ${ticketId} não foi processado em ${WAIT_LIMIT_MS} ms`);
}

async function eventRow(eventId: string): Promise<{ status: string; name: string; capacity: number; price_cents: number }> {
  const { rows } = await ctx.pool.query<{ status: string; name: string; capacity: number; price_cents: number }>(
    'SELECT status, name, capacity, price_cents FROM events WHERE id = $1',
    [eventId],
  );
  if (!rows[0]) throw new Error(`evento ${eventId} não existe`);
  return rows[0];
}

/** Status dos ingressos do evento, na ordem da compra. */
async function ticketStatuses(eventId: string): Promise<string[]> {
  const { rows } = await ctx.pool.query<{ status: string }>(
    'SELECT status FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
    [eventId],
  );
  return rows.map((row) => row.status);
}

function count(text: string, fragment: string): number {
  return text.split(fragment).length - 1;
}

function checkinMessage(page: string): string | null {
  return /class="checkin-result"[^>]*><strong>([^<]*)<\/strong>/.exec(page)?.[1] ?? null;
}

/** `action` de todos os formulários da página, na ordem. */
function formActions(page: string): string[] {
  return [...page.matchAll(/action="([^"]*)"/g)].map((match) => match[1] ?? '');
}

/** Rótulo do status e nome do evento da entrada de "Meus ingressos" com o código dado. */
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

async function apiSeats(eventId: string): Promise<number | undefined> {
  const response = await partnerRequest(ctx.baseUrl, '/api/partner/events');
  assert.equal(response.status, 200);
  const list = response.json() as Array<{ id: string; availableSeats: number }>;
  return list.find((item) => item.id === eventId)?.availableSeats;
}

describe('seção Cancelamento e confirmação (CANCEL-01)', () => {
  test('a seção Cancelamento vem depois do Painel só em evento publicado, com o botão Cancelar evento e sem caixa de diálogo (AC-F07-01, AC-F07-09)', async () => {
    const draft = await newEvent({ capacity: 4, price: '30,00', publish: false });
    const published = await newEvent({ capacity: 4, price: '30,00' });

    const draftPage = await management(draft.id);
    assert.equal(draftPage.status, 200);
    assert.equal(count(draftPage.text, 'id="cancelamento"'), 0);
    assert.equal(count(draftPage.text, '>Cancelar evento</button>'), 0);
    assert.doesNotMatch(draftPage.text, NO_DIALOG);

    const page = await management(published.id);
    assert.equal(page.status, 200);
    const checkin = page.text.indexOf('id="check-in"');
    const dashboard = page.text.indexOf('id="painel"');
    const cancellation = page.text.indexOf('id="cancelamento"');
    assert.ok(checkin >= 0 && dashboard > checkin && cancellation > dashboard, 'Check-in, Painel e Cancelamento, nesta ordem');
    assert.ok(page.text.includes('<h2>Cancelamento</h2>'));
    assert.ok(
      page.text.includes(
        '<p>O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados.</p>',
      ),
    );
    assert.ok(page.text.includes(`<form method="get" action="/organizador/eventos/${published.id}/cancelar#cancelamento"`));
    assert.equal(count(page.text, '>Cancelar evento</button>'), 1);
    assert.equal(count(page.text, '>Confirmar cancelamento</button>'), 0);
    assert.doesNotMatch(page.text, NO_DIALOG);
  });

  test('GET …/cancelar mostra a confirmação na própria gestão e não muda nada (AC-F07-01)', async () => {
    const event = await newEvent({ capacity: 4, price: '30,00' });
    const sold = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(sold.code, 'confirmed');

    const page = await confirmation(event.id);

    assert.equal(page.status, 200);
    assert.ok(page.text.includes(`<title>${event.form.nome}`), 'mesmo título da gestão');
    assert.ok(page.text.includes('Estado: <strong class="status">Publicado</strong>'));
    assert.ok(page.text.includes('id="check-in"') && page.text.includes('id="painel"'));
    assert.ok(page.text.includes('<h2>Cancelamento</h2>'));
    assert.ok(
      page.text.includes(
        '<p class="cancel-prompt"><strong>Confirma o cancelamento deste evento? Não será possível desfazer.</strong></p>',
      ),
    );
    assert.ok(page.text.includes(`<form method="post" action="/organizador/eventos/${event.id}/cancelar"`));
    assert.equal(count(page.text, '>Confirmar cancelamento</button>'), 1);
    assert.equal(count(page.text, `<a href="/organizador/eventos/${event.id}">Voltar sem cancelar</a>`), 1);
    assert.equal(count(page.text, '>Cancelar evento</button>'), 0);
    assert.equal(count(page.text, '>Salvar alterações</button>'), 1);
    assert.doesNotMatch(page.text, NO_DIALOG);
    assert.equal((await eventRow(event.id)).status, 'published');
    assert.equal(await statusOf(sold.code), 'confirmed');
    const showcase = await request(ctx.baseUrl, '/');
    assert.equal(showcase.status, 200);
    assert.ok(showcase.text.includes(event.form.nome), 'a vitrine do visitante continua mostrando o evento');
  });

  test('Confirmar cancelamento cancela o evento: 303 com aviso, Estado Cancelado e sem edição, publicação nem novo cancelamento (AC-F07-01, AC-F07-03)', async () => {
    const event = await newEvent({ capacity: 4, price: '30,00' });

    const response = await cancel(event.id);

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${event.id}?aviso=cancelado`);
    const page = await request(ctx.baseUrl, response.location ?? '', { cookie: ownerCookie });
    assert.equal(page.status, 200);
    assert.equal(count(page.text, '<p class="notice">Evento cancelado</p>'), 1);
    assert.ok(page.text.includes('Estado: <strong class="status">Cancelado</strong>'));
    assert.ok(
      page.text.includes('<p class="cancel-status">Este evento foi cancelado. O cancelamento não pode ser desfeito.</p>'),
    );
    for (const absent of ['Salvar alterações', '>Publicar</button>', '>Cancelar evento</button>', '>Confirmar cancelamento</button>']) {
      assert.equal(count(page.text, absent), 0, absent);
    }
    assert.deepEqual(formActions(page.text), ['/sair', `/organizador/eventos/${event.id}/checkin#check-in`]);

    const plain = await management(event.id);
    assert.equal(plain.status, 200);
    assert.equal(count(plain.text, 'Evento cancelado'), 0, 'sem o aviso, a página não traz "Evento cancelado"');
    assert.equal((await eventRow(event.id)).status, 'cancelled');
  });

  test('o corpo do POST é ignorado: campos quaisquer no formulário não impedem nem mudam o cancelamento (spec, seção 5)', async () => {
    const event = await newEvent({ capacity: 3, price: '10,00' });

    const response = await request(ctx.baseUrl, `${managementUrl(event.id)}/cancelar`, {
      form: { confirmar: 'nao', versao: '0', status: 'published' },
      cookie: ownerCookie,
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${event.id}?aviso=cancelado`);
    assert.equal((await eventRow(event.id)).status, 'cancelled');
  });

  test('o cancelamento é irreversível: cancelar de novo, publicar e editar são recusados e nada muda (AC-F07-01, AC-F07-03)', async () => {
    const event = await newEvent({ capacity: 4, price: '30,00' });
    assert.equal((await cancel(event.id)).status, 303);

    const again = await cancel(event.id);
    assert.equal(again.status, 409);
    assert.ok(again.text.includes('<p class="error">Só eventos publicados podem ser cancelados</p>'));
    assert.ok(again.text.includes('Estado: <strong class="status">Cancelado</strong>'));

    const publish = await request(ctx.baseUrl, `${managementUrl(event.id)}/publicar`, { method: 'POST', cookie: ownerCookie });
    assert.equal(publish.status, 409);
    assert.ok(publish.text.includes('Evento cancelado não pode ser editado'));

    const edit = await request(ctx.baseUrl, `${managementUrl(event.id)}/editar`, {
      form: { ...event.form, lotacao: '8', preco: '45,00' },
      cookie: ownerCookie,
    });
    assert.equal(edit.status, 409);
    assert.ok(edit.text.includes('Evento cancelado não pode ser editado'));

    const confirm = await confirmation(event.id);
    assert.equal(confirm.status, 303);
    assert.equal(confirm.location, `/organizador/eventos/${event.id}`);

    assert.deepEqual(await eventRow(event.id), { status: 'cancelled', name: event.form.nome, capacity: 4, price_cents: 3000 });
  });

  test('evento em rascunho não oferece a ação, e cancelar por requisição direta é recusado (AC-F07-09)', async () => {
    const draft = await newEvent({ capacity: 4, price: '30,00', publish: false });

    const refused = await cancel(draft.id);
    assert.equal(refused.status, 409);
    assert.ok(refused.text.includes('<p class="error">Só eventos publicados podem ser cancelados</p>'));
    assert.ok(refused.text.includes('Estado: <strong class="status">Rascunho</strong>'));
    assert.equal(count(refused.text, '>Cancelar evento</button>'), 0);

    const confirm = await confirmation(draft.id);
    assert.equal(confirm.status, 303);
    assert.equal(confirm.location, `/organizador/eventos/${draft.id}`);
    assert.equal((await eventRow(draft.id)).status, 'draft');

    const publish = await request(ctx.baseUrl, `${managementUrl(draft.id)}/publicar`, { method: 'POST', cookie: ownerCookie });
    assert.equal(publish.status, 303);
    const page = await management(draft.id);
    assert.equal(page.status, 200);
    assert.equal(count(page.text, '>Cancelar evento</button>'), 1);
  });
});

describe('efeitos do cancelamento (CANCEL-01)', () => {
  test('converte na própria requisição pendentes em cancelados e confirmados em estornados; recusados e o check-in não mudam (AC-F07-04)', async () => {
    const event = await newEvent({ capacity: 10, price: '40,00' });
    const k1 = await buyAtShowcase(event.id, '4000000000000001');
    const k2 = await buyAtShowcase(event.id, '4000000000000001');
    const k3 = await buyAtShowcase(event.id, '4000000000000002');
    await waitStatus(k1.code, 'confirmed');
    await waitStatus(k2.code, 'confirmed');
    await waitStatus(k3.code, 'declined');
    const checkin = await request(ctx.baseUrl, `${managementUrl(event.id)}/checkin`, {
      form: { codigo: k1.code },
      cookie: ownerCookie,
    });
    assert.equal(checkin.status, 200);
    assert.equal(checkinMessage(checkin.text), 'Entrada liberada');
    const k4 = await longPending(event.id, '4000000000000003');
    const k5 = await longPending(event.id, '4000000000000004', 'api');
    assert.deepEqual(await loadPanel(event.id), panelOf(2, 2, 1, 6, 'R$ 80,00', 0));

    const sentAt = Date.now();
    const response = await cancel(event.id);
    const elapsed = Date.now() - sentAt;

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${event.id}?aviso=cancelado`);
    assert.ok(elapsed < 10_000, `cancelamento respondeu em ${elapsed} ms`);
    const { rows } = await ctx.pool.query<{ code: string; status: string; checked_in: boolean; same_instant: boolean }>(
      `SELECT t.code, t.status, t.checked_in, t.updated_at = e.updated_at AS same_instant
         FROM tickets t JOIN events e ON e.id = t.event_id
        WHERE t.event_id = $1
        ORDER BY t.created_at, t.id`,
      [event.id],
    );
    assert.deepEqual(rows, [
      { code: k1.code, status: 'refunded', checked_in: true, same_instant: true },
      { code: k2.code, status: 'refunded', checked_in: false, same_instant: true },
      { code: k3.code, status: 'declined', checked_in: false, same_instant: false },
      { code: k4.code, status: 'cancelled', checked_in: false, same_instant: true },
      { code: k5.code, status: 'cancelled', checked_in: false, same_instant: true },
    ]);
    const k5Api = await partnerRequest(ctx.baseUrl, `/api/partner/tickets/${k5.id}`);
    assert.equal(k5Api.status, 200);
    assert.equal((k5Api.json() as { status: string }).status, 'cancelled');
    assert.deepEqual(await loadPanel(event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', 2));
  });

  test('evento cancelado sai da vitrine e da página pública, recusa a compra da vitrine e tem 0 vagas (AC-F07-02, AC-F07-06)', async () => {
    const event = await newEvent({ capacity: 3, price: '30,00' });
    const showcaseBefore = await request(ctx.baseUrl, '/');
    assert.equal(showcaseBefore.status, 200);
    assert.ok(showcaseBefore.text.includes(event.form.nome));
    const publicBefore = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie: buyerCookie });
    assert.equal(publicBefore.status, 200);
    assert.ok(publicBefore.text.includes('>Comprar ingresso</button>'));
    assert.equal(await apiSeats(event.id), 3);

    assert.equal((await cancel(event.id)).status, 303);

    for (const cookie of [undefined, buyerCookie]) {
      const showcase = await request(ctx.baseUrl, '/', { cookie });
      assert.equal(showcase.status, 200);
      assert.equal(count(showcase.text, event.form.nome), 0);
    }
    for (const cookie of [undefined, buyerCookie, ownerCookie]) {
      const publicPage = await request(ctx.baseUrl, `/eventos/${event.id}`, { cookie });
      assert.equal(publicPage.status, 404);
      assert.ok(publicPage.text.includes('Evento não encontrado'));
    }
    // A compra a partir da página pública carregada antes do cancelamento.
    const purchase = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, {
      form: { cartao: '4000000000000001' },
      cookie: buyerCookie,
    });
    assert.equal(purchase.status, 404);
    assert.ok(purchase.text.includes('Evento não disponível para compra'));
    assert.deepEqual(await ticketStatuses(event.id), []);
    assert.equal(await apiSeats(event.id), undefined);
    assert.deepEqual(await loadPanel(event.id), panelOf(0, 0, 0, 0, 'R$ 0,00', 0));
  });

  test('cancela a partir de uma gestão e de uma confirmação carregadas antes de novas compras (AC-F07-07)', async () => {
    const event = await newEvent({ capacity: 5, price: '20,00' });
    const staleManagement = await management(event.id);
    assert.equal(staleManagement.status, 200);
    const staleConfirmation = await confirmation(event.id);
    assert.equal(staleConfirmation.status, 200);

    const s1 = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(s1.code, 'confirmed');
    const s2 = await longPending(event.id, '4000000000000003', 'api');
    assert.equal(await statusOf(s2.code), 'pending');

    // O botão "Cancelar evento" da gestão guardada leva à confirmação (GET, sem campos).
    const getAction = /<form method="get" action="([^"#]*)#cancelamento"/.exec(staleManagement.text)?.[1];
    assert.equal(getAction, `/organizador/eventos/${event.id}/cancelar`);
    const postAction = /<form method="post" action="([^"]*)" class="inline"><button type="submit">Confirmar cancelamento<\/button>/.exec(
      staleConfirmation.text,
    )?.[1];
    assert.equal(postAction, `/organizador/eventos/${event.id}/cancelar`);
    assert.equal(count(staleConfirmation.text, 'type="hidden"'), 0, 'nenhum campo de versão');

    const response = await request(ctx.baseUrl, postAction ?? '', { method: 'POST', cookie: ownerCookie });

    assert.equal(response.status, 303);
    assert.deepEqual(await ticketStatuses(event.id), ['refunded', 'cancelled']);
  });

  test('Meus ingressos mostra estornado para o confirmado e cancelado para o pendente (AC-F07-08)', async () => {
    const event = await newEvent({ capacity: 5, price: '50,00' });
    const v1 = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(v1.code, 'confirmed');
    const v2 = await longPending(event.id, '4000000000000003');

    const before = await myTickets();
    assert.deepEqual(myTicketEntry(before, v1.code), { status: 'confirmado', event: event.form.nome });
    assert.deepEqual(myTicketEntry(before, v2.code), { status: 'pendente', event: event.form.nome });

    assert.equal((await cancel(event.id)).status, 303);

    const after = await myTickets();
    assert.deepEqual(myTicketEntry(after, v1.code), { status: 'estornado', event: event.form.nome });
    assert.deepEqual(myTicketEntry(after, v2.code), { status: 'cancelado', event: event.form.nome });

    // A resposta do gateway (aprovado) para V2 chega depois e não muda nada.
    await releasePayment(v2.id);
    await waitProcessed(v2.id);
    const later = await myTickets();
    assert.deepEqual(myTicketEntry(later, v1.code), { status: 'estornado', event: event.form.nome });
    assert.deepEqual(myTicketEntry(later, v2.code), { status: 'cancelado', event: event.form.nome });
  });

  test('uma falha no meio desfaz o cancelamento inteiro (Error Handling do PRD)', async () => {
    const event = await newEvent({ capacity: 5, price: '30,00' });
    const f1 = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(f1.code, 'confirmed');
    await longPending(event.id, '4000000000000003');
    assert.match(event.id, /^evt_[a-z2-7]{16}$/);

    // Gatilho temporário (spec, A11): erro ao estornar um ingresso deste evento, depois de os
    // pendentes já terem sido convertidos na mesma transação.
    await ctx.pool.query(
      "CREATE FUNCTION f07_falha() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'falha simulada'; END $f$",
    );
    let failed: HttpResponse;
    try {
      await ctx.pool.query(
        `CREATE TRIGGER f07_falha BEFORE UPDATE ON tickets FOR EACH ROW
           WHEN (NEW.event_id = '${event.id}' AND NEW.status = 'refunded') EXECUTE FUNCTION f07_falha()`,
      );
      failed = await cancel(event.id);
    } finally {
      await ctx.pool.query('DROP TRIGGER IF EXISTS f07_falha ON tickets');
      await ctx.pool.query('DROP FUNCTION IF EXISTS f07_falha()');
    }

    assert.equal(failed.status, 500);
    assert.ok(failed.text.includes('Algo deu errado. Tente de novo em instantes.'));
    assert.equal((await eventRow(event.id)).status, 'published');
    assert.deepEqual(await ticketStatuses(event.id), ['confirmed', 'pending']);
    const showcase = await request(ctx.baseUrl, '/');
    assert.ok(showcase.text.includes(event.form.nome));

    const retry = await cancel(event.id);
    assert.equal(retry.status, 303);
    assert.deepEqual(await ticketStatuses(event.id), ['refunded', 'cancelled']);
  });
});

describe('isolamento do cancelamento (CANCEL-ISOLATION-01)', () => {
  test('outro organizador recebe 404 Evento não encontrado ao cancelar ou abrir a confirmação, sem nenhum dado, e nada muda (AC-F07-09)', async () => {
    const event = await newEvent({ capacity: 4, price: '30,00' });
    const sold = await buyAtShowcase(event.id, '4000000000000001');
    await waitStatus(sold.code, 'confirmed');

    for (const response of [await cancel(event.id, otherCookie), await confirmation(event.id, otherCookie)]) {
      assert.equal(response.status, 404);
      assert.ok(response.text.includes('Evento não encontrado'));
      for (const leak of [event.form.nome, 'data-metric', 'Cancelar evento', 'Confirmar cancelamento']) {
        assert.equal(count(response.text, leak), 0, leak);
      }
    }
    assert.equal((await eventRow(event.id)).status, 'published');
    assert.equal(await statusOf(sold.code), 'confirmed');
    assert.deepEqual(await loadPanel(event.id), panelOf(1, 0, 0, 3, 'R$ 30,00', 0));
  });

  test('participante recebe 403, visitante vai ao login e id mal formado ou inexistente responde 404, sem cancelar nada (AC-F07-09)', async () => {
    const event = await newEvent({ capacity: 4, price: '30,00' });

    for (const response of [await cancel(event.id, buyerCookie), await confirmation(event.id, buyerCookie)]) {
      assert.equal(response.status, 403);
      assert.ok(response.text.includes('Acesso restrito a organizadores'));
      assert.equal(count(response.text, event.form.nome), 0);
    }
    const login = `/entrar?next=%2Forganizador%2Feventos%2F${event.id}%2Fcancelar`;
    for (const cookie of [null, 'catraca_session=sessao-inexistente']) {
      const post = await cancel(event.id, cookie);
      assert.equal(post.status, 303);
      assert.equal(post.location, login);
      const get = await confirmation(event.id, cookie);
      assert.equal(get.status, 303);
      assert.equal(get.location, login);
    }
    for (const id of ['evt_invalido', 'evt_aaaaaaaaaaaaaaaa']) {
      for (const response of [await cancel(id), await confirmation(id)]) {
        assert.equal(response.status, 404, id);
        assert.ok(response.text.includes('Evento não encontrado'));
      }
    }
    assert.equal((await eventRow(event.id)).status, 'published');
  });
});
