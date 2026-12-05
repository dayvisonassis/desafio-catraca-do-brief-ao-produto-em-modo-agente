import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatBRL, formatPriceInput, parsePriceToCents } from '../../src/lib/money.ts';

describe('parsePriceToCents', () => {
  test('converte "150" em 15000 centavos', () => {
    assert.equal(parsePriceToCents('150'), 15000);
  });

  test('converte "150,00" (vírgula decimal) em 15000 centavos', () => {
    assert.equal(parsePriceToCents('150,00'), 15000);
  });

  test('converte "150.00" (ponto decimal) em 15000 centavos', () => {
    assert.equal(parsePriceToCents('150.00'), 15000);
  });

  test('aceita o prefixo "R$", com ou sem espaço', () => {
    assert.equal(parsePriceToCents('R$ 150,00'), 15000);
    assert.equal(parsePriceToCents('R$150'), 15000);
  });

  test('completa uma casa decimal com zero ("150,5" → 15050) e lê o menor valor ("0,01" → 1)', () => {
    assert.equal(parsePriceToCents('150,5'), 15050);
    assert.equal(parsePriceToCents('0,01'), 1);
  });

  test('ignora espaços nas pontas', () => {
    assert.equal(parsePriceToCents('  100,00  '), 10000);
  });

  test('devolve null para letras, sinal, mais de duas casas, milhar e formato incompleto', () => {
    for (const value of ['', 'abc', '-10', '10,555', '1.500,00', '150,', ',50', 'R$', '1 500']) {
      assert.equal(parsePriceToCents(value), null, `valor ${JSON.stringify(value)}`);
    }
  });

  test('devolve 0 para "0" e "0,00": o limite mínimo é da validação, não da conversão', () => {
    assert.equal(parsePriceToCents('0'), 0);
    assert.equal(parsePriceToCents('0,00'), 0);
  });
});

describe('formatBRL', () => {
  test('formata centavos como "R$ 100,00", "R$ 350,00", "R$ 0,00" e "R$ 0,05"', () => {
    assert.equal(formatBRL(10000), 'R$ 100,00');
    assert.equal(formatBRL(35000), 'R$ 350,00');
    assert.equal(formatBRL(0), 'R$ 0,00');
    assert.equal(formatBRL(5), 'R$ 0,05');
  });

  test('separa o milhar com ponto', () => {
    assert.equal(formatBRL(150000), 'R$ 1.500,00');
    assert.equal(formatBRL(10000000), 'R$ 100.000,00');
    assert.equal(formatBRL(123456789), 'R$ 1.234.567,89');
  });

  test('usa espaço comum (U+0020) depois de "R$", nunca o espaço não separável', () => {
    const formatted = formatBRL(35000);

    assert.equal(formatted.charCodeAt(2), 0x20);
    assert.equal(formatted.includes(' '), false);
  });
});

describe('formatPriceInput', () => {
  test('devolve o valor do campo de preço sem "R$" e sem milhar', () => {
    assert.equal(formatPriceInput(15000), '150,00');
    assert.equal(formatPriceInput(150000), '1500,00');
    assert.equal(formatPriceInput(15050), '150,50');
    assert.equal(formatPriceInput(5), '0,05');
  });
});
