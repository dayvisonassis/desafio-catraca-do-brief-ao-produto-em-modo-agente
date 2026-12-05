// Harness da suíte de integração: contas próprias de cada teste e login.
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../../src/auth/passwords.ts';
import type { Role } from '../../src/auth/types.ts';
import type { Queryable } from '../../src/db/pool.ts';
import { newId } from '../../src/lib/ids.ts';
import { request, sessionCookieFrom } from './http.ts';

export const TEST_PASSWORD = 'senha-de-teste';

/** E-mail único no domínio `@test.local` (nunca colide com as contas da seed, `@catraca.local`). */
export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}.${Date.now()}.${randomBytes(4).toString('hex')}@test.local`;
}

export interface TestUser {
  id: string;
  name: string;
  email: string;
  password: string;
  role: Role;
}

/**
 * Cria uma conta direto no banco — o único jeito de ter organizador além da seed, já que o
 * produto não cadastra organizador. Cada teste cria as próprias contas.
 */
export async function createUser(
  db: Queryable,
  options: { role?: Role; name?: string; email?: string; password?: string } = {},
): Promise<TestUser> {
  const user: TestUser = {
    id: newId('usr'),
    name: options.name ?? 'Conta de Teste',
    email: options.email ?? uniqueEmail(options.role ?? 'participant'),
    password: options.password ?? TEST_PASSWORD,
    role: options.role ?? 'participant',
  };
  await db.query('INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)', [
    user.id,
    user.name,
    user.email,
    await hashPassword(user.password),
    user.role,
  ]);
  return user;
}

/** Faz login pelo formulário `/entrar` e devolve o valor do cabeçalho `Cookie` da sessão. */
export async function loginCookie(baseUrl: string, email: string, password: string): Promise<string> {
  const response = await request(baseUrl, '/entrar', { form: { email, senha: password } });
  const cookie = sessionCookieFrom(response);
  if (response.status !== 303 || !cookie) {
    throw new Error(`Login falhou para ${email}: status ${response.status}`);
  }
  return cookie;
}
