// Integração do isolamento do painel (DASHBOARD-ISOLATION-01, R13, XF-11): o painel só aparece na
// gestão do organizador dono. Outro organizador, o participante e o visitante não veem números do
// evento alheio, pelo endereço direto nem pela resposta de uma ação. Por HTTP contra o app real e o
// Postgres dos gates (fator 0,05).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { readDashboard } from '../support/dashboard.ts';
import { request } from '../support/http.ts';
import { type CreatedEvent, createPublishedEvent } from '../support/partner.ts';

// Rótulos exatos da R12 (brief) e textos da F01/F02.
const LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const NOT_FOUND = 'Evento não encontrado';
const RESTRICTED = 'Acesso restrito a organizadores';

let ctx: TestApp;
let ownerCookie: string;
let otherCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const other = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  otherCookie = await loginCookie(ctx.baseUrl, other.email, other.password);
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

async function ownerPanel(eventId: string): Promise<string[][]> {
  const page = await request(ctx.baseUrl, `/organizador/eventos/${eventId}`, { cookie: ownerCookie });
  assert.equal(page.status, 200);
  return panel(page.text);
}

/** Evento publicado do dono (lotação 4, R$ 30,00) com uma compra confirmada pela vitrine. */
async function eventWithOneSale(): Promise<CreatedEvent> {
  const event = await createPublishedEvent(ctx.baseUrl, ownerCookie, { capacity: 4, price: '30,00' });
  const bought = await request(ctx.baseUrl, `/eventos/${event.id}/comprar`, {
    form: { cartao: '4000000000000001' },
    cookie: participantCookie,
  });
  if (bought.status !== 303) throw new Error(`compra não foi aceita: ${bought.status}`);
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { rows } = await ctx.pool.query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [event.id]);
    if (rows[0]?.status === 'confirmed') return event;
    if (Date.now() > deadline) throw new Error(`ingresso ficou ${rows[0]?.status}, esperado confirmed`);
    await delay(25);
  }
}

/** Nenhum sinal do painel nem do evento na página. */
function assertNoDashboard(page: string, eventName: string): void {
  assert.equal(page.includes('id="painel"'), false, 'sem a seção do painel');
  assert.equal(page.includes('data-metric'), false, 'sem data-metric');
  for (const label of ['Confirmados', 'Vagas disponíveis', 'Receita', 'Estornados']) {
    assert.equal(page.includes(label), false, `sem o rótulo "${label}"`);
  }
  assert.equal(page.includes(eventName), false, 'sem o nome do evento');
  assert.deepEqual(readDashboard(page), []);
}

describe('isolamento do painel (R13)', () => {
  test('outro organizador não vê o painel nem números do evento alheio pelo endereço direto (XF-11)', async () => {
    const event = await eventWithOneSale();

    const asOther = await request(ctx.baseUrl, `/organizador/eventos/${event.id}`, { cookie: otherCookie });

    assert.equal(asOther.status, 404);
    assert.ok(asOther.text.includes(NOT_FOUND));
    assertNoDashboard(asOther.text, event.form.nome ?? '');
    assert.deepEqual(await ownerPanel(event.id), panelOf(1, 0, 0, 3, 'R$ 30,00', 0));
  });

  test('as ações de outro organizador sobre o evento alheio respondem 404 sem painel (XF-11)', async () => {
    const event = await eventWithOneSale();
    const base = `/organizador/eventos/${event.id}`;

    const responses = [
      await request(ctx.baseUrl, `${base}/checkin`, { form: { codigo: 'ZZZZZZZZ' }, cookie: otherCookie }),
      await request(ctx.baseUrl, `${base}/editar`, { form: { ...event.form, lotacao: '9' }, cookie: otherCookie }),
      await request(ctx.baseUrl, `${base}/publicar`, { method: 'POST', cookie: otherCookie }),
    ];

    assert.deepEqual(
      responses.map((response) => response.status),
      [404, 404, 404],
    );
    for (const response of responses) {
      assert.ok(response.text.includes(NOT_FOUND));
      assertNoDashboard(response.text, event.form.nome ?? '');
    }
    assert.deepEqual(await ownerPanel(event.id), panelOf(1, 0, 0, 3, 'R$ 30,00', 0));
    const { rows } = await ctx.pool.query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [event.id]);
    assert.deepEqual(rows, [{ capacity: 4 }]);
  });

  test('a lista e a gestão do outro organizador mostram só os eventos e os números dele (XF-11)', async () => {
    const event = await eventWithOneSale();

    const list = await request(ctx.baseUrl, '/organizador', { cookie: otherCookie });
    const own = await createPublishedEvent(ctx.baseUrl, otherCookie, { capacity: 2, price: '50,00' });
    const ownPage = await request(ctx.baseUrl, `/organizador/eventos/${own.id}`, { cookie: otherCookie });

    assert.equal(list.status, 200);
    assert.equal(list.text.includes(event.form.nome ?? ''), false, 'a lista de B não tem o evento de A');
    assert.equal(ownPage.status, 200);
    assert.deepEqual(panel(ownPage.text), panelOf(0, 0, 0, 2, 'R$ 0,00', 0));
  });

  test('participante recebe 403 e visitante vai ao login, sem painel (XF-11)', async () => {
    const event = await eventWithOneSale();
    const path = `/organizador/eventos/${event.id}`;

    const asParticipant = await request(ctx.baseUrl, path, { cookie: participantCookie });
    const asVisitor = await request(ctx.baseUrl, path);
    const withInvalidSession = await request(ctx.baseUrl, path, { cookie: 'catraca_session=sessao-que-nao-existe' });

    assert.equal(asParticipant.status, 403);
    assert.ok(asParticipant.text.includes(RESTRICTED));
    assertNoDashboard(asParticipant.text, event.form.nome ?? '');
    const login = `/entrar?next=${encodeURIComponent(path)}`;
    assert.deepEqual([asVisitor.status, asVisitor.location], [303, login]);
    assert.deepEqual([withInvalidSession.status, withInvalidSession.location], [303, login]);
    assert.deepEqual(readDashboard(asVisitor.text), []);
  });
});
