// Integração da edição de evento com ingressos (CAPACITY-01, R03, R05, XF-04): POST
// /organizador/eventos/:id/editar (F02) com o ponto de validação da lotação que a F03 preenche, e o
// preço pago gravado em cada ingresso. Por HTTP contra o app real e o Postgres dos gates (fator 0,05).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const BELOW_OCCUPIED_2 = 'A lotação não pode ficar menor que as vagas ocupadas (2)';

let ctx: TestApp;
let organizerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria o próprio evento (nome com marcador único) e lê só os ingressos dele.

interface CreatedEvent {
  id: string;
  form: Record<string, string>;
}

/** Cria e publica um evento de lotação 2 e preço R$ 100,00 (lança se algo falhar). */
async function createPublished(): Promise<CreatedEvent> {
  const form = {
    nome: `Edição ${randomBytes(4).toString('hex')}`,
    inicio: '2030-10-05T20:00',
    local: 'Galpão',
    lotacao: '2',
    preco: '100,00',
  };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, { method: 'POST', cookie: organizerCookie });
  if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  return { id, form };
}

async function buy(event: CreatedEvent, card: string): Promise<void> {
  const response = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, { form: { cartao: card }, cookie: participantCookie });
  if (response.status !== 303) throw new Error(`compra com ${card} não foi aceita: ${response.status}`);
}

function edit(event: CreatedEvent, changes: Record<string, string>): ReturnType<typeof request> {
  return request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
    form: { ...event.form, ...changes },
    cookie: organizerCookie,
  });
}

async function readEvent(event: CreatedEvent): Promise<{ capacity: number; price_cents: number; venue: string }> {
  const { rows } = await ctx.pool.query<{ capacity: number; price_cents: number; venue: string }>(
    'SELECT capacity, price_cents, venue FROM events WHERE id = $1',
    [event.id],
  );
  if (!rows[0]) throw new Error('evento não encontrado');
  return rows[0];
}

/** Espera o worker processar todos os pagamentos do evento (consulta repetida, limite de 10 s). */
async function waitPaymentsProcessed(event: CreatedEvent): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { rows } = await ctx.pool.query<{ pending: number }>(
      `SELECT count(*)::int AS pending FROM payments p JOIN tickets t ON t.id = p.ticket_id
        WHERE t.event_id = $1 AND p.processed_at IS NULL`,
      [event.id],
    );
    if (rows[0]?.pending === 0) return;
    if (Date.now() > deadline) throw new Error('pagamentos não processados dentro do limite');
    await delay(25);
  }
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

describe('POST /organizador/eventos/:id/editar com ingressos', () => {
  test('com 2 vagas ocupadas (uma pendente, uma confirmada), lotação 1 é recusada com "(2)" junto do campo e nada muda (AC-F03-10)', async () => {
    const event = await createPublished();
    await buy(event, '4000000000000003');
    await buy(event, '4000000000000001');

    const response = await edit(event, { lotacao: '1' });

    assert.deepEqual(
      {
        status: response.status,
        message: mainOf(response.text).includes(`<span class="field-error">${BELOW_OCCUPIED_2}</span>`),
        typed: mainOf(response.text).includes('<input name="lotacao" inputmode="numeric" value="1">'),
        saved: await readEvent(event),
      },
      { status: 422, message: true, typed: true, saved: { capacity: 2, price_cents: 10000, venue: 'Galpão' } },
    );
  });

  test('lotação igual às vagas ocupadas é aceita', async () => {
    const event = await createPublished();
    await buy(event, '4000000000000003');
    await buy(event, '4000000000000003');

    const response = await edit(event, { lotacao: '2', local: 'Galpão Novo' });

    assert.deepEqual(
      { status: response.status, location: response.location, saved: await readEvent(event) },
      {
        status: 303,
        location: `/organizador/eventos/${event.id}?aviso=salvo`,
        saved: { capacity: 2, price_cents: 10000, venue: 'Galpão Novo' },
      },
    );
  });

  test('aumentar a lotação para 3 com 2 ocupadas é aceito, com "Alterações salvas." e "Vagas disponíveis: 1" na página pública (AC-F03-10)', async () => {
    const event = await createPublished();
    await buy(event, '4000000000000003');
    await buy(event, '4000000000000001');

    const response = await edit(event, { lotacao: '3' });
    const management = await request(ctx.baseUrl, response.location ?? '/', { cookie: organizerCookie });
    const publicPage = await request(ctx.baseUrl, `/eventos/${event.id}`);

    assert.deepEqual(
      {
        status: response.status,
        saved: (await readEvent(event)).capacity,
        notice: mainOf(management.text).includes('<p class="notice">Alterações salvas.</p>'),
        seats: mainOf(publicPage.text).includes('<p class="seats">Vagas disponíveis: 1</p>'),
      },
      { status: 303, saved: 3, notice: true, seats: true },
    );
  });

  test('ingresso recusado não conta como vaga ocupada: com um recusado e um confirmado, lotação 1 é aceita (R05)', async () => {
    const event = await createPublished();
    await buy(event, '4000000000000002');
    await buy(event, '4000000000000001');
    await waitPaymentsProcessed(event);

    const response = await edit(event, { lotacao: '1' });

    assert.deepEqual({ status: response.status, saved: (await readEvent(event)).capacity }, { status: 303, saved: 1 });
  });

  test('com 2 ocupadas, recusa lotação 1, aceita preço R$ 150,00 e lotação 3, e só a compra seguinte registra R$ 150,00 (AC-F03-11, XF-04)', async () => {
    const event = await createPublished();
    await buy(event, '4000000000000001');
    await buy(event, '4000000000000003');

    const refused = await edit(event, { lotacao: '1' });
    const accepted = await edit(event, { preco: '150,00', lotacao: '3' });
    await buy(event, '4000000000000003');
    const { rows } = await ctx.pool.query<{ code: string; price_cents: number }>(
      'SELECT code, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
      [event.id],
    );
    const myTickets = await request(ctx.baseUrl, '/meus-ingressos', { cookie: participantCookie });
    const shownPrice = (code: string) =>
      new RegExp(`<span class="code">${code}</span>\\nValor pago: <span class="price">([^<]*)</span>`).exec(myTickets.text)?.[1];

    assert.deepEqual(
      {
        refused: refused.status,
        accepted: accepted.status,
        saved: await readEvent(event),
        paid: rows.map((row) => row.price_cents),
        shown: rows.map((row) => shownPrice(row.code)),
      },
      {
        refused: 422,
        accepted: 303,
        saved: { capacity: 3, price_cents: 15000, venue: 'Galpão' },
        paid: [10000, 10000, 15000],
        shown: ['R$ 100,00', 'R$ 100,00', 'R$ 150,00'],
      },
    );
  });
});
