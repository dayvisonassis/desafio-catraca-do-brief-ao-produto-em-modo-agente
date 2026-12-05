import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isId, newId, type RandomSource } from '../../src/lib/ids.ts';

/** Fonte determinística: devolve os bytes dados e anota o tamanho que cada chamada pediu. */
function fixedSource(bytes: number[]): { source: RandomSource; requested: number[] } {
  const requested: number[] = [];
  const source: RandomSource = (size) => {
    requested.push(size);
    return Buffer.from(bytes);
  };
  return { source, requested };
}

describe('newId', () => {
  test('usa o prefixo e transforma os bytes 0..15 em abcdefghijklmnop', () => {
    const { source } = fixedSource([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

    assert.equal(newId('usr', source), 'usr_abcdefghijklmnop');
  });

  test('pede 16 bytes à fonte', () => {
    const { source, requested } = fixedSource([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

    newId('ses', source);

    assert.deepEqual(requested, [16]);
  });

  test('usa os 5 bits baixos de cada byte', () => {
    // byte & 31 → índice em 'abcdefghijklmnopqrstuvwxyz234567': 255 → 31 ('7'), 32 → 0 ('a'),
    // 26..31 → '2'..'7', 63/95/127/159 → 31 ('7'), 64/96/128/160 → 0 ('a').
    const { source } = fixedSource([255, 32, 26, 27, 28, 29, 30, 31, 63, 64, 95, 96, 127, 128, 159, 160]);

    assert.equal(newId('evt', source), 'evt_7a2345677a7a7a7a');
  });

  // Usa a fonte padrão (randomBytes) de propósito: pedido do despacho e da spec da F01 (seção 7,
  // "newId não repete em 10 000 chamadas"). Ver Notes em docs/F01-…/unit-test.md.
  test('não repete em 10 000 chamadas com a fonte padrão', () => {
    const ids = new Set<string>();

    for (let call = 0; call < 10_000; call += 1) {
      ids.add(newId('usr'));
    }

    assert.equal(ids.size, 10_000);
  });
});

describe('isId', () => {
  test('aceita o prefixo seguido de 16 caracteres do alfabeto de newId', () => {
    assert.equal(isId('evt', 'evt_abcdefghijklmnop'), true);
    assert.equal(isId('evt', 'evt_7a2345677a7a7a7a'), true);
  });

  test('recusa outro prefixo e o prefixo sem o sublinhado', () => {
    assert.equal(isId('evt', 'usr_abcdefghijklmnop'), false);
    assert.equal(isId('evt', 'evtabcdefghijklmnopq'), false);
  });

  test('recusa parte aleatória com 15 ou 17 caracteres, ou vazia', () => {
    assert.equal(isId('evt', 'evt_abcdefghijklmno'), false);
    assert.equal(isId('evt', 'evt_abcdefghijklmnopq'), false);
    assert.equal(isId('evt', 'evt_'), false);
    assert.equal(isId('evt', ''), false);
  });

  test('recusa caracteres fora de a-z e 2-7 (maiúscula, 0, 1, 8, 9, sublinhado, NUL)', () => {
    for (const bad of ['A', '0', '1', '8', '9', '_', '\u0000']) {
      assert.equal(isId('evt', `evt_abcdefghijklmno${bad}`), false, `caractere ${JSON.stringify(bad)}`);
    }
  });

  test('recusa valor que não é string', () => {
    for (const value of [undefined, null, 123, ['evt_abcdefghijklmnop']]) {
      assert.equal(isId('evt', value), false, `valor ${JSON.stringify(value)}`);
    }
  });
});
