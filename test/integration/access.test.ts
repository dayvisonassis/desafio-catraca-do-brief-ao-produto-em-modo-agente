// Integração do acesso (ACCESS-01): a guarda de todo o prefixo /organizador, a exigência de login em
// /meus-ingressos, a sessão e as respostas de rota inexistente, por HTTP contra o app real.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request, sessionCookieFrom } from '../support/http.ts';

const RESTRICTED = 'Acesso restrito a organizadores';

let ctx: TestApp;
let participantCookie: string;
let organizerCookie: string;

before(async () => {
  ctx = await startTestApp();
  const participant = await createUser(ctx.pool, { role: 'participant' });
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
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

describe('guarda da área de organizador', () => {
  test('visitante em GET /organizador vai para /entrar?next=%2Forganizador', async () => {
    const response = await request(ctx.baseUrl, '/organizador');

    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar?next=%2Forganizador');
  });

  test('visitante em GET /organizador/eventos/evt_x vai para /entrar com o caminho codificado em next', async () => {
    const response = await request(ctx.baseUrl, '/organizador/eventos/evt_x');

    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar?next=%2Forganizador%2Feventos%2Fevt_x');
  });

  test('visitante em POST numa ação da área vai para /entrar (a guarda vale para qualquer método)', async () => {
    const response = await request(ctx.baseUrl, '/organizador/eventos/evt_x/publicar', { form: { confirmar: '1' } });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar?next=%2Forganizador%2Feventos%2Fevt_x%2Fpublicar');
  });

  test('participante em GET /organizador recebe 403 "Acesso restrito a organizadores" sem dados de evento', async () => {
    const response = await request(ctx.baseUrl, '/organizador', { cookie: participantCookie });

    assert.equal(response.status, 403);
    assert.ok(mainOf(response.text).includes(RESTRICTED));
    assert.ok(!response.text.includes('Meus eventos'), 'nada da página Meus eventos');
    assert.ok(!response.text.includes('Você ainda não tem eventos'), 'nenhuma lista de eventos');
  });

  test('participante em GET /organizador/eventos/evt_x recebe 403 "Acesso restrito a organizadores" sem o id pedido', async () => {
    const response = await request(ctx.baseUrl, '/organizador/eventos/evt_x', { cookie: participantCookie });

    assert.equal(response.status, 403);
    assert.ok(mainOf(response.text).includes(RESTRICTED));
    assert.ok(!response.text.includes('evt_x'), 'o id do evento não aparece');
  });

  test('participante em POST numa ação da área recebe 403 "Acesso restrito a organizadores"', async () => {
    const response = await request(ctx.baseUrl, '/organizador/eventos/evt_x/publicar', {
      form: { confirmar: '1' },
      cookie: participantCookie,
    });

    assert.equal(response.status, 403);
    assert.ok(mainOf(response.text).includes(RESTRICTED));
  });

  test('organizador em GET /organizador recebe 200 com o título "Meus eventos" e o cabeçalho de organizador', async () => {
    const response = await request(ctx.baseUrl, '/organizador', { cookie: organizerCookie });

    assert.equal(response.status, 200);
    assert.match(response.text, /<h1>Meus eventos<\/h1>/);
    const header = headerOf(response.text);
    assert.ok(header.includes('>Meus eventos</a>') && header.includes('>Sair</button>'), 'links de organizador');
    assert.ok(!header.includes('>Meus ingressos</a>'), 'sem link de participante');
  });

  test('organizador passa pela guarda: rota inexistente da área responde 404 "Página não encontrada"', async () => {
    // /organizador/eventos/evt_x é a página de gestão desde a F02 ("Evento não encontrado", coberta em
    // eventsIsolation.test.ts); aqui vale uma rota que não existe na área.
    const response = await request(ctx.baseUrl, '/organizador/rota-inexistente', { cookie: organizerCookie });

    assert.equal(response.status, 404);
    assert.ok(mainOf(response.text).includes('Página não encontrada'));
  });
});

describe('GET /meus-ingressos', () => {
  test('visitante vai para /entrar?next=%2Fmeus-ingressos', async () => {
    const response = await request(ctx.baseUrl, '/meus-ingressos');

    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar?next=%2Fmeus-ingressos');
  });

  test('participante recebe 200 com o título "Meus ingressos" e "Você ainda não tem ingressos."', async () => {
    const response = await request(ctx.baseUrl, '/meus-ingressos', { cookie: participantCookie });

    assert.equal(response.status, 200);
    assert.match(response.text, /<h1>Meus ingressos<\/h1>/);
    assert.ok(mainOf(response.text).includes('Você ainda não tem ingressos.'));
  });

  test('organizador recebe 200 com a lista vazia', async () => {
    const response = await request(ctx.baseUrl, '/meus-ingressos', { cookie: organizerCookie });

    assert.equal(response.status, 200);
    assert.ok(mainOf(response.text).includes('Você ainda não tem ingressos.'));
  });

  test('visitante levado ao login volta à página pedida depois de entrar', async () => {
    const user = await createUser(ctx.pool);

    const guarded = await request(ctx.baseUrl, '/meus-ingressos');
    const loginPage = await request(ctx.baseUrl, guarded.location ?? '/entrar');
    const next = /name="next" value="([^"]*)"/.exec(loginPage.text)?.[1] ?? '';
    const login = await request(ctx.baseUrl, '/entrar', { form: { email: user.email, senha: user.password, next } });
    const target = await request(ctx.baseUrl, login.location ?? '/', { cookie: sessionCookieFrom(login) ?? '' });

    assert.equal(guarded.status, 303);
    assert.equal(loginPage.status, 200);
    assert.equal(login.status, 303);
    assert.equal(login.location, '/meus-ingressos');
    assert.equal(target.status, 200);
  });
});

