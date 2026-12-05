// Integração da chave de parceiro nas três rotas da API (API-AUTH-01, AC-F04-01, XF-05): o hook
// `onRequest` de `src/partner/routes.ts` com o `requirePartnerKey` da F01, por HTTP contra o app real.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import type { HttpResponse } from '../support/http.ts';
import { createPublishedEvent, PARTNER_KEY, partnerRequest, type PartnerRequestOptions } from '../support/partner.ts';

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. O arquivo cria o próprio evento (nome com marcador único) e conta só os ingressos dele.

const JSON_TYPE = 'application/json; charset=utf-8';
const UNAUTHORIZED = '{"error":"unauthorized"}';
const VALID_PURCHASE = { buyerEmail: 'ana@example.com', cardNumber: '4000000000000003' };

let ctx: TestApp;
let organizerCookie: string;
let participantCookie: string;
let eventId: string;
let ticketId: string;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
  eventId = (await createPublishedEvent(ctx.baseUrl, organizerCookie, { capacity: 50 })).id;

  const bought = await partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, { json: VALID_PURCHASE });
  const id = (bought.json() as { ticketId?: string }).ticketId;
  if (bought.status !== 202 || !id) throw new Error(`compra de preparo falhou: ${bought.status} ${bought.text}`);
  ticketId = id;
});

after(async () => {
  await ctx.close();
});

/** As três rotas do contrato, com o corpo válido na compra. */
function callAllRoutes(options: PartnerRequestOptions): Promise<HttpResponse[]> {
  return Promise.all([
    partnerRequest(ctx.baseUrl, '/api/partner/events', options),
    partnerRequest(ctx.baseUrl, `/api/partner/events/${eventId}/purchases`, { ...options, json: VALID_PURCHASE }),
    partnerRequest(ctx.baseUrl, `/api/partner/tickets/${ticketId}`, options),
  ]);
}

function summary(responses: HttpResponse[]): Array<{ status: number; type: string | null; body: string; location: string | null }> {
  return responses.map((r) => ({ status: r.status, type: r.headers.get('content-type'), body: r.text, location: r.location }));
}

const UNAUTHORIZED_SUMMARY = { status: 401, type: JSON_TYPE, body: UNAUTHORIZED, location: null };

async function eventTicketCount(): Promise<number> {
  const { rows } = await ctx.pool.query<{ total: number }>('SELECT count(*)::int AS total FROM tickets WHERE event_id = $1', [
    eventId,
  ]);
  return rows[0]?.total ?? -1;
}

describe('X-Api-Key nas rotas da API de parceiros', () => {
  test('as três rotas sem X-Api-Key respondem 401 {"error":"unauthorized"} em JSON e não criam ingresso', async () => {
    const ticketsBefore = await eventTicketCount();

    const responses = await callAllRoutes({ key: null });

    assert.deepEqual(summary(responses), [UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY]);
    assert.equal(await eventTicketCount(), ticketsBefore);
  });

  test('chave errada, vazia, em outra caixa ou com SQL responde 401 nas três rotas', async () => {
    const ticketsBefore = await eventTicketCount();

    const byKey: Record<string, unknown> = {};
    for (const key of ['chave-errada', '', 'CATRACA-PARCEIRO-LOCAL', "' OR '1'='1"]) {
      byKey[key] = summary(await callAllRoutes({ key }));
    }

    const expected = [UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY];
    assert.deepEqual(byKey, {
      'chave-errada': expected,
      '': expected,
      'CATRACA-PARCEIRO-LOCAL': expected,
      "' OR '1'='1": expected,
    });
    assert.equal(await eventTicketCount(), ticketsBefore);
  });

  test('sessão de organizador ou de participante sem chave recebe 401, nunca redirecionamento ao login', async () => {
    const ticketsBefore = await eventTicketCount();

    const asOrganizer = summary(await callAllRoutes({ key: null, cookie: organizerCookie }));
    const asParticipant = summary(await callAllRoutes({ key: null, cookie: participantCookie }));

    const expected = [UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY];
    assert.deepEqual({ asOrganizer, asParticipant }, { asOrganizer: expected, asParticipant: expected });
    assert.equal(await eventTicketCount(), ticketsBefore);
  });

  test('a chave é conferida antes do corpo: corpo ilegível sem chave dá 401 e, com a chave, 422', async () => {
    const path = `/api/partner/events/${eventId}/purchases`;
    const bodies: PartnerRequestOptions[] = [
      { body: '{"buyerEmail":', headers: { 'content-type': 'application/json' } },
      { json: { cardNumber: '123' } },
      { body: 'x', headers: { 'content-type': 'text/plain' } },
    ];

    const withoutKey = [];
    const withKey = [];
    for (const options of bodies) {
      withoutKey.push(summary([await partnerRequest(ctx.baseUrl, path, { ...options, key: null })])[0]);
      withKey.push(summary([await partnerRequest(ctx.baseUrl, path, options)])[0]);
    }

    const invalid = { status: 422, type: JSON_TYPE, body: '{"error":"invalid_request"}', location: null };
    assert.deepEqual(
      { withoutKey, withKey },
      {
        withoutKey: [UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY, UNAUTHORIZED_SUMMARY],
        withKey: [invalid, invalid, invalid],
      },
    );
  });

  test('a chave da seed autentica as três rotas e continua valendo depois de rodar a seed de novo (XF-05)', async () => {
    await seed(ctx.pool);
    await seed(ctx.pool);

    const responses = await callAllRoutes({ key: PARTNER_KEY });
    const { rows } = await ctx.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM partner_keys WHERE key_hash = $1',
      [createHash('sha256').update(PARTNER_KEY).digest('hex')],
    );
    const other = await partnerRequest(ctx.baseUrl, '/api/partner/events', { key: 'outra-chave' });

    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 202, 200],
    );
    assert.equal(rows[0]?.total, 1);
    assert.deepEqual({ status: other.status, body: other.text }, { status: 401, body: UNAUTHORIZED });
  });
});
