import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hashPassword, verifyPassword } from '../../src/auth/passwords.ts';
import type { RandomSource } from '../../src/lib/ids.ts';

// Hashes guardados montados a partir dos vetores de teste da RFC 7914 (seção 12), não de
// hashPassword. Vetor 3: scrypt(P="pleaseletmein", S="SodiumChloride", N=16384, r=8, p=1,
// dkLen=64) — os mesmos parâmetros de produção (spec da F01, seção 3, "Senhas").
const RFC_PASSWORD = 'pleaseletmein';
const RFC_SALT_B64 = Buffer.from('SodiumChloride').toString('base64');
const RFC_KEY_B64 = Buffer.from(
  '7023bdcb3afd7348461c06cd81fd38ebfda8fbba904f8e3ea9b543f6545da1f2' +
    'd5432955613f0fcf62d49705242a9af9e61e85dc0d651e40dfcf017b45575887',
  'hex',
).toString('base64');
const RFC_STORED = `scrypt$16384$8$1$${RFC_SALT_B64}$${RFC_KEY_B64}`;

// Vetor 1: scrypt(P="", S="", N=16, r=1, p=1, dkLen=64) — senha e sal vazios.
const EMPTY_SALT_KEY_B64 = Buffer.from(
  '77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442' +
    'fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906',
  'hex',
).toString('base64');

describe('verifyPassword', () => {
  test('confere a senha do hash guardado', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, RFC_STORED), true);
  });

  test('recusa uma senha diferente', async () => {
    assert.equal(await verifyPassword('pleaseletmeout', RFC_STORED), false);
  });

  test('recusa hash guardado que não tem seis partes', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, `${RFC_STORED}$extra`), false);
  });

  test('recusa hash guardado com outro algoritmo no prefixo', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, `bcrypt$16384$8$1$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
  });

  test('recusa hash guardado com N, r ou p que não é inteiro', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$abc$8$1$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$16384$8$1.5$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
  });

  test('recusa hash guardado com o sal vazio', async () => {
    assert.equal(await verifyPassword('', `scrypt$16$1$1$$${EMPTY_SALT_KEY_B64}`), false);
  });

  test('recusa hash guardado com o hash vazio', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$16384$8$1$${RFC_SALT_B64}$`), false);
  });

  // Entradas relatadas como "unhandled input" na primeira rodada, tratadas depois pelo código.
  test('recusa hash guardado cuja parte do hash decodifica para 0 bytes', async () => {
    assert.equal(await verifyPassword('qualquer', 'scrypt$16384$8$1$c2FsdA==$!!!!'), false);
  });

  test('recusa hash guardado cujo sal decodifica para 0 bytes', async () => {
    // Com o sal lido como vazio, o vetor 1 conferiria a senha vazia.
    assert.equal(await verifyPassword('', `scrypt$16$1$1$!!!!$${EMPTY_SALT_KEY_B64}`), false);
  });

  test('recusa hash guardado com N, r ou p igual a zero', async () => {
    // O scrypt do Node troca o zero pelo padrão (16384, 8, 1): sem a checagem, estes confeririam.
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$0$8$1$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$16384$0$1$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$16384$8$0$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
  });

  test('recusa hash guardado com N vazio', async () => {
    assert.equal(await verifyPassword(RFC_PASSWORD, `scrypt$$8$1$${RFC_SALT_B64}$${RFC_KEY_B64}`), false);
  });

  test('recusa sem lançar hash guardado com N que não é potência de 2', async () => {
    assert.equal(await verifyPassword('qualquer', 'scrypt$3$8$1$c2FsdA==$aGFzaA=='), false);
  });

  test('recusa sem lançar hash guardado com N grande demais para o limite de memória do scrypt', async () => {
    assert.equal(await verifyPassword('qualquer', 'scrypt$1048576$8$1$c2FsdA==$aGFzaA=='), false);
  });
});

// Sais determinísticos para hashPassword: bytes 0..15 e 16..31.
const SALT_A = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const SALT_A_B64 = 'AAECAwQFBgcICQoLDA0ODw==';
const SALT_B = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31];
const SALT_B_B64 = 'EBESExQVFhcYGRobHB0eHw==';
// scrypt('segredo1', SALT_A, N=16384, r=8, p=1, 64 bytes), calculado fora do código com
// crypto.scryptSync e os parâmetros da spec (seção 3, "Senhas").
const SEGREDO1_SALT_A_KEY_B64 =
  'S+aW0uf6nBf++HUReuxPiqE1OJmPuLRF15pgudMxjY8eKzgiuOMAAR1NFqvR99W915CN5rhMgedplxTUWFg2/Q==';

/** Fonte determinística: devolve um sal por chamada, na ordem dada, e anota o tamanho pedido. */
function saltSource(...salts: number[][]): { source: RandomSource; requested: number[] } {
  const requested: number[] = [];
  const source: RandomSource = (size) => {
    requested.push(size);
    const next = salts.shift();
    if (!next) throw new Error('a fonte foi chamada mais vezes que o teste previu');
    return Buffer.from(next);
  };
  return { source, requested };
}

describe('hashPassword', () => {
  test('gera scrypt$16384$8$1$<sal>$<hash> com o sal tirado da fonte', async () => {
    const { source } = saltSource(SALT_A);

    const stored = await hashPassword('segredo1', source);

    assert.equal(stored, `scrypt$16384$8$1$${SALT_A_B64}$${SEGREDO1_SALT_A_KEY_B64}`);
  });

  test('pede 16 bytes de sal à fonte', async () => {
    const { source, requested } = saltSource(SALT_A);

    await hashPassword('segredo1', source);

    assert.deepEqual(requested, [16]);
  });

  test('gera um hash que verifyPassword confere', async () => {
    const { source } = saltSource(SALT_A);

    const stored = await hashPassword('segredo1', source);

    assert.equal(await verifyPassword('segredo1', stored), true);
  });

  test('usa um sal novo da fonte a cada chamada', async () => {
    const { source } = saltSource(SALT_A, SALT_B);

    const first = await hashPassword('segredo1', source);
    const second = await hashPassword('segredo1', source);

    assert.deepEqual([first.split('$')[4], second.split('$')[4]], [SALT_A_B64, SALT_B_B64]);
  });
});
