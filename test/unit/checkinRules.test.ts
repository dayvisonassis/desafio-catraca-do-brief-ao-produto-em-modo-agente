import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CHECKIN_MESSAGES, decideCheckin, normalizeTicketCode } from '../../src/checkin/rules.ts';
import type { EventStatus } from '../../src/events/types.ts';
import type { TicketStatus } from '../../src/tickets/types.ts';

describe('CHECKIN_MESSAGES', () => {
  test('CHECKIN_MESSAGES traz os textos exatos da R10 e o do código vazio', () => {
    // Textos da R10 (brief) e da spec da F05, seção 5.
    assert.deepEqual(CHECKIN_MESSAGES, {
      invalid: 'Ingresso inválido para este evento',
      cancelled: 'Evento cancelado',
      not_confirmed: 'Ingresso não confirmado',
      already_used: 'Ingresso já utilizado',
      admitted: 'Entrada liberada',
      empty: 'Informe o código do ingresso',
    });
  });
});

describe('normalizeTicketCode', () => {
  test('normalizeTicketCode tira os espaços das pontas e passa para maiúsculas', () => {
    assert.equal(normalizeTicketCode('  k7q2m9xa  '), 'K7Q2M9XA');
    assert.equal(normalizeTicketCode('\tK7Q2m9xa\n'), 'K7Q2M9XA');
  });

  test('normalizeTicketCode devolve vazio para só espaços e para valor que não é texto', () => {
    for (const raw of ['', '   ', '\t\n', undefined, null, ['A'], ['K7Q2M9XA', 'K7Q2M9XA'], 123]) {
      assert.equal(normalizeTicketCode(raw), '', `valor ${JSON.stringify(raw)}`);
    }
  });

  test('normalizeTicketCode mantém os espaços do meio (só as pontas são tiradas)', () => {
    // Spec, seção 3 ("Normalização"): quem digita "K7Q2 M9XA" recebe "inválido".
    assert.equal(normalizeTicketCode(' k7q2 m9xa '), 'K7Q2 M9XA');
  });
});

describe('decideCheckin', () => {
  type Row = [ticket: { status: TicketStatus; checkedIn: boolean } | null, event: EventStatus, expected: string];

  test('decideCheckin segue a ordem da R10 em todas as combinações', () => {
    // Expectativas escritas à mão pela lista da R10: 1) sem ingresso → invalid; 2) evento cancelado
    // → cancelled; 3) não confirmado → not_confirmed; 4) com check-in → already_used; 5) admitted.
    const rows: Row[] = [
      [null, 'draft', 'invalid'],
      [null, 'published', 'invalid'],
      [null, 'cancelled', 'invalid'],

      [{ status: 'pending', checkedIn: false }, 'draft', 'not_confirmed'],
      [{ status: 'pending', checkedIn: false }, 'published', 'not_confirmed'],
      [{ status: 'pending', checkedIn: false }, 'cancelled', 'cancelled'],
      [{ status: 'pending', checkedIn: true }, 'draft', 'not_confirmed'],
      [{ status: 'pending', checkedIn: true }, 'published', 'not_confirmed'],
      [{ status: 'pending', checkedIn: true }, 'cancelled', 'cancelled'],

      [{ status: 'confirmed', checkedIn: false }, 'draft', 'admitted'],
      [{ status: 'confirmed', checkedIn: false }, 'published', 'admitted'],
      [{ status: 'confirmed', checkedIn: false }, 'cancelled', 'cancelled'],
      [{ status: 'confirmed', checkedIn: true }, 'draft', 'already_used'],
      [{ status: 'confirmed', checkedIn: true }, 'published', 'already_used'],
      [{ status: 'confirmed', checkedIn: true }, 'cancelled', 'cancelled'],

      [{ status: 'declined', checkedIn: false }, 'draft', 'not_confirmed'],
      [{ status: 'declined', checkedIn: false }, 'published', 'not_confirmed'],
      [{ status: 'declined', checkedIn: false }, 'cancelled', 'cancelled'],
      [{ status: 'declined', checkedIn: true }, 'draft', 'not_confirmed'],
      [{ status: 'declined', checkedIn: true }, 'published', 'not_confirmed'],
      [{ status: 'declined', checkedIn: true }, 'cancelled', 'cancelled'],

      [{ status: 'cancelled', checkedIn: false }, 'draft', 'not_confirmed'],
      [{ status: 'cancelled', checkedIn: false }, 'published', 'not_confirmed'],
      [{ status: 'cancelled', checkedIn: false }, 'cancelled', 'cancelled'],
      [{ status: 'cancelled', checkedIn: true }, 'draft', 'not_confirmed'],
      [{ status: 'cancelled', checkedIn: true }, 'published', 'not_confirmed'],
      [{ status: 'cancelled', checkedIn: true }, 'cancelled', 'cancelled'],

      [{ status: 'refunded', checkedIn: false }, 'draft', 'not_confirmed'],
      [{ status: 'refunded', checkedIn: false }, 'published', 'not_confirmed'],
      [{ status: 'refunded', checkedIn: false }, 'cancelled', 'cancelled'],
      [{ status: 'refunded', checkedIn: true }, 'draft', 'not_confirmed'],
      [{ status: 'refunded', checkedIn: true }, 'published', 'not_confirmed'],
      [{ status: 'refunded', checkedIn: true }, 'cancelled', 'cancelled'],
    ];
    assert.equal(rows.length, 33, '1 sem ingresso × 3 estados + 5 status × 2 × 3 estados');

    for (const [ticket, event, expected] of rows) {
      assert.equal(decideCheckin(ticket, event), expected, `ingresso ${JSON.stringify(ticket)}, evento ${event}`);
    }
  });

  test('código inexistente vem antes de evento cancelado', () => {
    assert.equal(decideCheckin(null, 'cancelled'), 'invalid');
  });

  test('evento cancelado vem antes de ingresso não confirmado e de ingresso já utilizado', () => {
    assert.equal(decideCheckin({ status: 'pending', checkedIn: false }, 'cancelled'), 'cancelled');
    assert.equal(decideCheckin({ status: 'confirmed', checkedIn: true }, 'cancelled'), 'cancelled');
    assert.equal(decideCheckin({ status: 'refunded', checkedIn: false }, 'cancelled'), 'cancelled');
  });

  test('não confirmado vem antes de já utilizado', () => {
    assert.equal(decideCheckin({ status: 'refunded', checkedIn: true }, 'published'), 'not_confirmed');
  });

  test('confirmado sem check-in em evento publicado libera a entrada', () => {
    assert.equal(decideCheckin({ status: 'confirmed', checkedIn: false }, 'published'), 'admitted');
  });
});
