// Integração da R07 sob concorrência (CONCURRENCY-01, AC-F03-08): 30 compras simultâneas por HTTP,
// contra o app real e o Postgres dos gates, num evento de lotação 5 → exatamente 5 aceitas e 25
// recusadas por falta de vaga, repetido em eventos novos. Uma rodada que passa uma vez não prova nada.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const SOLD_OUT = 'Ingressos esgotados';
const CAPACITY = 5;
const BURST = 30;
const ROUNDS = 5;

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
// por teste. Cada rodada cria o próprio evento (nome com marcador único) e conta só os ingressos dele.

/** Cria e publica um evento de lotação 5 pelos formulários do organizador; lança se algo falhar. */
async function createPublishedEvent(): Promise<string> {
  const form = {
    nome: `Rajada ${randomBytes(4).toString('hex')}`,
    inicio: '2030-05-20T21:00',
    local: 'Casa de Shows',
    lotacao: String(CAPACITY),
    preco: '50,00',
  };
  const created = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);
  const published = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, {
    method: 'POST',
    cookie: organizerCookie,
  });
  if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  return id;
}

describe('POST /eventos/:id/comprar sob concorrência (R07)', () => {
  for (let round = 1; round <= ROUNDS; round += 1) {
    test(`rodada ${round}: 30 compras simultâneas num evento novo de lotação 5 aceitam exatamente 5 e recusam 25 com "Ingressos esgotados"`, async () => {
      const eventId = await createPublishedEvent();

      const responses = await Promise.all(
        Array.from({ length: BURST }, () =>
          request(ctx.baseUrl, `/eventos/${eventId}/comprar`, {
            form: { cartao: '4000000000000001' },
            cookie: participantCookie,
          }),
        ),
      );

      const accepted = responses.filter((r) => r.status === 303 && r.location === '/meus-ingressos?aviso=compra');
      const soldOut = responses.filter((r) => r.status === 409 && r.text.includes(`<p class="sold-out">${SOLD_OUT}</p>`));
      const others = responses.filter((r) => !accepted.includes(r) && !soldOut.includes(r)).map((r) => r.status);
      assert.deepEqual(
        { accepted: accepted.length, soldOut: soldOut.length, others },
        { accepted: CAPACITY, soldOut: BURST - CAPACITY, others: [] },
      );

      const { rows } = await ctx.pool.query<{ status: string; total: number }>(
        'SELECT status, count(*)::int AS total FROM tickets WHERE event_id = $1 GROUP BY status',
        [eventId],
      );
      const occupying = rows
        .filter((row) => row.status === 'pending' || row.status === 'confirmed')
        .reduce((sum, row) => sum + row.total, 0);
      const total = rows.reduce((sum, row) => sum + row.total, 0);
      assert.deepEqual({ occupying, total }, { occupying: CAPACITY, total: CAPACITY });
    });
  }
});
