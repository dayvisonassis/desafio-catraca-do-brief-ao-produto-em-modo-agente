import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { formatDateTime, parseStartsAt, toDateTimeLocalValue, toIsoWithOffset } from '../../src/lib/datetime.ts';

// Horário de São Paulo = UTC−03:00 fixo (spec da F02, seção 3): 21:00 local = 00:00 UTC do dia seguinte.

describe('parseStartsAt', () => {
  test('interpreta o valor do datetime-local (AAAA-MM-DDTHH:MM) no horário de São Paulo', () => {
    assert.equal(parseStartsAt('2026-12-05T21:00')?.toISOString(), '2026-12-06T00:00:00.000Z');
  });

  test('aceita segundos (AAAA-MM-DDTHH:MM:SS)', () => {
    assert.equal(parseStartsAt('2026-12-05T21:00:30')?.toISOString(), '2026-12-06T00:00:30.000Z');
  });

  test('aceita DD/MM/AAAA HH:MM', () => {
    assert.equal(parseStartsAt('05/12/2026 21:00')?.toISOString(), '2026-12-06T00:00:00.000Z');
  });

  test('ignora espaços nas pontas', () => {
    assert.equal(parseStartsAt('  2026-12-05T21:00  ')?.toISOString(), '2026-12-06T00:00:00.000Z');
  });

  test('aceita os limites do relógio e o 29/02 de ano bissexto', () => {
    assert.equal(parseStartsAt('2026-12-05T23:59:59')?.toISOString(), '2026-12-06T02:59:59.000Z');
    assert.equal(parseStartsAt('2026-12-05T00:00')?.toISOString(), '2026-12-05T03:00:00.000Z');
    assert.equal(parseStartsAt('2028-02-29T10:00')?.toISOString(), '2028-02-29T13:00:00.000Z');
  });

  test('devolve null para formato desconhecido', () => {
    for (const value of ['', 'amanhã', '2026-12-05', '2026-12-05 21:00', '5/12/2026 21:00', '2026-12-05T21h00']) {
      assert.equal(parseStartsAt(value), null, `valor ${JSON.stringify(value)}`);
    }
  });

  test('devolve null para data que não existe no calendário', () => {
    for (const value of [
      '2026-02-31T10:00',
      '2026-02-29T10:00',
      '2026-13-01T10:00',
      '2026-00-10T10:00',
      '2026-12-00T10:00',
      '31/02/2026 10:00',
    ]) {
      assert.equal(parseStartsAt(value), null, `valor ${JSON.stringify(value)}`);
    }
  });

  test('devolve null para hora, minuto ou segundo fora da faixa', () => {
    for (const value of ['2026-12-05T24:00', '2026-12-05T21:60', '2026-12-05T21:00:60']) {
      assert.equal(parseStartsAt(value), null, `valor ${JSON.stringify(value)}`);
    }
  });

  test('devolve null para ano de 0 a 99 (que o Date levaria para 1900+)', () => {
    assert.equal(parseStartsAt('0026-12-05T21:00'), null);
  });
});

describe('formatDateTime', () => {
  test('formata como DD/MM/AAAA HH:MM no horário de São Paulo', () => {
    assert.equal(formatDateTime(new Date('2026-12-06T00:00:00Z')), '05/12/2026 21:00');
  });

  test('completa dia, mês, hora e minuto com zero à esquerda, inclusive na virada do ano', () => {
    assert.equal(formatDateTime(new Date('2027-01-01T03:05:00Z')), '01/01/2027 00:05');
  });
});

describe('toDateTimeLocalValue', () => {
  test('devolve o valor do campo datetime-local no horário de São Paulo', () => {
    assert.equal(toDateTimeLocalValue(new Date('2026-12-06T00:00:00Z')), '2026-12-05T21:00');
  });

  test('completa com zero à esquerda, inclusive na virada do ano', () => {
    assert.equal(toDateTimeLocalValue(new Date('2027-01-01T03:05:00Z')), '2027-01-01T00:05');
  });
});

describe('toIsoWithOffset', () => {
  test('formata em ISO 8601 no horário de São Paulo, com segundos e -03:00', () => {
    assert.equal(toIsoWithOffset(new Date('2026-12-06T00:00:00Z')), '2026-12-05T21:00:00-03:00');
  });

  test('completa com zeros, vira o dia e o ano e descarta os milissegundos', () => {
    assert.equal(toIsoWithOffset(new Date('2027-01-01T02:59:59.999Z')), '2026-12-31T23:59:59-03:00');
    assert.equal(toIsoWithOffset(new Date('2027-03-01T03:05:09Z')), '2027-03-01T00:05:09-03:00');
  });

  test('volta ao mesmo instante quando lido de novo', () => {
    const startsAt = parseStartsAt('2027-01-05T21:00');
    assert.ok(startsAt);

    assert.equal(new Date(toIsoWithOffset(startsAt)).getTime(), new Date('2027-01-06T00:00:00Z').getTime());
  });
});
