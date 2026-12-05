import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hasControlChars, isValidEmail, parseLogin, parseSignup } from '../../src/auth/validation.ts';

// Mensagens exatas da spec da F01 (seção 5, "Cadastro de participante").
const NAME_MESSAGE = 'Informe seu nome';
const EMAIL_MESSAGE = 'Informe um e-mail válido';
const PASSWORD_MESSAGE = 'A senha precisa ter pelo menos 6 caracteres';

// Caracteres de controle de amostra: NUL (U+0000), tabulação (U+0009) e os dois limites da faixa
// recusada, U+001F e U+007F. Nos testes eles ficam no meio do valor, porque o trim remove
// tabulação e quebras de linha das pontas.
const CONTROL_SAMPLES = ['\u0000', '\t', '\u001f', '\u007f'];

describe('isValidEmail', () => {
  test('aceita um e-mail bem formado', () => {
    assert.equal(isValidEmail('ana@example.com'), true);
  });

  test('recusa um e-mail sem domínio depois do @', () => {
    assert.equal(isValidEmail('ana@'), false);
  });

  test('recusa um e-mail com espaço', () => {
    assert.equal(isValidEmail('ana souza@example.com'), false);
  });

  test('recusa um e-mail cujo domínio não tem ponto', () => {
    assert.equal(isValidEmail('ana@example'), false);
  });

  test('aceita um e-mail com exatamente 254 caracteres', () => {
    // 242 + '@example.com' (12) = 254
    const email = `${'a'.repeat(242)}@example.com`;

    assert.equal(isValidEmail(email), true);
  });

  test('recusa um e-mail com 255 caracteres', () => {
    // 243 + '@example.com' (12) = 255
    const email = `${'a'.repeat(243)}@example.com`;

    assert.equal(isValidEmail(email), false);
  });

  test('recusa um e-mail com caractere de controle (NUL, tabulação, U+001F, U+007F)', () => {
    for (const char of CONTROL_SAMPLES) {
      assert.equal(isValidEmail(`ana${char}@example.com`), false, `caractere ${JSON.stringify(char)}`);
    }
  });
});

