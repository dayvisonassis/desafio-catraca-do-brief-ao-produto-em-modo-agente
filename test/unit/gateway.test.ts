import assert from 'node:assert/strict';
import { afterEach, describe, mock, test } from 'node:test';
import { decidePayment, sweepIntervalMs } from '../../src/tickets/gateway.ts';

/** Sorteio fixo (o gateway recebe a fonte de aleatoriedade como argumento). */
const always = (value: number) => () => value;

/** Logo abaixo de 1: o maior valor que `Math.random` pode devolver, na prática. */
const ALMOST_ONE = 0.999999;

afterEach(() => {
  mock.restoreAll();
});

describe('decidePayment', () => {
  test('segue o final do cartão: 0001 e 0003 aprovam, 0002, 0004 e qualquer outro recusam', () => {
    const outcomes = ['4000000000000001', '4000000000000002', '4000000000000003', '4000000000000004', '4000000000000009', '4000000000001001'].map(
      (card) => decidePayment(card, always(0.5), 1).outcome,
    );

    assert.deepEqual(outcomes, ['approved', 'declined', 'approved', 'declined', 'declined', 'declined']);
  });

  test('sorteia o atraso rápido (finais 0001, 0002 e outro) entre 2000 e 4500 ms', () => {
    for (const card of ['4000000000000001', '4000000000000002', '4000000000000009']) {
      assert.equal(decidePayment(card, always(0), 1).delayMs, 2000, `sorteio 0, ${card}`);
      assert.equal(decidePayment(card, always(0.5), 1).delayMs, 3250, `sorteio 0,5, ${card}`);
      assert.equal(decidePayment(card, always(ALMOST_ONE), 1).delayMs, 4500, `sorteio ~1, ${card}`);
    }
  });

  test('sorteia o atraso lento (finais 0003 e 0004) entre 30000 e 40000 ms', () => {
    for (const card of ['4000000000000003', '4000000000000004']) {
      assert.equal(decidePayment(card, always(0), 1).delayMs, 30000, `sorteio 0, ${card}`);
      assert.equal(decidePayment(card, always(0.5), 1).delayMs, 35000, `sorteio 0,5, ${card}`);
      assert.equal(decidePayment(card, always(ALMOST_ONE), 1).delayMs, 40000, `sorteio ~1, ${card}`);
    }
  });

  test('multiplica o atraso pelo fator: com 0.05, rápido de 100 a 225 ms e lento de 1500 a 2000 ms', () => {
    assert.equal(decidePayment('4000000000000001', always(0), 0.05).delayMs, 100);
    assert.equal(decidePayment('4000000000000001', always(ALMOST_ONE), 0.05).delayMs, 225);
    assert.equal(decidePayment('4000000000000003', always(0), 0.05).delayMs, 1500);
    assert.equal(decidePayment('4000000000000003', always(ALMOST_ONE), 0.05).delayMs, 2000);
  });

  test('sem sorteio nem fator, usa Math.random e o fator 1', () => {
    mock.method(Math, 'random', () => 0.5);

    assert.deepEqual(decidePayment('4000000000000001'), { outcome: 'approved', delayMs: 3250 });
  });

  test('ignora espaços nas pontas do cartão ao ler o final', () => {
    assert.deepEqual(decidePayment('  4000000000000003 ', always(0), 1), { outcome: 'approved', delayMs: 30000 });
  });
});

describe('sweepIntervalMs', () => {
  test('é 200 ms no fator 1 (e sem fator) e escala com o fator', () => {
    assert.equal(sweepIntervalMs(1), 200);
    assert.equal(sweepIntervalMs(), 200);
    assert.equal(sweepIntervalMs(0.5), 100);
    assert.equal(sweepIntervalMs(0.2), 40);
  });

  test('nunca fica abaixo de 20 ms', () => {
    assert.equal(sweepIntervalMs(0.05), 20);
    assert.equal(sweepIntervalMs(0.01), 20);
    assert.equal(sweepIntervalMs(0.001), 20);
  });
});
