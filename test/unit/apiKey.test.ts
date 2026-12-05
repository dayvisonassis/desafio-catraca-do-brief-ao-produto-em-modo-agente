import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hashPartnerKey } from '../../src/partner/apiKey.ts';

describe('hashPartnerKey', () => {
  test('devolve o SHA-256 em hexadecimal da chave da seed', () => {
    // Calculado fora do código: printf %s catraca-parceiro-local | sha256sum
    const expected = '2cf111c6c74518adc4b3c000877340f33282c6a6479a0a0c3b51522d036112c8';

    assert.equal(hashPartnerKey('catraca-parceiro-local'), expected);
  });
});
