import type { FastifyInstance } from 'fastify';
import { html } from '../lib/html.ts';
import { safeNext } from '../lib/redirect.ts';
import { layout, sendPage } from '../web/layout.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { SESSION_COOKIE, createSession, destroySession, sessionCookieOptions } from './sessions.ts';
import type { SessionUser } from './types.ts';
import { createParticipant, findUserByEmail } from './users.ts';
import { MESSAGES, parseLogin, parseSignup, type SignupErrors } from './validation.ts';

type Body = Record<string, unknown>;

function fieldError(message: string | undefined) {
  return message ? html`<span class="field-error">${message}</span>` : '';
}

function signupPage(
  user: SessionUser | null,
  options: { values: { nome: string; email: string }; errors: SignupErrors; next: string },
): string {
  const { values, errors, next } = options;
  return layout({
    title: 'Criar conta',
    user,
    body: html`<form method="post" action="/cadastro" class="stack" novalidate>
<input type="hidden" name="next" value="${next}">
<label>Nome <input name="nome" value="${values.nome}" autocomplete="name"></label>
${fieldError(errors.nome)}
<label>E-mail <input name="email" type="email" value="${values.email}" autocomplete="email"></label>
${fieldError(errors.email)}
<label>Senha <input name="senha" type="password" autocomplete="new-password"></label>
${fieldError(errors.senha)}
<button type="submit">Criar conta</button>
</form>
<p>Já tem conta? <a href="/entrar?next=${encodeURIComponent(next)}">Entrar</a></p>`,
  });
}

function loginPage(user: SessionUser | null, options: { email: string; next: string; error?: string }): string {
  const { email, next, error } = options;
  return layout({
    title: 'Entrar',
    user,
    body: html`${error ? html`<p class="error">${error}</p>` : ''}
<form method="post" action="/entrar" class="stack" novalidate>
<input type="hidden" name="next" value="${next}">
<label>E-mail <input name="email" type="email" value="${email}" autocomplete="email"></label>
<label>Senha <input name="senha" type="password" autocomplete="current-password"></label>
<button type="submit">Entrar</button>
</form>
<p>Ainda não tem conta? <a href="/cadastro?next=${encodeURIComponent(next)}">Criar conta</a></p>`,
  });
}

// Hash de referência: e-mail inexistente também paga o custo do scrypt (tempo de resposta parecido).
let decoyHash: Promise<string> | undefined;
function decoy(): Promise<string> {
  decoyHash ??= hashPassword('senha-que-nao-existe');
  return decoyHash;
}

/** Cadastro de participante, login único e logout. */
export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/cadastro', async (request, reply) => {
    const next = safeNext((request.query as Body).next);
    return sendPage(reply, signupPage(request.user, { values: { nome: '', email: '' }, errors: {}, next }));
  });

  app.post('/cadastro', async (request, reply) => {
    const body = (request.body ?? {}) as Body;
    const next = safeNext(body.next);
    const parsed = parseSignup(body);
    if (!parsed.ok) {
      return sendPage(reply, signupPage(request.user, { values: parsed.values, errors: parsed.errors, next }), 422);
    }

    const { nome, email, senha } = parsed.value;
    const created = await createParticipant(app.db, { name: nome, email, passwordHash: await hashPassword(senha) });
    if (!created) {
      const page = signupPage(request.user, {
        values: { nome, email },
        errors: { email: MESSAGES.duplicateEmail },
        next,
      });
      return sendPage(reply, page, 409);
    }

    reply.setCookie(SESSION_COOKIE, await createSession(app.db, created.id), sessionCookieOptions());
    return reply.redirect(next, 303);
  });

  app.get('/entrar', async (request, reply) => {
    const next = safeNext((request.query as Body).next);
    return sendPage(reply, loginPage(request.user, { email: '', next }));
  });

  app.post('/entrar', async (request, reply) => {
    const body = (request.body ?? {}) as Body;
    const next = safeNext(body.next);
    const credentials = parseLogin(body);
    const user = credentials ? await findUserByEmail(app.db, credentials.email) : null;
    const valid = credentials
      ? await verifyPassword(credentials.senha, user ? user.password_hash : await decoy())
      : false;

    if (!user || !valid) {
      const page = loginPage(request.user, {
        email: credentials?.email ?? '',
        next,
        error: MESSAGES.invalidLogin,
      });
      return sendPage(reply, page, 401);
    }

    reply.setCookie(SESSION_COOKIE, await createSession(app.db, user.id), sessionCookieOptions());
    return reply.redirect(user.role === 'organizer' ? '/organizador' : next, 303);
  });

  app.post('/sair', async (request, reply) => {
    await destroySession(app.db, request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.redirect('/', 303);
  });
}
