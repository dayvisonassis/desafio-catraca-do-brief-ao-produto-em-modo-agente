import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseEventForm } from '../../src/events/validation.ts';

// Mensagens exatas da spec da F02 (seção 5, "Erros de campo"); as de data, lotação e preço vêm do PRD.
const MSG = {
  name: 'Informe o nome do evento',
  nameTooLong: 'O nome pode ter até 120 caracteres',
  startsAt: 'Informe a data e hora de início',
  startsAtPast: 'A data de início precisa estar no futuro',
  venue: 'Informe o local',
  venueTooLong: 'O local pode ter até 200 caracteres',
  capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
  capacityTooHigh: 'A lotação pode ser de no máximo 100.000',
  price: 'O preço precisa ser maior que zero',
  priceTooHigh: 'O preço pode ser de no máximo R$ 100.000,00',
};

// Relógio fixo: 2026-12-05 12:00 UTC = 05/12/2026 09:00 em São Paulo (UTC−03:00).
const NOW = new Date('2026-12-05T12:00:00.000Z');

/** Formulário válido novo a cada chamada; `overrides` troca campos. */
function form(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nome: 'Jazz no Porão',
    inicio: '2027-01-05T21:00',
    local: 'Bar do Zé',
    lotacao: '2',
    preco: '100,00',
    ...overrides,
  };
}

/** Mensagem de erro do campo, ou `undefined` se o formulário foi aceito ou o campo não tem erro. */
function errorOf(body: Record<string, unknown>, field: 'nome' | 'inicio' | 'local' | 'lotacao' | 'preco') {
  const result = parseEventForm(body, NOW);
  return result.ok ? undefined : result.errors[field];
}

