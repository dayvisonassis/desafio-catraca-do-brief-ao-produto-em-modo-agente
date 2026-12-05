import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parsePurchaseBody } from '../../src/partner/validation.ts';

const VALID_CARD = '4000000000000001';

describe('parsePurchaseBody', () => {
  test('aceita e-mail e cartão válidos e normaliza o e-mail (trim e minúsculas)', () => {
    const result = parsePurchaseBody({ buyerEmail: ' Ana@Example.com ', cardNumber: ' 4000000000000001 ' });

    assert.deepEqual(result, { ok: true, value: { buyerEmail: 'ana@example.com', cardNumber: '4000000000000001' } });
  });

  test('ignora campos extras e devolve só buyerEmail e cardNumber', () => {
    const result = parsePurchaseBody({ buyerEmail: 'ana@example.com', cardNumber: VALID_CARD, x: 1, status: 'confirmed' });

    assert.deepEqual(result, { ok: true, value: { buyerEmail: 'ana@example.com', cardNumber: VALID_CARD } });
  });

  test('recusa campo faltando ou nulo', () => {
    const bodies = [
      { cardNumber: VALID_CARD },
      { buyerEmail: 'ana@example.com' },
      { buyerEmail: null, cardNumber: VALID_CARD },
      { buyerEmail: 'ana@example.com', cardNumber: null },
      {},
    ];
    for (const body of bodies) {
      assert.deepEqual(parsePurchaseBody(body), { ok: false }, `corpo ${JSON.stringify(body)}`);
    }
  });

  test('recusa e-mail mal formado, com caractere de controle ou que não é texto', () => {
    const emails: unknown[] = ['ana', 'ana@', 'ana@example', 'a b@c.d', '', '   ', 'ana\u0000@example.com', 'ana@exa\nmple.com', 42, true];
    for (const buyerEmail of emails) {
      assert.deepEqual(parsePurchaseBody({ buyerEmail, cardNumber: VALID_CARD }), { ok: false }, `e-mail ${JSON.stringify(buyerEmail)}`);
    }
  });

  test('aceita e-mail de 254 caracteres e recusa o de 255', () => {
    const domain = '@example.com'; // 12 caracteres
    const email254 = `${'a'.repeat(242)}${domain}`;
    const email255 = `${'a'.repeat(243)}${domain}`;

    assert.deepEqual(parsePurchaseBody({ buyerEmail: email254, cardNumber: VALID_CARD }), {
      ok: true,
      value: { buyerEmail: email254, cardNumber: VALID_CARD },
    });
    assert.deepEqual(parsePurchaseBody({ buyerEmail: email255, cardNumber: VALID_CARD }), { ok: false });
  });

  test('recusa cartão que não é texto de exatamente 16 dígitos', () => {
    const cards: unknown[] = [
      '123',
      '400000000000000',
      '40000000000000011',
      '4000abcd00000001',
      '4000 0000 0000 0001',
      '4000-0000-0000-0001',
      '',
      4000000000000001,
      ['4000000000000001'],
    ];
    for (const cardNumber of cards) {
      assert.deepEqual(
        parsePurchaseBody({ buyerEmail: 'ana@example.com', cardNumber }),
        { ok: false },
        `cartão ${JSON.stringify(cardNumber)}`,
      );
    }
  });

  test('recusa corpo que não é objeto JSON', () => {
    for (const body of [undefined, null, [], [{ buyerEmail: 'ana@example.com', cardNumber: VALID_CARD }], 'texto', 42, true]) {
      assert.deepEqual(parsePurchaseBody(body), { ok: false }, `corpo ${JSON.stringify(body)}`);
    }
  });
});
