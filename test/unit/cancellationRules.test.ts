import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CANCELLATION_LABELS, CANCELLATION_MESSAGES, canCancel } from '../../src/cancellation/rules.ts';

describe('canCancel', () => {
  test('canCancel só aceita evento publicado', () => {
    // R11 e spec da F07, A2: rascunho não oferece a ação; cancelado não é cancelado de novo.
    assert.equal(canCancel('draft'), false);
    assert.equal(canCancel('published'), true);
    assert.equal(canCancel('cancelled'), false);
  });
});

describe('textos do cancelamento', () => {
  test('os textos do cancelamento são os do PRD', () => {
    assert.equal(CANCELLATION_LABELS.title, 'Cancelamento');
    assert.equal(CANCELLATION_LABELS.cancel, 'Cancelar evento');
    assert.equal(CANCELLATION_LABELS.confirm, 'Confirmar cancelamento');
    assert.deepEqual(CANCELLATION_MESSAGES, {
      notPublished: 'Só eventos publicados podem ser cancelados',
      done: 'Evento cancelado',
    });
  });

  test('os textos que a spec define (A4) são exatos, e a nota de cancelado não contém Evento cancelado', () => {
    assert.equal(CANCELLATION_LABELS.back, 'Voltar sem cancelar');
    assert.equal(
      CANCELLATION_LABELS.explanation,
      'O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados.',
    );
    assert.equal(CANCELLATION_LABELS.prompt, 'Confirma o cancelamento deste evento? Não será possível desfazer.');
    assert.equal(CANCELLATION_LABELS.cancelledNote, 'Este evento foi cancelado. O cancelamento não pode ser desfeito.');
    assert.equal(CANCELLATION_LABELS.cancelledNote.includes('Evento cancelado'), false);
  });
});
