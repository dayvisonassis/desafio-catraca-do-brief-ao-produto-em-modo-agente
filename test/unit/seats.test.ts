import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { availableSeats } from '../../src/tickets/seats.ts';

describe('availableSeats', () => {
  test('é a lotação menos as vagas ocupadas, em evento publicado ou rascunho', () => {
    assert.equal(availableSeats({ capacity: 2, status: 'published' }, 1), 1);
    assert.equal(availableSeats({ capacity: 2, status: 'published' }, 0), 2);
    assert.equal(availableSeats({ capacity: 5, status: 'draft' }, 3), 2);
  });

  test('é zero quando as ocupadas igualam a lotação', () => {
    assert.equal(availableSeats({ capacity: 2, status: 'published' }, 2), 0);
  });

  test('nunca é negativo: ocupadas acima da lotação dão zero', () => {
    assert.equal(availableSeats({ capacity: 5, status: 'published' }, 7), 0);
  });

  test('é zero em evento cancelado, com ou sem vagas ocupadas', () => {
    assert.equal(availableSeats({ capacity: 5, status: 'cancelled' }, 0), 0);
    assert.equal(availableSeats({ capacity: 5, status: 'cancelled' }, 2), 0);
  });
});
