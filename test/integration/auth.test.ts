// Integração das rotas de conta (AUTH-01): /cadastro, /entrar e /sair, por HTTP contra o app real e
// o Postgres do projeto de gates. Cada teste cria as próprias contas (`uniqueEmail()`, `@test.local`);
// as contas da seed só entram onde o contrato as nomeia (`login-invalid`, `organizer-login-redirect`).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { seed } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie, uniqueEmail } from '../support/auth.ts';
import { request, sessionCookieFrom, type HttpResponse } from '../support/http.ts';

const MSG_NAME = 'Informe seu nome';
const MSG_EMAIL = 'Informe um e-mail válido';
const MSG_PASSWORD = 'A senha precisa ter pelo menos 6 caracteres';
const MSG_DUPLICATE = 'Este e-mail já está cadastrado';

let ctx: TestApp;

before(async () => {
  ctx = await startTestApp();
  await seed(ctx.pool);
});

after(async () => {
  await ctx.close();
});

function headerOf(page: string): string {
  return /<header>([\s\S]*?)<\/header>/.exec(page)?.[1] ?? '';
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

/** O `Set-Cookie` da sessão, com os atributos em minúsculas, ou `null`. */
function sessionSetCookie(response: HttpResponse): { value: string; attributes: Map<string, string> } | null {
  for (const header of response.headers.getSetCookie()) {
    const [pair = '', ...rest] = header.split(';').map((part) => part.trim());
    const separator = pair.indexOf('=');
    if (pair.slice(0, separator) !== 'catraca_session') continue;
    const attributes = new Map<string, string>();
    for (const attribute of rest) {
      const equals = attribute.indexOf('=');
      const key = (equals === -1 ? attribute : attribute.slice(0, equals)).toLowerCase();
      attributes.set(key, equals === -1 ? '' : attribute.slice(equals + 1));
    }
    return { value: pair.slice(separator + 1), attributes };
  }
  return null;
}

function signUp(form: Record<string, string>): Promise<HttpResponse> {
  return request(ctx.baseUrl, '/cadastro', { form });
}

async function usersWithEmail(email: string): Promise<Array<{ name: string; role: string; password_hash: string }>> {
  const { rows } = await ctx.pool.query<{ name: string; role: string; password_hash: string }>(
    'SELECT name, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  return rows;
}

async function countUsersNamed(name: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ total: number }>('SELECT count(*)::int AS total FROM users WHERE name = $1', [
    name,
  ]);
  return rows[0]?.total ?? 0;
}

/** Nome com um marcador único, para achar (ou não achar) a conta que o teste tentou criar. */
function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

describe('GET /cadastro', () => {
  test('mostra o formulário com nome, e-mail e senha e sem campo de papel', async () => {
    const response = await request(ctx.baseUrl, '/cadastro');

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    for (const field of ['nome', 'email', 'senha']) {
      assert.ok(main.includes(`name="${field}"`), `campo ${field} no formulário`);
    }
    assert.ok(main.includes('>Criar conta</button>'));
    assert.doesNotMatch(main, /name="(role|papel)"|<select/);
  });
});

describe('POST /cadastro', () => {
  test('com nome, e-mail e senha válidos cria participante e responde 303 / com o cookie de sessão', async () => {
    const email = uniqueEmail('ana');

    const response = await signUp({ nome: 'Ana Teste', email, senha: 'segredo1' });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/');
    const cookie = sessionSetCookie(response);
    assert.ok(cookie && cookie.value.length > 0, 'cookie catraca_session');
    assert.equal(cookie.attributes.get('path'), '/');
    assert.equal(cookie.attributes.get('max-age'), '604800');
    assert.ok(cookie.attributes.has('httponly'), 'HttpOnly');
    assert.equal(cookie.attributes.get('samesite')?.toLowerCase(), 'lax');
    const users = await usersWithEmail(email);
    assert.deepEqual(
      users.map(({ name, role }) => ({ name, role })),
      [{ name: 'Ana Teste', role: 'participant' }],
    );
    assert.match(users[0]?.password_hash ?? '', /^scrypt\$/);
  });

  test('deixa o participante logado: o cabeçalho mostra "Meus ingressos" e "Sair"', async () => {
    const signup = await signUp({ nome: 'Ana Logada', email: uniqueEmail('ana'), senha: 'segredo1' });
    const cookie = sessionCookieFrom(signup) ?? '';

    const response = await request(ctx.baseUrl, '/', { cookie });

    assert.equal(response.status, 200);
    const header = headerOf(response.text);
    assert.ok(header.includes('>Meus ingressos</a>'), 'link Meus ingressos');
    assert.ok(header.includes('>Sair</button>'), 'botão Sair');
    assert.ok(!header.includes('>Entrar</a>'), 'sem link Entrar');
    assert.ok(header.includes('Ana Logada'), 'nome de quem está logado');
  });

  test('guarda o e-mail sem espaços e em minúsculas', async () => {
    const email = uniqueEmail('caixa');

    const response = await signUp({ nome: 'Caixa Alta', email: `  ${email.toUpperCase()}  `, senha: 'segredo1' });

    assert.equal(response.status, 303);
    assert.equal((await usersWithEmail(email)).length, 1);
  });

  test('ignora role=organizer e cria participante', async () => {
    const email = uniqueEmail('papel');

    const response = await signUp({ nome: 'Quer Organizar', email, senha: 'segredo1', role: 'organizer' });

    assert.equal(response.status, 303);
    assert.deepEqual(
      (await usersWithEmail(email)).map(({ role }) => role),
      ['participant'],
    );
  });

  test('com o mesmo e-mail em maiúsculas responde 409 "Este e-mail já está cadastrado" e não cria outra conta', async () => {
    const email = uniqueEmail('repetido');
    await signUp({ nome: 'Primeira Conta', email, senha: 'segredo1' });

    const response = await signUp({ nome: 'Segunda Conta', email: email.toUpperCase(), senha: 'outrasenha' });

    assert.equal(response.status, 409);
    assert.ok(mainOf(response.text).includes(MSG_DUPLICATE));
    assert.equal(sessionCookieFrom(response), null);
    assert.deepEqual(
      (await usersWithEmail(email)).map(({ name }) => name),
      ['Primeira Conta'],
    );
  });

  test('com nome vazio responde 422 "Informe seu nome" e não cria a conta', async () => {
    const email = uniqueEmail('semnome');

    const response = await signUp({ nome: '', email, senha: 'segredo1' });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    assert.ok(main.includes(MSG_NAME));
    assert.ok(!main.includes(MSG_EMAIL) && !main.includes(MSG_PASSWORD), 'só a mensagem do nome');
    assert.equal(sessionCookieFrom(response), null);
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('com e-mail "ana@" responde 422 "Informe um e-mail válido" e não cria a conta', async () => {
    const name = uniqueName('Ana');

    const response = await signUp({ nome: name, email: 'ana@', senha: 'segredo1' });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    assert.ok(main.includes(MSG_EMAIL));
    assert.ok(!main.includes(MSG_NAME) && !main.includes(MSG_PASSWORD), 'só a mensagem do e-mail');
    assert.equal(await countUsersNamed(name), 0);
  });

  test('com senha "12345" responde 422 "A senha precisa ter pelo menos 6 caracteres" e não cria a conta', async () => {
    const email = uniqueEmail('senhacurta');

    const response = await signUp({ nome: 'Senha Curta', email, senha: '12345' });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    assert.ok(main.includes(MSG_PASSWORD));
    assert.ok(!main.includes(MSG_NAME) && !main.includes(MSG_EMAIL), 'só a mensagem da senha');
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('aceita senha de exatamente 6 caracteres', async () => {
    const email = uniqueEmail('senha6');

    const response = await signUp({ nome: 'Senha Seis', email, senha: '123456' });

    assert.equal(response.status, 303);
    assert.equal((await usersWithEmail(email)).length, 1);
  });

  test('com nome só de espaços responde 422 "Informe seu nome" e não cria a conta', async () => {
    const email = uniqueEmail('espacos');

    const response = await signUp({ nome: '   ', email, senha: 'segredo1' });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(MSG_NAME));
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('sem os campos nome, e-mail e senha responde 422 com as três mensagens', async () => {
    const response = await signUp({ next: '/' });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    for (const message of [MSG_NAME, MSG_EMAIL, MSG_PASSWORD]) {
      assert.ok(main.includes(message), message);
    }
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com o campo email repetido (tipo errado) responde 422 "Informe um e-mail válido" e não cria a conta', async () => {
    const name = uniqueName('Repetido');
    const body = [
      `nome=${encodeURIComponent(name)}`,
      `email=${encodeURIComponent(uniqueEmail('rep'))}`,
      `email=${encodeURIComponent(uniqueEmail('rep'))}`,
      'senha=segredo1',
    ].join('&');

    const response = await request(ctx.baseUrl, '/cadastro', {
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(MSG_EMAIL));
    assert.equal(await countUsersNamed(name), 0);
  });

  test('aceita nome de 100 caracteres', async () => {
    const email = uniqueEmail('nome100');
    const base = uniqueName('Cem');
    const name = base + 'x'.repeat(100 - base.length);

    const response = await signUp({ nome: name, email, senha: 'segredo1' });

    assert.equal(response.status, 303);
    assert.deepEqual(
      (await usersWithEmail(email)).map((user) => user.name),
      [name],
    );
  });

  // Diverge da spec (seção 5: erro do campo nome → "Informe seu nome"); escrito como o código responde.
  test('recusa nome de 101 caracteres com 422 "O nome pode ter até 100 caracteres" (diverge da spec)', async () => {
    const email = uniqueEmail('nome101');

    const response = await signUp({ nome: 'n'.repeat(101), email, senha: 'segredo1' });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes('O nome pode ter até 100 caracteres'));
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('aceita e-mail de 254 caracteres', async () => {
    const token = uniqueEmail('e254');
    const email = 'a'.repeat(254 - token.length) + token;

    const response = await signUp({ nome: 'E-mail Longo', email, senha: 'segredo1' });

    assert.equal(response.status, 303);
    assert.equal((await usersWithEmail(email)).length, 1);
  });

  test('recusa e-mail de 255 caracteres com 422 "Informe um e-mail válido"', async () => {
    const token = uniqueEmail('e255');
    const email = 'a'.repeat(255 - token.length) + token;

    const response = await signUp({ nome: 'E-mail Longo Demais', email, senha: 'segredo1' });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(MSG_EMAIL));
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('ao recusar mantém o nome e o e-mail digitados e não devolve a senha', async () => {
    const name = uniqueName('Valores');
    const email = uniqueEmail('valores');

    const response = await signUp({ nome: name, email, senha: 'xyz12' });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    assert.ok(main.includes(`name="nome" value="${name}"`), 'nome digitado');
    assert.ok(main.includes(`name="email" type="email" value="${email}"`), 'e-mail digitado');
    assert.ok(!response.text.includes('xyz12'), 'a senha não volta na página');
  });

  test('guarda HTML do nome como texto e o exibe escapado', async () => {
    const email = uniqueEmail('html');
    const name = `<script>alert("x")</script> ${uniqueName('Html')}`;

    const signup = await signUp({ nome: name, email, senha: 'segredo1' });
    const page = await request(ctx.baseUrl, '/', { cookie: sessionCookieFrom(signup) ?? '' });

    assert.equal(signup.status, 303);
    assert.deepEqual(
      (await usersWithEmail(email)).map((user) => user.name),
      [name],
    );
    assert.equal(page.status, 200);
    assert.ok(headerOf(page.text).includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'), 'nome escapado');
    assert.ok(!page.text.includes('<script>alert("x")</script>'), 'nenhum script do nome na página');
  });

  test('com next=/meus-ingressos redireciona para /meus-ingressos', async () => {
    const response = await signUp({
      nome: 'Com Next',
      email: uniqueEmail('next'),
      senha: 'segredo1',
      next: '/meus-ingressos',
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/meus-ingressos');
  });

  test('com next externo (//evil.example e https://evil.example) redireciona para /', async () => {
    const locations: Array<string | null> = [];
    for (const next of ['//evil.example', 'https://evil.example']) {
      const response = await signUp({ nome: 'Next Externo', email: uniqueEmail('externo'), senha: 'segredo1', next });
      assert.equal(response.status, 303);
      locations.push(response.location);
    }

    assert.deepEqual(locations, ['/', '/']);
  });

  test('com next contendo caractere de controle (tabulação, CR/LF) cria a conta e redireciona para /', async () => {
    const emails = [uniqueEmail('controle'), uniqueEmail('controle')];
    const nexts = ['/\t/evil.example', '/a\r\nX-Injetado: 1'];
    const locations: Array<string | null> = [];
    for (const [index, next] of nexts.entries()) {
      const response = await signUp({ nome: 'Next Controle', email: emails[index] ?? '', senha: 'segredo1', next });
      assert.equal(response.status, 303);
      locations.push(response.location);
    }

    assert.deepEqual(locations, ['/', '/']);
    for (const email of emails) assert.equal((await usersWithEmail(email)).length, 1, email);
  });

  // Spec, seção 5: fora de /api, erros respondem página HTML. Título e texto da página: os da decisão
  // registrada na re-despacho do implementador ("Requisição inválida").
  test('com JSON malformado responde 400 com a página HTML "Requisição inválida"', async () => {
    const email = uniqueEmail('jsonruim');

    const response = await request(ctx.baseUrl, '/cadastro', {
      body: `{"nome":"Json Ruim","email":"${email}",`,
      headers: { 'content-type': 'application/json' },
    });

    assert.equal(response.status, 400);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
    assert.match(response.text, /<h1>Requisição inválida<\/h1>/);
    assert.ok(mainOf(response.text).includes('Não foi possível entender o envio. Volte e tente de novo.'));
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('com byte NUL no nome responde 422 "Informe seu nome" e não cria a conta', async () => {
    const email = uniqueEmail('nulnome');

    const response = await signUp({ nome: 'Ana\u0000Teste', email, senha: 'segredo1' });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(MSG_NAME));
    assert.equal(sessionCookieFrom(response), null);
    assert.equal((await usersWithEmail(email)).length, 0);
  });

  test('com byte NUL no e-mail responde 422 "Informe um e-mail válido" e não cria a conta', async () => {
    const name = uniqueName('Nul Email');
    const email = uniqueEmail('nulemail');

    const response = await signUp({ nome: name, email: email.replace('@', '\u0000@'), senha: 'segredo1' });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(MSG_EMAIL));
    assert.equal(sessionCookieFrom(response), null);
    assert.equal(await countUsersNamed(name), 0);
    assert.equal((await usersWithEmail(email)).length, 0);
  });
});

describe('POST /entrar', () => {
  const INVALID_LOGIN = 'E-mail ou senha inválidos';

  test('com senha errada para participante@catraca.local responde 401 "E-mail ou senha inválidos" sem sessão', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'participante@catraca.local', senha: 'senha-errada' },
    });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com e-mail inexistente (ninguem@catraca.local) responde 401 "E-mail ou senha inválidos" sem sessão', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'ninguem@catraca.local', senha: 'catraca123' },
    });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com e-mail vazio responde 401 "E-mail ou senha inválidos"', async () => {
    const response = await request(ctx.baseUrl, '/entrar', { form: { email: '', senha: 'segredo1' } });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
  });

  test('com senha vazia responde 401 "E-mail ou senha inválidos"', async () => {
    const user = await createUser(ctx.pool);

    const response = await request(ctx.baseUrl, '/entrar', { form: { email: user.email, senha: '' } });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com o campo email repetido (tipo errado) responde 401 "E-mail ou senha inválidos"', async () => {
    const user = await createUser(ctx.pool);
    const body = [
      `email=${encodeURIComponent(user.email)}`,
      `email=${encodeURIComponent(user.email)}`,
      `senha=${encodeURIComponent(user.password)}`,
    ].join('&');

    const response = await request(ctx.baseUrl, '/entrar', {
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com SQL no e-mail e na senha responde 401 "E-mail ou senha inválidos"', async () => {
    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: "participante@catraca.local' OR '1'='1' --", senha: "' OR '1'='1" },
    });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
  });

  test('com byte NUL no e-mail responde 401 "E-mail ou senha inválidos" sem criar sessão', async () => {
    const user = await createUser(ctx.pool);

    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: user.email.replace('@', '\u0000@'), senha: user.password },
    });

    assert.equal(response.status, 401);
    assert.ok(mainOf(response.text).includes(INVALID_LOGIN));
    assert.equal(sessionCookieFrom(response), null);
    const { rows } = await ctx.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM sessions WHERE user_id = $1',
      [user.id],
    );
    assert.equal(rows[0]?.total, 0);
  });

  test('aceita o e-mail com maiúsculas e espaços', async () => {
    const user = await createUser(ctx.pool);

    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: `  ${user.email.toUpperCase()}  `, senha: user.password },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/');
    assert.ok(sessionCookieFrom(response), 'cookie de sessão');
  });

  test('organizador.a@catraca.local vai para /organizador, que mostra o título "Meus eventos"', async () => {
    const login = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'organizador.a@catraca.local', senha: 'catraca123' },
    });
    const page = await request(ctx.baseUrl, login.location ?? '/', { cookie: sessionCookieFrom(login) ?? '' });

    assert.equal(login.status, 303);
    assert.equal(login.location, '/organizador');
    assert.equal(page.status, 200);
    assert.match(page.text, /<h1>Meus eventos<\/h1>/);
  });

  test('organizador com next=/meus-ingressos vai para /organizador', async () => {
    const organizer = await createUser(ctx.pool, { role: 'organizer' });

    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: organizer.email, senha: organizer.password, next: '/meus-ingressos' },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/organizador');
  });

  test('participante com next=/meus-ingressos vai para /meus-ingressos', async () => {
    const user = await createUser(ctx.pool);

    const response = await request(ctx.baseUrl, '/entrar', {
      form: { email: user.email, senha: user.password, next: '/meus-ingressos' },
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/meus-ingressos');
  });

  test('participante com next externo (//evil.example e https://evil.example) vai para /', async () => {
    const user = await createUser(ctx.pool);
    const locations: Array<string | null> = [];
    for (const next of ['//evil.example', 'https://evil.example']) {
      const response = await request(ctx.baseUrl, '/entrar', { form: { email: user.email, senha: user.password, next } });
      assert.equal(response.status, 303);
      locations.push(response.location);
    }

    assert.deepEqual(locations, ['/', '/']);
  });

  // O navegador descarta tabulação e quebras de linha da URL: `/\t/evil.example` viraria `//evil.example`.
  test('participante com next contendo caractere de controle (tabulação, CR/LF, NUL) vai para /', async () => {
    const user = await createUser(ctx.pool);
    const locations: Array<string | null> = [];
    for (const next of ['/\t/evil.example', '/a\r\nX-Injetado: 1', '/a\u0000b']) {
      const response = await request(ctx.baseUrl, '/entrar', { form: { email: user.email, senha: user.password, next } });
      assert.equal(response.status, 303);
      locations.push(response.location);
    }

    assert.deepEqual(locations, ['/', '/', '/']);
  });

  test('cria sessão de 7 dias ligada à conta, com cookie HttpOnly, SameSite=Lax e Path=/', async () => {
    const user = await createUser(ctx.pool);

    const response = await request(ctx.baseUrl, '/entrar', { form: { email: user.email, senha: user.password } });

    assert.equal(response.status, 303);
    const cookie = sessionSetCookie(response);
    assert.ok(cookie && cookie.value.length > 0, 'cookie catraca_session');
    assert.equal(cookie.attributes.get('path'), '/');
    assert.equal(cookie.attributes.get('max-age'), '604800');
    assert.ok(cookie.attributes.has('httponly'), 'HttpOnly');
    assert.equal(cookie.attributes.get('samesite')?.toLowerCase(), 'lax');
    const { rows } = await ctx.pool.query<{ user_id: string; ttl: number }>(
      'SELECT user_id, extract(epoch FROM expires_at - created_at)::int AS ttl FROM sessions WHERE token_hash = $1',
      [createHash('sha256').update(cookie.value).digest('hex')],
    );
    assert.deepEqual(rows, [{ user_id: user.id, ttl: 7 * 24 * 60 * 60 }]);
  });
});

