import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { RandomSource } from '../lib/ids.ts';

const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_LENGTH = 64;

function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** Hash no formato `scrypt$N$r$p$<sal base64>$<hash base64>`. */
export async function hashPassword(password: string, random: RandomSource = randomBytes): Promise<string> {
  const salt = random(16);
  const key = await scrypt(password, salt, KEY_LENGTH, { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION });
  return ['scrypt', COST, BLOCK_SIZE, PARALLELIZATION, salt.toString('base64'), key.toString('base64')].join('$');
}

/**
 * Confere a senha contra o hash guardado, em tempo constante. Hash mal formado nunca confere:
 * formato errado, parâmetros que não são inteiros positivos ou que o scrypt recusa, sal ou hash
 * vazios — todos respondem `false`, nunca lançam.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, cost, blockSize, parallelization, saltText, hashText] = parts;
  const N = Number(cost);
  const r = Number(blockSize);
  const p = Number(parallelization);
  if (![N, r, p].every((value) => Number.isInteger(value) && value > 0)) return false;

  const salt = Buffer.from(saltText ?? '', 'base64');
  const expected = Buffer.from(hashText ?? '', 'base64');
  if (salt.length === 0 || expected.length === 0) return false;

  let key: Buffer;
  try {
    key = await scrypt(password, salt, expected.length, { N, r, p });
  } catch {
    return false;
  }
  return key.length === expected.length && timingSafeEqual(key, expected);
}