describe('parseEventForm', () => {
  test('aceita um evento válido e devolve os campos convertidos', () => {
    const result = parseEventForm(form(), NOW);

    assert.deepEqual(result, {
      ok: true,
      value: {
        name: 'Jazz no Porão',
        startsAt: new Date('2027-01-06T00:00:00.000Z'),
        venue: 'Bar do Zé',
        capacity: 2,
        priceCents: 10000,
      },
    });
  });

  test('tira os espaços das pontas de nome, local e lotação', () => {
    const result = parseEventForm(form({ nome: '  Jazz  ', local: '  Bar  ', lotacao: ' 2 ' }), NOW);

    assert.deepEqual(result.ok && [result.value.name, result.value.venue, result.value.capacity], ['Jazz', 'Bar', 2]);
  });

  test('recusa data de início no passado e devolve os valores como foram digitados', () => {
    const body = form({ nome: '  Jazz  ', inicio: '2026-12-04T21:00' });

    const result = parseEventForm(body, NOW);

    assert.deepEqual(result, {
      ok: false,
      errors: { inicio: MSG.startsAtPast },
      values: { nome: '  Jazz  ', inicio: '2026-12-04T21:00', local: 'Bar do Zé', lotacao: '2', preco: '100,00' },
    });
  });

  test('recusa data de início igual ao instante atual e aceita um minuto depois', () => {
    assert.equal(errorOf(form({ inicio: '2026-12-05T09:00' }), 'inicio'), MSG.startsAtPast);
    assert.equal(parseEventForm(form({ inicio: '2026-12-05T09:01' }), NOW).ok, true);
  });

  test('recusa data vazia ou em formato desconhecido com "Informe a data e hora de início"', () => {
    for (const inicio of ['', '   ', 'amanhã', '2026-02-31T10:00']) {
      assert.equal(errorOf(form({ inicio }), 'inicio'), MSG.startsAt, `inicio ${JSON.stringify(inicio)}`);
    }
  });

  test('recusa lotação vazia, zero, negativa ou não inteira', () => {
    for (const lotacao of ['', '0', '-1', '2.5', '2,5', 'abc']) {
      assert.equal(errorOf(form({ lotacao }), 'lotacao'), MSG.capacity, `lotacao ${JSON.stringify(lotacao)}`);
    }
  });

  test('aceita lotação de 1 a 100.000 e recusa 100.001 com a mensagem de máximo', () => {
    const one = parseEventForm(form({ lotacao: '1' }), NOW);
    const max = parseEventForm(form({ lotacao: '100000' }), NOW);

    assert.equal(one.ok && one.value.capacity, 1);
    assert.equal(max.ok && max.value.capacity, 100000);
    assert.equal(errorOf(form({ lotacao: '100001' }), 'lotacao'), MSG.capacityTooHigh);
  });

  test('recusa preço vazio, zero, negativo ou mal formado', () => {
    for (const preco of ['', '0', '0,00', '-10', 'abc', '10,555', '1.500,00']) {
      assert.equal(errorOf(form({ preco }), 'preco'), MSG.price, `preco ${JSON.stringify(preco)}`);
    }
  });

  test('aceita o preço como "150", "150,00" e "150.00", gravando 15000 centavos nos três', () => {
    for (const preco of ['150', '150,00', '150.00']) {
      const result = parseEventForm(form({ preco }), NOW);

      assert.equal(result.ok && result.value.priceCents, 15000, `preco ${JSON.stringify(preco)}`);
    }
  });

  test('aceita preço de R$ 0,01 a R$ 100.000,00 e recusa R$ 100.000,01 com a mensagem de máximo', () => {
    const min = parseEventForm(form({ preco: '0,01' }), NOW);
    const max = parseEventForm(form({ preco: '100000,00' }), NOW);

    assert.equal(min.ok && min.value.priceCents, 1);
    assert.equal(max.ok && max.value.priceCents, 10_000_000);
    assert.equal(errorOf(form({ preco: '100000,01' }), 'preco'), MSG.priceTooHigh);
  });

  test('recusa nome vazio, só com espaços ou com caractere de controle', () => {
    for (const nome of ['', '   ', 'Jazz\u0000Porão', 'Jazz\u001fPorão']) {
      assert.equal(errorOf(form({ nome }), 'nome'), MSG.name, `nome ${JSON.stringify(nome)}`);
    }
  });

  test('aceita nome de 120 caracteres (contados como o Postgres conta) e recusa 121', () => {
    const ascii = parseEventForm(form({ nome: 'a'.repeat(120) }), NOW);
    // 120 emojis ocupam 240 unidades UTF-16, mas são 120 caracteres para o varchar(120).
    const emoji = parseEventForm(form({ nome: '🎷'.repeat(120) }), NOW);

    assert.equal(ascii.ok && ascii.value.name, 'a'.repeat(120));
    assert.equal(emoji.ok && emoji.value.name, '🎷'.repeat(120));
    assert.equal(errorOf(form({ nome: 'a'.repeat(121) }), 'nome'), MSG.nameTooLong);
  });

  test('recusa local vazio ou com caractere de controle, aceita 200 caracteres e recusa 201', () => {
    for (const local of ['', '   ', 'Bar\u0000Zé']) {
      assert.equal(errorOf(form({ local }), 'local'), MSG.venue, `local ${JSON.stringify(local)}`);
    }
    const max = parseEventForm(form({ local: 'b'.repeat(200) }), NOW);

    assert.equal(max.ok && max.value.venue, 'b'.repeat(200));
    assert.equal(errorOf(form({ local: 'b'.repeat(201) }), 'local'), MSG.venueTooLong);
  });

  test('com todos os campos ausentes ou de outro tipo, devolve as cinco mensagens e valores vazios', () => {
    const result = parseEventForm({ nome: ['a', 'b'], lotacao: 2, preco: null }, NOW);

    assert.deepEqual(result, {
      ok: false,
      errors: { nome: MSG.name, inicio: MSG.startsAt, local: MSG.venue, lotacao: MSG.capacity, preco: MSG.price },
      values: { nome: '', inicio: '', local: '', lotacao: '', preco: '' },
    });
  });
});