describe('GET /entrar', () => {
  const hiddenNext = (page: string) => /name="next" value="([^"]*)"/.exec(page)?.[1];

  test('guarda o next seguro no campo oculto do formulário', async () => {
    const response = await request(ctx.baseUrl, '/entrar?next=%2Fmeus-ingressos');

    assert.equal(response.status, 200);
    assert.equal(hiddenNext(response.text), '/meus-ingressos');
  });

  test('troca next externo por / no campo oculto do formulário', async () => {
    const response = await request(ctx.baseUrl, '/entrar?next=%2F%2Fevil.example');

    assert.equal(response.status, 200);
    assert.equal(hiddenNext(response.text), '/');
  });
});

describe('POST /sair', () => {
  test('encerra a sessão: 303 /, cookie expirado, sessão apagada e cabeçalho de visitante', async () => {
    const email = uniqueEmail('sair');
    const signup = await signUp({ nome: 'Vai Sair', email, senha: 'segredo1' });
    const cookie = sessionCookieFrom(signup) ?? '';
    const { rows: users } = await ctx.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);

    const response = await request(ctx.baseUrl, '/sair', { method: 'POST', cookie });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/');
    const cleared = sessionSetCookie(response);
    assert.equal(cleared?.value, '');
    assert.equal(cleared?.attributes.get('max-age'), '0');
    const { rows } = await ctx.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM sessions WHERE user_id = $1',
      [users[0]?.id],
    );
    assert.equal(rows[0]?.total, 0);
    const protectedPage = await request(ctx.baseUrl, '/meus-ingressos', { cookie });
    assert.equal(protectedPage.status, 303);
    assert.equal(protectedPage.location, '/entrar?next=%2Fmeus-ingressos');
    const home = await request(ctx.baseUrl, '/', { cookie });
    const header = headerOf(home.text);
    assert.ok(header.includes('>Entrar</a>') && header.includes('>Criar conta</a>'), 'links de visitante');
    assert.ok(!header.includes('>Sair</button>'), 'sem botão Sair');
  });

  test('depois de sair, entrar com o e-mail e a senha do cadastro volta logado', async () => {
    const email = uniqueEmail('volta');
    const signup = await signUp({ nome: 'Volta Logado', email, senha: 'segredo1' });
    await request(ctx.baseUrl, '/sair', { method: 'POST', cookie: sessionCookieFrom(signup) ?? '' });

    const login = await request(ctx.baseUrl, '/entrar', { form: { email, senha: 'segredo1' } });
    const home = await request(ctx.baseUrl, '/', { cookie: sessionCookieFrom(login) ?? '' });

    assert.equal(login.status, 303);
    assert.equal(login.location, '/');
    assert.equal(home.status, 200);
    const header = headerOf(home.text);
    assert.ok(header.includes('>Meus ingressos</a>') && header.includes('>Sair</button>'), 'cabeçalho de participante');
  });

  test('sem sessão responde 303 /', async () => {
    const response = await request(ctx.baseUrl, '/sair', { method: 'POST' });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/');
  });

  test('GET /sair responde 404 e não encerra a sessão', async () => {
    const user = await createUser(ctx.pool);
    const cookie = await loginCookie(ctx.baseUrl, user.email, user.password);

    const response = await request(ctx.baseUrl, '/sair', { cookie });
    const protectedPage = await request(ctx.baseUrl, '/meus-ingressos', { cookie });

    assert.equal(response.status, 404);
    assert.equal(protectedPage.status, 200);
  });
});
