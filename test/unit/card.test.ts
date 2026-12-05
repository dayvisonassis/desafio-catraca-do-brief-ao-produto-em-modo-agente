import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CARD_MESSAGE, cardLast4, isValidCardNumber } from '../../src/tickets/card.ts';

describe('isValidCardNumber', () => {
  test('aceita exatamente 16 dígitos, inclusive com espaços nas pontas', () => {
    assert.equal(isValidCardNumber('4000000000000001'), true);
    assert.equal(isValidCardNumber('  4000000000000001  '), true);
    assert.equal(isValidCardNumber('\t4000000000000003\n'), true);
  });

  test('recusa 15 e 17 dígitos, número curto, letras, espaços ou hífens no meio e vazio', () => {
    const invalid = [
      '123',
      '400000000000000',
      '40000000000000011',
      '4000abcd00000001',
      '4000 0000 0000 0001',
      '4000-0000-0000-0001',
      '',
      '   ',
    ];
    for (const value of invalid) {
      assert.equal(isValidCardNumber(value), false, `cartão ${JSON.stringify(value)}`);
    }
  });

  test('recusa dígitos fora de 0-9 (árabe-índicos e de largura total)', () => {
    assert.equal(isValidCardNumber('٤٠٠٠٠٠٠٠٠٠٠٠٠٠٠١'), false);
    assert.equal(isValidCardNumber('４０００００００００００００００１'), false);
  });

  test('recusa valor que não é texto', () => {
    for (const value of [undefined, null, 4000000000000001, ['4000000000000001'], { cartao: '4000000000000001' }]) {
      assert.equal(isValidCardNumber(value), false, `valor ${JSON.stringify(value)}`);
    }
  });
});

describe('cardLast4', () => {
  test('devolve os 4 últimos dígitos, depois de tirar os espaços das pontas', () => {
    assert.equal(cardLast4('4000000000000003'), '0003');
    assert.equal(cardLast4(' 4000000000000004  '), '0004');
  });
});

describe('CARD_MESSAGE', () => {
  test('é a mensagem da spec para cartão sem 16 dígitos', () => {
    assert.equal(CARD_MESSAGE, 'O número do cartão precisa ter 16 dígitos');
  });
});
