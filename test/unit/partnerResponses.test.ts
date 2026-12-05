import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  PARTNER_ERRORS,
  purchaseRefusal,
  toPartnerEvent,
  toPartnerTicket,
  toPurchaseAccepted,
} from '../../src/partner/responses.ts';
import type { PurchasedTicket } from '../../src/tickets/purchase.ts';
import type { EventWithSeats } from '../../src/tickets/seats.ts';
import type { TicketRecord } from '../../src/tickets/types.ts';

function eventWithSeats(overrides: Partial<EventWithSeats> = {}): EventWithSeats {
  return {
    id: 'evt_k3m9q2x7ab4cd5ef',
    name: 'Jazz no Porão',
    // 21:00 em São Paulo (UTC−03:00) = 00:00 UTC do dia seguinte.
    startsAt: new Date('2026-12-06T00:00:00.000Z'),
    venue: 'Porão do Centro',
    capacity: 5,
    priceCents: 10000,
    organizerId: 'usr_aaaaaaaaaaaaaaaa',
    status: 'published',
    createdAt: new Date('2026-12-01T12:00:00.000Z'),
    updatedAt: new Date('2026-12-02T12:00:00.000Z'),
    occupiedSeats: 3,
    availableSeats: 2,
    ...overrides,
  };
}

function ticketRecord(overrides: Partial<TicketRecord> = {}): TicketRecord {
  return {
    id: 'tkt_51xqa7bc2de3fg4h',
    code: 'K7Q2M9XA',
    eventId: 'evt_k3m9q2x7ab4cd5ef',
    userId: null,
    buyerEmail: 'ana@example.com',
    channel: 'api',
    status: 'confirmed',
    checkedIn: false,
    priceCents: 10000,
    createdAt: new Date('2026-12-03T12:00:00.000Z'),
    ...overrides,
  };
}

describe('toPartnerEvent', () => {
  test('devolve exatamente id, name, startsAt com fuso, priceCents e availableSeats', () => {
    const body = toPartnerEvent(eventWithSeats());

    assert.equal(
      JSON.stringify(body),
      '{"id":"evt_k3m9q2x7ab4cd5ef","name":"Jazz no Porão","startsAt":"2026-12-05T21:00:00-03:00","priceCents":10000,"availableSeats":2}',
    );
  });

  test('evento esgotado sai com availableSeats 0 e o preço atual em centavos', () => {
    const body = toPartnerEvent(eventWithSeats({ capacity: 2, occupiedSeats: 2, availableSeats: 0, priceCents: 15000 }));

    assert.deepEqual(body, {
      id: 'evt_k3m9q2x7ab4cd5ef',
      name: 'Jazz no Porão',
      startsAt: '2026-12-05T21:00:00-03:00',
      priceCents: 15000,
      availableSeats: 0,
    });
  });
});

describe('toPartnerTicket', () => {
  test('devolve exatamente ticketId, code, eventId, status e checkedIn, sem e-mail nem preço pago', () => {
    const body = toPartnerTicket(ticketRecord());

    assert.equal(
      JSON.stringify(body),
      '{"ticketId":"tkt_51xqa7bc2de3fg4h","code":"K7Q2M9XA","eventId":"evt_k3m9q2x7ab4cd5ef","status":"confirmed","checkedIn":false}',
    );
  });

  test('reflete status e checkedIn do ingresso de qualquer canal', () => {
    const body = toPartnerTicket(
      ticketRecord({ channel: 'web', userId: 'usr_bbbbbbbbbbbbbbbb', status: 'refunded', checkedIn: true }),
    );

    assert.deepEqual(body, {
      ticketId: 'tkt_51xqa7bc2de3fg4h',
      code: 'K7Q2M9XA',
      eventId: 'evt_k3m9q2x7ab4cd5ef',
      status: 'refunded',
      checkedIn: true,
    });
  });
});

describe('toPurchaseAccepted', () => {
  test('devolve exatamente ticketId, code e status pending', () => {
    const ticket: PurchasedTicket = {
      id: 'tkt_51xqa7bc2de3fg4h',
      code: 'K7Q2M9XA',
      status: 'pending',
      eventId: 'evt_k3m9q2x7ab4cd5ef',
      priceCents: 10000,
    };

    assert.equal(JSON.stringify(toPurchaseAccepted(ticket)), '{"ticketId":"tkt_51xqa7bc2de3fg4h","code":"K7Q2M9XA","status":"pending"}');
  });
});

describe('purchaseRefusal', () => {
  test('evento indisponível vira 404 {"error":"event_not_available"}', () => {
    const refusal = purchaseRefusal('not_available');

    assert.deepEqual({ statusCode: refusal.statusCode, body: JSON.stringify(refusal.body) }, {
      statusCode: 404,
      body: '{"error":"event_not_available"}',
    });
  });

  test('sem vaga vira 409 {"error":"sold_out"}', () => {
    const refusal = purchaseRefusal('sold_out');

    assert.deepEqual({ statusCode: refusal.statusCode, body: JSON.stringify(refusal.body) }, {
      statusCode: 409,
      body: '{"error":"sold_out"}',
    });
  });

  test('cartão inválido vira 422 {"error":"invalid_request"}', () => {
    const refusal = purchaseRefusal('invalid_card');

    assert.deepEqual({ statusCode: refusal.statusCode, body: JSON.stringify(refusal.body) }, {
      statusCode: 422,
      body: '{"error":"invalid_request"}',
    });
  });
});

describe('PARTNER_ERRORS', () => {
  test('cada corpo de erro é exatamente {"error":"<código do contrato>"}', () => {
    assert.deepEqual(
      Object.fromEntries(Object.entries(PARTNER_ERRORS).map(([key, body]) => [key, JSON.stringify(body)])),
      {
        unauthorized: '{"error":"unauthorized"}',
        invalidRequest: '{"error":"invalid_request"}',
        eventNotAvailable: '{"error":"event_not_available"}',
        soldOut: '{"error":"sold_out"}',
        ticketNotFound: '{"error":"ticket_not_found"}',
        internalError: '{"error":"internal_error"}',
      },
    );
  });
});
