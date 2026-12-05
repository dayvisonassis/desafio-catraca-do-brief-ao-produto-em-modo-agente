import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { safeNext } from '../../src/lib/redirect.ts';

describe('safeNext', () => {
  test('devolve sem mudança um caminho relativo', () => {
    assert.equal(safeNext('/eventos/x'), '/eventos/x');
  });

  test('mantém a query string de um caminho relativo', () => {
    assert.equal(safeNext('/meus-ingressos?aba=1'), '/meus-ingressos?aba=1');
  });

  test('troca por / um caminho que começa com //', () => {
    assert.equal(safeNext('//x'), '/');
  });

  test('troca por / uma URL absoluta', () => {
    assert.equal(safeNext('http://x'), '/');
  });

  test('troca por / uma string vazia', () => {
    assert.equal(safeNext(''), '/');
  });

  test('troca por / um caminho com barra invertida', () => {
    assert.equal(safeNext('/\\evil.com'), '/');
  });

  test('troca por / um valor que não é texto', () => {
    assert.equal(safeNext(undefined), '/');
    assert.equal(safeNext(['/eventos/x']), '/');
  });

  // Spec, seção 3 (Assumptions): só caminho relativo. O parser de URL do navegador descarta
  // tabulação e quebras de linha, e "/\t/evil.com" viraria "//evil.com", outra origem.
  test('troca por / um caminho com tabulação, quebra de linha ou retorno de carro', () => {
    assert.equal(safeNext('/\t/evil.com'), '/');
    assert.equal(safeNext('/\n/evil.com'), '/');
    assert.equal(safeNext('/\r/evil.com'), '/');
  });

  test('troca por / um caminho com caractere de controle nos limites da faixa (U+0000, U+001F, U+007F)', () => {
    assert.equal(safeNext('/eventos\u0000'), '/');
    assert.equal(safeNext('/eventos\u001f'), '/');
    assert.equal(safeNext('/eventos\u007f'), '/');
  });
});
