import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RandomSource } from '../../src/lib/ids.ts';
import { newTicketCode, TICKET_CODE_PATTERN } from '../../src/tickets/codes.ts';

/** Fonte determinística: devolve os bytes dados e anota o tamanho que cada chamada pediu. */
function fixedSource(bytes: number[]): { source: RandomSource; requested: number[] } {
  const requested: number[] = [];
  const source: RandomSource = (size) => {
    requested.push(size);
    return Buffer.from(bytes);
  };
  return { source, requested };
}

describe('newTicketCode', () => {
  test('usa 8 caracteres do alfabeto sem 0, O, 1 e I', () => {
    // Alfabeto da spec (seção 3): ABCDEFGHJKLMNPQRSTUVWXYZ23456789 — índice 0 = A … 31 = 9.
    const codes = [
      [0, 1, 2, 3, 4, 5, 6, 7],
      [8, 9, 10, 11, 12, 13, 14, 15],
      [16, 17, 18, 19, 20, 21, 22, 23],
      [24, 25, 26, 27, 28, 29, 30, 31],
    ].map((bytes) => newTicketCode(fixedSource(bytes).source));

    assert.deepEqual(codes, ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ', '23456789']);
  });

  test('pede 8 bytes à fonte', () => {
    const { source, requested } = fixedSource([0, 1, 2, 3, 4, 5, 6, 7]);

    newTicketCode(source);

    assert.deepEqual(requested, [8]);
  });

  test('usa os 5 bits baixos de cada byte', () => {
    // byte & 31: 255 → 31 ('9'), 32 → 0 ('A'), 63 → 31 ('9'), 64 → 0 ('A'), 200 → 8 ('J'),
    // 45 → 13 ('P'), 159 → 31 ('9'), 128 → 0 ('A').
    const { source } = fixedSource([255, 32, 63, 64, 200, 45, 159, 128]);

    assert.equal(newTicketCode(source), '9A9AJP9A');
  });
});

describe('TICKET_CODE_PATTERN', () => {
  test('aceita 8 caracteres do alfabeto e recusa 0, O, 1, I, minúscula, 7 e 9 caracteres', () => {
    assert.equal(TICKET_CODE_PATTERN.test('K7Q2M9XA'), true);
    assert.equal(TICKET_CODE_PATTERN.test('ABCDEFGH'), true);
    for (const code of ['K7Q2M9X0', 'K7Q2M9XO', 'K7Q2M9X1', 'K7Q2M9XI', 'k7q2m9xa', 'K7Q2M9X', 'K7Q2M9XAB', '']) {
      assert.equal(TICKET_CODE_PATTERN.test(code), false, `código ${JSON.stringify(code)}`);
    }
  });
});
