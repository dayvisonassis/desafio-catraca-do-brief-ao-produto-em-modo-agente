import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadConfig, readGatewayDelayFactor } from '../../src/config.ts';

const VAR = 'CATRACA_GATEWAY_DELAY_FACTOR';
const DATABASE_URL = 'postgres://catraca:catraca@db:5432/catraca';

describe('readGatewayDelayFactor', () => {
  test('usa 1 quando a variável não existe', () => {
    assert.equal(readGatewayDelayFactor({}), 1);
  });

  test('usa 1 quando a variável está vazia ou só com espaços', () => {
    assert.equal(readGatewayDelayFactor({ [VAR]: '' }), 1);
    assert.equal(readGatewayDelayFactor({ [VAR]: '   ' }), 1);
  });

  test('aceita valores em (0, 1], como 0.05, 0.5 com espaços e 1', () => {
    assert.equal(readGatewayDelayFactor({ [VAR]: '0.05' }), 0.05);
    assert.equal(readGatewayDelayFactor({ [VAR]: ' 0.5 ' }), 0.5);
    assert.equal(readGatewayDelayFactor({ [VAR]: '1' }), 1);
  });

  test('recusa 0, negativo e acima de 1 com erro que nomeia a variável', () => {
    for (const value of ['0', '-0.5', '1.0001', '2']) {
      assert.throws(() => readGatewayDelayFactor({ [VAR]: value }), /CATRACA_GATEWAY_DELAY_FACTOR inválida/, `valor ${value}`);
    }
  });

  test('recusa valor não numérico com erro que nomeia a variável', () => {
    for (const value of ['abc', '0,05', 'NaN', 'Infinity']) {
      assert.throws(() => readGatewayDelayFactor({ [VAR]: value }), /CATRACA_GATEWAY_DELAY_FACTOR inválida/, `valor ${value}`);
    }
  });

  test('recusa hexadecimal, expoente e sinal, que não são decimal simples', () => {
    for (const value of ['0x1', '1e-2', '+0.5', '.5.5']) {
      assert.throws(() => readGatewayDelayFactor({ [VAR]: value }), /CATRACA_GATEWAY_DELAY_FACTOR inválida/, `valor ${value}`);
    }
  });

  test('aceita a forma decimal com ponto no início ou no fim (".5" e "1.")', () => {
    assert.equal(readGatewayDelayFactor({ [VAR]: '.5' }), 0.5);
    assert.equal(readGatewayDelayFactor({ [VAR]: '1.' }), 1);
  });
});

describe('loadConfig', () => {
  test('lê o banco, a porta 3000 por padrão e o fator 1 sem a variável', () => {
    assert.deepEqual(loadConfig({ DATABASE_URL }), { databaseUrl: DATABASE_URL, port: 3000, gatewayDelayFactor: 1 });
  });

  test('lê a porta e o fator de atraso do ambiente', () => {
    assert.deepEqual(loadConfig({ DATABASE_URL, PORT: '8080', [VAR]: '0.05' }), {
      databaseUrl: DATABASE_URL,
      port: 8080,
      gatewayDelayFactor: 0.05,
    });
  });

  test('falha ao subir com fator de atraso inválido, nomeando a variável', () => {
    assert.throws(() => loadConfig({ DATABASE_URL, [VAR]: '2' }), /CATRACA_GATEWAY_DELAY_FACTOR inválida: 2/);
  });

  test('falha sem DATABASE_URL', () => {
    assert.throws(() => loadConfig({}), /DATABASE_URL não está definida/);
  });

  test('falha com porta que não é inteiro positivo', () => {
    for (const port of ['0', '-1', '3000.5', 'abc']) {
      assert.throws(() => loadConfig({ DATABASE_URL, PORT: port }), /PORT inválida/, `porta ${port}`);
    }
  });
});