describe('sessão', () => {
  test('sessão expirada vale como visitante', async () => {
    const user = await createUser(ctx.pool);
    const validToken = await insertSession(user.id, "now() + interval '1 hour'");
    const expiredToken = await insertSession(user.id, "now() - interval '1 minute'");

    const withValid = await request(ctx.baseUrl, '/meus-ingressos', { cookie: `catraca_session=${validToken}` });
    const withExpired = await request(ctx.baseUrl, '/meus-ingressos', { cookie: `catraca_session=${expiredToken}` });

    assert.equal(withValid.status, 200, 'a sessão válida gravada do mesmo jeito é aceita');
    assert.equal(withExpired.status, 303);
    assert.equal(withExpired.location, '/entrar?next=%2Fmeus-ingressos');
  });

  test('cookie de sessão desconhecido vale como visitante', async () => {
    const response = await request(ctx.baseUrl, '/meus-ingressos', { cookie: 'catraca_session=token-que-nao-existe' });

    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar?next=%2Fmeus-ingressos');
  });
});

describe('rota inexistente', () => {
  test('GET /api/nada responde 404 {"error":"not_found"} em JSON', async () => {
    const response = await request(ctx.baseUrl, '/api/nada');

    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    assert.equal(response.text, '{"error":"not_found"}');
  });

  test('GET fora de /api responde 404 com a página "Página não encontrada"', async () => {
    const response = await request(ctx.baseUrl, '/pagina-que-nao-existe');

    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
    assert.ok(mainOf(response.text).includes('Página não encontrada'));
  });

  test('POST /api/nada com JSON malformado responde 404 {"error":"not_found"}', async () => {
    const response = await request(ctx.baseUrl, '/api/nada', {
      body: '{',
      headers: { 'content-type': 'application/json' },
    });

    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    assert.equal(response.text, '{"error":"not_found"}');
  });
});

/** Grava direto no banco uma sessão com a validade dada e devolve o token do cookie. */
async function insertSession(userId: string, expiresAt: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await ctx.pool.query(
    `INSERT INTO sessions (id, token_hash, user_id, expires_at) VALUES ($1, $2, $3, ${expiresAt})`,
    [`ses_${randomBytes(8).toString('hex')}`, createHash('sha256').update(token).digest('hex'), userId],
  );
  return token;
}
