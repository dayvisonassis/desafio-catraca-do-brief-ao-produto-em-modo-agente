// Integração da R07 pela API de parceiros (API-CONCURRENCY-01, AC-F04-08): 30 compras simultâneas por
// HTTP, com X-Api-Key, contra o app real e o Postgres dos gates, num evento novo de lotação 5 →
// exatamente 5 aceitas (202 pending) e 25 recusadas (409 sold_out), nenhuma outra resposta, repetido
// em eventos novos. Uma rodada que passa uma vez não prova nada.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { createPublishedEvent, partnerRequest } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada rodada cria o próprio evento (nome com marcador único) e conta só os ingressos dele.

const CAPACITY = 5;
const BURST = 30;
const ROUNDS = 5;
const SOLD_OUT = '{"error":"sold_out"}';

let ctx: TestApp;
let organizerCookie: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
});

after(async () => {
  await ctx.close();
});

describe('POST /api/partner/events/:eventId/purchases sob concorrência (R07)', () => {
  for (let round = 1; round <= ROUNDS; round += 1) {
    test(`rodada ${round}: 30 compras simultâneas pela API num evento novo de lotação 5 → exatamente 5 202 pending e 25 409 sold_out`, async () => {
      const event = await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: CAPACITY, price: '10,00' });

      const responses = await Promise.all(
        Array.from({ length: BURST }, (_, index) =>
          partnerRequest(ctx.baseUrl, `/api/partner/events/${event.id}/purchases`, {
            json: { buyerEmail: `carga${index}@example.com`, cardNumber: '4000000000000001' },
          }),
        ),
      );

      const accepted = responses.filter((r) => r.status === 202 && (r.json() as { status?: string }).status === 'pending');
      const soldOut = responses.filter((r) => r.status === 409 && r.text === SOLD_OUT);
      const others = responses
        .filter((r) => !accepted.includes(r) && !soldOut.includes(r))
        .map((r) => `${r.status} ${r.text}`);
      assert.deepEqual(
        { accepted: accepted.length, soldOut: soldOut.length, others },
        { accepted: CAPACITY, soldOut: BURST - CAPACITY, others: [] },
      );

      const { rows } = await ctx.pool.query<{ channel: string; occupying: boolean; total: number }>(
        `SELECT channel, status IN ('pending', 'confirmed') AS occupying, count(*)::int AS total
           FROM tickets WHERE event_id = $1 GROUP BY channel, occupying`,
        [event.id],
      );
      assert.deepEqual(rows, [{ channel: 'api', occupying: true, total: CAPACITY }]);

      const listing = await partnerRequest(ctx.baseUrl, '/api/partner/events');
      assert.equal(listing.status, 200);
      const listed = (listing.json() as Array<{ id: string; availableSeats: number }>).find((item) => item.id === event.id);
      assert.equal(listed?.availableSeats, 0);
    });
  }
});
