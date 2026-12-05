// Integração do check-in sob leituras simultâneas (CHECKIN-CONCURRENCY-01, AC-F05-02): várias leituras
// do mesmo código ao mesmo tempo, por HTTP contra o app real e o Postgres dos gates, liberam exatamente
// uma entrada; as demais respondem "Ingresso já utilizado". Repetido em vários ingressos novos.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const ADMITTED = 'Entrada liberada';
const ALREADY_USED = 'Ingresso já utilizado';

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
// por teste. Cada ingresso é de um evento novo (nome com marcador único).

interface Ticket {
  eventId: string;
  code: string;
}

/** Preparo: evento novo publicado, compra com o final 0001 e espera o ingresso confirmado. */
async function newConfirmedTicket(): Promise<Ticket> {
  const form = {
    nome: `Catraca ${randomBytes(4).toString('hex')}`,
    inicio: '2030-11-05T22:00',
    local: 'Estádio',
    lotacao: '5',
    preco: '40,00',
  };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const eventId = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !eventId) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(ctx.baseUrl, `/organizador/eventos/${eventId}/publicar`, {
    method: 'POST',
    cookie: organizerCookie,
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
    if (ticket?.status === 'confirmed') return { eventId, code: ticket.code };
    if (Date.now() > deadline) throw new Error(`ingresso não confirmou: ${ticket?.status}`);
    await delay(25);
  }
}

interface Reading {
  status: number;
  message: string | null;
}

/** `readers` leituras simultâneas do mesmo código (`Promise.all`). */
async function simultaneousReadings(ticket: Ticket, readers: number): Promise<Reading[]> {
  return Promise.all(
    Array.from({ length: readers }, async () => {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${ticket.eventId}/checkin`, {
        form: { codigo: ticket.code },
        cookie: organizerCookie,
      });
      const message = /<p class="checkin-result"[^>]*><strong>([^<]*)<\/strong><\/p>/.exec(response.text)?.[1] ?? null;
      return { status: response.status, message };
    }),
  );
}

/** Contagem de cada `status mensagem` das leituras. */
function tally(readings: Reading[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { status, message } of readings) {
    const key = `${status} ${message}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function checkedIn(code: string): Promise<boolean> {
  const { rows } = await ctx.pool.query<{ checked_in: boolean }>('SELECT checked_in FROM tickets WHERE code = $1', [code]);
  if (!rows[0]) throw new Error(`ingresso ${code} não existe`);
  return rows[0].checked_in;
}

describe('POST /organizador/eventos/:id/checkin com leituras simultâneas', () => {
  test('duas leituras simultâneas do mesmo código liberam uma só entrada, em vários ingressos', async () => {
    for (let round = 1; round <= 5; round += 1) {
      const ticket = await newConfirmedTicket();

      const readings = await simultaneousReadings(ticket, 2);

      assert.deepEqual(tally(readings), { [`200 ${ADMITTED}`]: 1, [`200 ${ALREADY_USED}`]: 1 }, `ingresso ${round}`);
      assert.equal(await checkedIn(ticket.code), true, `ingresso ${round} com check-in`);
    }
  });

  test('dez leituras simultâneas do mesmo código liberam uma só entrada', async () => {
    for (let round = 1; round <= 3; round += 1) {
      const ticket = await newConfirmedTicket();

      const readings = await simultaneousReadings(ticket, 10);

      assert.deepEqual(tally(readings), { [`200 ${ADMITTED}`]: 1, [`200 ${ALREADY_USED}`]: 9 }, `ingresso ${round}`);
      assert.equal(await checkedIn(ticket.code), true, `ingresso ${round} com check-in`);
    }
  });
});