describe('parseSignup', () => {
  test('devolve o nome sem espaços nas pontas, o e-mail sem espaços e em minúsculas e a senha como veio', () => {
    const result = parseSignup({ nome: '  Ana Souza  ', email: '  Ana@Example.COM ', senha: 'segredo1' });

    assert.deepEqual(result, { ok: true, value: { nome: 'Ana Souza', email: 'ana@example.com', senha: 'segredo1' } });
  });

  test('ignora campos além de nome, e-mail e senha', () => {
    const result = parseSignup({ nome: 'Ana', email: 'ana@example.com', senha: 'segredo1', role: 'organizer' });

    assert.deepEqual(result, { ok: true, value: { nome: 'Ana', email: 'ana@example.com', senha: 'segredo1' } });
  });

  test('recusa nome só com espaços com "Informe seu nome"', () => {
    const result = parseSignup({ nome: '   ', email: 'ana@example.com', senha: 'segredo1' });

    assert.deepEqual(result, {
      ok: false,
      errors: { nome: NAME_MESSAGE },
      values: { nome: '   ', email: 'ana@example.com' },
    });
  });

  test('aceita nome com 100 caracteres depois do trim', () => {
    const result = parseSignup({ nome: `  ${'a'.repeat(100)}  `, email: 'ana@example.com', senha: 'segredo1' });

    assert.deepEqual(result, { ok: true, value: { nome: 'a'.repeat(100), email: 'ana@example.com', senha: 'segredo1' } });
  });

  // Fixa o comportamento atual: a spec (seção 5) dá "Informe seu nome" como o erro do campo nome.
  // Ver "spec mismatch" em docs/F01-…/unit-test.md.
  test('recusa nome com 101 caracteres com "O nome pode ter até 100 caracteres"', () => {
    const result = parseSignup({ nome: 'a'.repeat(101), email: 'ana@example.com', senha: 'segredo1' });

    assert.deepEqual(result, {
      ok: false,
      errors: { nome: 'O nome pode ter até 100 caracteres' },
      values: { nome: 'a'.repeat(101), email: 'ana@example.com' },
    });
  });

  test('recusa e-mail inválido com "Informe um e-mail válido"', () => {
    const result = parseSignup({ nome: 'Ana', email: 'ana@', senha: 'segredo1' });

    assert.deepEqual(result, {
      ok: false,
      errors: { email: EMAIL_MESSAGE },
      values: { nome: 'Ana', email: 'ana@' },
    });
  });

  test('recusa senha de 5 caracteres com "A senha precisa ter pelo menos 6 caracteres"', () => {
    const result = parseSignup({ nome: 'Ana', email: 'ana@example.com', senha: '12345' });

    assert.deepEqual(result, {
      ok: false,
      errors: { senha: PASSWORD_MESSAGE },
      values: { nome: 'Ana', email: 'ana@example.com' },
    });
  });

  test('aceita senha de exatamente 6 caracteres', () => {
    const result = parseSignup({ nome: 'Ana', email: 'ana@example.com', senha: '123456' });

    assert.deepEqual(result, { ok: true, value: { nome: 'Ana', email: 'ana@example.com', senha: '123456' } });
  });

  test('recusa nome vazio, e-mail inválido e senha curta com as três mensagens e devolve os valores digitados sem a senha', () => {
    const result = parseSignup({ nome: '', email: 'ana@', senha: '12345' });

    assert.deepEqual(result, {
      ok: false,
      errors: { nome: NAME_MESSAGE, email: EMAIL_MESSAGE, senha: PASSWORD_MESSAGE },
      values: { nome: '', email: 'ana@' },
    });
  });

  test('recusa campos ausentes ou que não são texto com a mensagem de cada campo e valores vazios', () => {
    const result = parseSignup({ email: ['ana@example.com'], senha: 123456 });

    assert.deepEqual(result, {
      ok: false,
      errors: { nome: NAME_MESSAGE, email: EMAIL_MESSAGE, senha: PASSWORD_MESSAGE },
      values: { nome: '', email: '' },
    });
  });

  test('recusa nome com caractere de controle (NUL, tabulação, U+001F, U+007F) com "Informe seu nome"', () => {
    for (const char of CONTROL_SAMPLES) {
      const nome = `Ana${char}Souza`;

      const result = parseSignup({ nome, email: 'ana@example.com', senha: 'segredo1' });

      assert.deepEqual(
        result,
        { ok: false, errors: { nome: NAME_MESSAGE }, values: { nome, email: 'ana@example.com' } },
        `caractere ${JSON.stringify(char)}`,
      );
    }
  });

  test('aceita nome com tabulação só nas pontas, que o trim remove', () => {
    const result = parseSignup({ nome: '\tAna Souza\t', email: 'ana@example.com', senha: 'segredo1' });

    assert.deepEqual(result, { ok: true, value: { nome: 'Ana Souza', email: 'ana@example.com', senha: 'segredo1' } });
  });
});

describe('parseLogin', () => {
  test('devolve o e-mail sem espaços e em minúsculas e a senha como veio', () => {
    const result = parseLogin({ email: '  Ana@Example.COM ', senha: ' segredo1 ' });

    assert.deepEqual(result, { email: 'ana@example.com', senha: ' segredo1 ' });
  });

  test('devolve null quando falta o e-mail', () => {
    const result = parseLogin({ senha: 'segredo1' });

    assert.equal(result, null);
  });

  test('devolve null quando o e-mail só tem espaços', () => {
    const result = parseLogin({ email: '   ', senha: 'segredo1' });

    assert.equal(result, null);
  });

  test('devolve null quando a senha está vazia', () => {
    const result = parseLogin({ email: 'ana@example.com', senha: '' });

    assert.equal(result, null);
  });

  test('devolve null quando os campos não são texto', () => {
    const result = parseLogin({ email: ['ana@example.com'], senha: 123456 });

    assert.equal(result, null);
  });

  test('devolve null quando o e-mail tem caractere de controle (NUL, tabulação, U+001F, U+007F)', () => {
    for (const char of CONTROL_SAMPLES) {
      const result = parseLogin({ email: `ana${char}@example.com`, senha: 'segredo1' });

      assert.equal(result, null, `caractere ${JSON.stringify(char)}`);
    }
  });
});

describe('hasControlChars', () => {
  test('devolve true para NUL, tabulação, U+001F e U+007F', () => {
    for (const char of CONTROL_SAMPLES) {
      assert.equal(hasControlChars(`Ana${char}Souza`), true, `caractere ${JSON.stringify(char)}`);
    }
  });

  test('devolve false para texto comum e para os vizinhos da faixa (espaço U+0020, ~ U+007E, U+0080)', () => {
    assert.equal(hasControlChars('Ana Souza ~ \u0080 ção'), false);
  });
});
