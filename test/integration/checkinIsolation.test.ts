// Integração do isolamento do check-in (CHECKIN-ISOLATION-01, R13, XF-09): outro organizador, o
// participante e o visitante não veem a seção de check-in nem registram entrada em evento alheio,
// pela página nem por requisição direta, por HTTP contra o app real e o Postgres dos gates.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const NOT_FOUND = 'Evento não encontrado';
const RESTRICTED = 'Acesso restrito a organizadores';
const ADMITTED = 'Entrada liberada';

let ctx: TestApp;
let ownerCookie: string;
let otherOrganizerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const otherOrganizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  otherOrganizerCookie = await loginCookie(ctx.baseUrl, otherOrganizer.email, otherOrganizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada teste cria o próprio evento (nome com marcador único) e lê só o próprio ingresso.

interface OwnedTicket {
  eventId: string;
  eventName: string;
  code: string;
}

/**
 * Preparo: o dono cria e publica um evento, o participante compra com o final 0001 e o teste espera
 * o ingresso confirmado (lança se algo falhar).
 */
async function confirmedTicketOfOwner(): Promise<OwnedTicket> {
  const eventName = `Privado ${randomBytes(4).toString('hex')}`;
  const form = { nome: eventName, inicio: '2030-10-02T19:00', local: 'Clube', lotacao: '10', preco: '60,00' };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: ownerCookie });
  const eventId = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !eventId) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(ctx.baseUrl, `/organizador/eventos/${eventId}/publicar`, {
    method: 'POST',
    cookie: ownerCookie,
  });
  if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);

  const bought = await request(ctx.baseUrl, `/eventos/${eventId}/comprar`, {
    form: { cartao: '4000000000000001' },
    cookie: participantCookie,
  });
  if (bought.status !== 303) throw new Error(`compra falhou: ${bought.status}`);
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { rows } = await ctx.pool.query<{ code: string; status: string }>(
      'SELECT code, status FROM tickets WHERE event_id = $1',
      [eventId],
    );
    const ticket = rows[0];
    if (ticket?.status === 'confirmed') return { eventId, eventName, code: ticket.code };
    if (Date.now() > deadline) throw new Error(`ingresso não confirmou: ${ticket?.status}`);
    await delay(25);
  }
}

async function checkedIn(code: string): Promise<boolean> {
  const { rows } = await ctx.pool.query<{ checked_in: boolean }>('SELECT checked_in FROM tickets WHERE code = $1', [code]);
  if (!rows[0]) throw new Error(`ingresso ${code} não existe`);
  return rows[0].checked_in;
}

function checkinPath(eventId: string): string {
  return `/organizador/eventos/${eventId}/checkin`;
}

function resultMessage(page: string): string | null {
  return /<p class="checkin-result"[^>]*><strong>([^<]*)<\/strong><\/p>/.exec(page)?.[1] ?? null;
}

describe('check-in de evento alheio', () => {
  test('outro organizador não vê a seção nem dados na gestão do evento alheio (XF-09)', async () => {
    const ticket = await confirmedTicketOfOwner();

    for (const path of [`/organizador/eventos/${ticket.eventId}`, checkinPath(ticket.eventId)]) {
      const response = await request(ctx.baseUrl, path, { cookie: otherOrganizerCookie });
      assert.equal(response.status, 404, `GET ${path}`);
      assert.ok(response.text.includes(`<p class="error">${NOT_FOUND}</p>`), '"Evento não encontrado"');
      for (const leaked of ['Check-in', 'Registrar entrada', 'Código do ingresso', ticket.eventName, ticket.eventId]) {
        assert.ok(!response.text.includes(leaked), `sem "${leaked}"`);
      }
    }
  });

  test('outro organizador que envia o check-in de evento alheio recebe 404 e nada é registrado (XF-09)', async () => {
    const ticket = await confirmedTicketOfOwner();

    for (const code of [ticket.code, 'ZZZZZZZZ', '']) {
      const response = await request(ctx.baseUrl, checkinPath(ticket.eventId), {
        form: { codigo: code },
        cookie: otherOrganizerCookie,
      });
      assert.equal(response.status, 404, `código ${JSON.stringify(code)}`);
      assert.ok(response.text.includes(`<p class="error">${NOT_FOUND}</p>`), '"Evento não encontrado"');
      assert.ok(!response.text.includes('checkin-result'), 'sem resultado de check-in');
      assert.ok(!response.text.includes(ADMITTED), 'sem "Entrada liberada"');
      assert.ok(!response.text.includes(ticket.eventName), 'sem o nome do evento');
    }
    assert.equal(await checkedIn(ticket.code), false, 'nada registrado');

    const owner = await request(ctx.baseUrl, checkinPath(ticket.eventId), { form: { codigo: ticket.code }, cookie: ownerCookie });
    assert.equal(owner.status, 200);
    assert.equal(resultMessage(owner.text), ADMITTED, 'a tentativa do outro não consumiu o ingresso');
    assert.equal(await checkedIn(ticket.code), true);
  });

  test('participante recebe 403 e visitante vai ao login no check-in, e nada é registrado (XF-09)', async () => {
    const ticket = await confirmedTicketOfOwner();
    const management = `/organizador/eventos/${ticket.eventId}`;
    const action = checkinPath(ticket.eventId);
    const attempts = [
      { method: 'POST', path: action, form: { codigo: ticket.code } },
      { method: 'GET', path: action },
      { method: 'GET', path: management },
    ];

    for (const { method, path, form } of attempts) {
      const asParticipant = await request(ctx.baseUrl, path, { method, form, cookie: participantCookie });
      assert.equal(asParticipant.status, 403, `participante: ${method} ${path}`);
      assert.ok(asParticipant.text.includes(RESTRICTED), '"Acesso restrito a organizadores"');
      for (const leaked of ['Check-in', 'Registrar entrada', ticket.eventName, 'checkin-result']) {
        assert.ok(!asParticipant.text.includes(leaked), `participante sem "${leaked}"`);
      }

      const asVisitor = await request(ctx.baseUrl, path, { method, form });
      assert.equal(asVisitor.status, 303, `visitante: ${method} ${path}`);
      assert.equal(asVisitor.location, `/entrar?next=${encodeURIComponent(path)}`);

      const invalidSession = await request(ctx.baseUrl, path, { method, form, cookie: 'catraca_session=sessao-invalida' });
      assert.equal(invalidSession.status, 303, `sessão inválida: ${method} ${path}`);
      assert.equal(invalidSession.location, `/entrar?next=${encodeURIComponent(path)}`);
    }
    assert.equal(
      (await request(ctx.baseUrl, action, { method: 'POST', form: { codigo: ticket.code } })).location,
      '/entrar?next=%2Forganizador%2Feventos%2F' + ticket.eventId + '%2Fcheckin',
      'visitante volta ao endereço da ação depois do login',
    );
    assert.equal(await checkedIn(ticket.code), false, 'nada registrado');
  });
});
