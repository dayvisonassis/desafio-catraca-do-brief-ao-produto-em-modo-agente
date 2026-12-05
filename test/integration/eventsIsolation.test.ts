// Integração do isolamento da área de organizador (ISOLATION-01, R13) e do XF-01 (F01 → F02): outro
// organizador, o participante e o visitante não veem nem operam eventos alheios, pela lista, pelo
// endereço direto ou pelas ações.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { seed, SEED_PASSWORD } from '../../src/db/seed.ts';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const NOT_FOUND = 'Evento não encontrado';
const RESTRICTED = 'Acesso restrito a organizadores';

let ctx: TestApp;
let ownerCookie: string;
let otherOrganizerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const owner = await createUser(ctx.pool, { role: 'organizer' });
  const otherOrganizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  ownerCookie = await loginCookie(ctx.baseUrl, owner.email, owner.password);
  otherOrganizerCookie = await loginCookie(ctx.baseUrl, otherOrganizer.email, otherOrganizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada evento leva nome e local com marcador único.

interface SecretEvent {
  id: string;
  name: string;
  venue: string;
}

/** Cria, como o dono, um rascunho com dados fáceis de procurar (lotação 37, preço 123,45). */
async function createSecretEvent(cookie: string): Promise<SecretEvent> {
  const token = randomBytes(4).toString('hex');
  const name = `Segredo ${token}`;
  const venue = `Local Secreto ${token}`;
  const form = { nome: name, inicio: '2030-03-10T20:30', local: venue, lotacao: '37', preco: '123,45' };
  const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(response.location ?? '')?.[1];
  if (response.status !== 303 || !id) throw new Error(`criação falhou: ${response.status} ${response.location}`);
  return { id, name, venue };
}

interface EventRow {
  organizer_id: string;
  name: string;
  venue: string;
  capacity: number;
  price_cents: number;
  status: string;
  updated_at: Date;
}

async function readEvent(id: string): Promise<EventRow | undefined> {
  const { rows } = await ctx.pool.query<EventRow>(
    'SELECT organizer_id, name, venue, capacity, price_cents, status, updated_at FROM events WHERE id = $1',
    [id],
  );
  return rows[0];
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

/** Nenhum dado do evento na página inteira (título incluído); o id do endereço não conta. */
function leaks(page: string, event: SecretEvent): string[] {
  return [event.name, event.venue, '123,45', 'value="37"', '>37<'].filter((value) => page.includes(value));
}

const validEdit = { nome: 'Invasão', inicio: '2030-04-01T20:00', local: 'Outro lugar', lotacao: '99', preco: '1,00' };

describe('área de organizador com a sessão de outro organizador', () => {
  test('"Meus eventos" de outro organizador não lista o evento do dono', async () => {
    const event = await createSecretEvent(ownerCookie);

    const response = await request(ctx.baseUrl, '/organizador', { cookie: otherOrganizerCookie });

    assert.equal(response.status, 200);
    assert.deepEqual(leaks(response.text, event), []);
    assert.ok(!response.text.includes(event.id), 'nem o id do evento');
  });

  test('a página de gestão do evento alheio responde 404 "Evento não encontrado" sem nenhum dado dele', async () => {
    const event = await createSecretEvent(ownerCookie);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${event.id}`, { cookie: otherOrganizerCookie });

    assert.equal(response.status, 404);
    assert.ok(mainOf(response.text).includes(`<p class="error">${NOT_FOUND}</p>`), 'mensagem');
    assert.deepEqual(leaks(response.text, event), []);
  });

  test('editar o evento alheio responde 404 "Evento não encontrado", com campos válidos ou não, e nada muda', async () => {
    const event = await createSecretEvent(ownerCookie);
    const before = await readEvent(event.id);

    for (const form of [validEdit, { ...validEdit, lotacao: '0' }]) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, {
        form,
        cookie: otherOrganizerCookie,
      });

      assert.equal(response.status, 404, `lotacao ${form.lotacao}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${NOT_FOUND}</p>`), 'mensagem');
      assert.deepEqual(leaks(response.text, event), []);
    }
    assert.deepEqual(await readEvent(event.id), before);
  });

  test('publicar o evento alheio responde 404 "Evento não encontrado" e ele continua rascunho', async () => {
    const event = await createSecretEvent(ownerCookie);
    const before = await readEvent(event.id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, {
      method: 'POST',
      cookie: otherOrganizerCookie,
    });

    assert.equal(response.status, 404);
    assert.ok(mainOf(response.text).includes(`<p class="error">${NOT_FOUND}</p>`), 'mensagem');
    assert.deepEqual(await readEvent(event.id), before);
    assert.equal(before?.status, 'draft');
  });
});

describe('área de organizador com sessão de participante e sem sessão', () => {
  test('participante recebe 403 "Acesso restrito a organizadores" na gestão, ao editar e ao publicar, sem dados', async () => {
    const event = await createSecretEvent(ownerCookie);
    const before = await readEvent(event.id);

    const responses = [
      await request(ctx.baseUrl, `/organizador/eventos/${event.id}`, { cookie: participantCookie }),
      await request(ctx.baseUrl, `/organizador/eventos/${event.id}/editar`, { form: validEdit, cookie: participantCookie }),
      await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, { method: 'POST', cookie: participantCookie }),
    ];

    for (const response of responses) {
      assert.equal(response.status, 403);
      assert.ok(mainOf(response.text).includes(RESTRICTED), 'mensagem de acesso restrito');
      assert.deepEqual(leaks(response.text, event), []);
    }
    assert.deepEqual(await readEvent(event.id), before);
  });

  test('visitante é levado ao login na gestão, ao editar e ao publicar, e nada muda', async () => {
    const event = await createSecretEvent(ownerCookie);
    const before = await readEvent(event.id);
    const base = `/organizador/eventos/${event.id}`;

    const responses = [
      await request(ctx.baseUrl, base),
      await request(ctx.baseUrl, `${base}/editar`, { form: validEdit }),
      await request(ctx.baseUrl, `${base}/publicar`, { method: 'POST' }),
    ];

    assert.deepEqual(
      responses.map((response) => [response.status, response.location]),
      [
        [303, `/entrar?next=${encodeURIComponent(base)}`],
        [303, `/entrar?next=${encodeURIComponent(`${base}/editar`)}`],
        [303, `/entrar?next=${encodeURIComponent(`${base}/publicar`)}`],
      ],
    );
    assert.deepEqual(await readEvent(event.id), before);
  });

  test('participante e visitante não criam evento: 403 e 303, e nada é gravado', async () => {
    const name = `Intruso ${randomBytes(4).toString('hex')}`;
    const form = { nome: name, inicio: '2030-03-10T20:30', local: 'Bar', lotacao: '2', preco: '100' };

    const asParticipant = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: participantCookie });
    const asVisitor = await request(ctx.baseUrl, '/organizador/eventos', { form });

    assert.equal(asParticipant.status, 403);
    assert.deepEqual([asVisitor.status, asVisitor.location], [303, '/entrar?next=%2Forganizador%2Feventos']);
    const { rows } = await ctx.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM events WHERE name = $1', [name]);
    assert.equal(rows[0]?.n, 0);
  });
});

describe('XF-01 (F01 → F02): contas da seed na área de organizador', () => {
  test('o organizador A da seed chega a "Meus eventos" com o próprio evento; o participante da seed e o visitante não', async () => {
    await seed(ctx.pool);
    const loginA = await request(ctx.baseUrl, '/entrar', {
      form: { email: 'organizador.a@catraca.local', senha: SEED_PASSWORD },
    });
    const cookieA = await loginCookie(ctx.baseUrl, 'organizador.a@catraca.local', SEED_PASSWORD);
    const cookieP = await loginCookie(ctx.baseUrl, 'participante@catraca.local', SEED_PASSWORD);
    const event = await createSecretEvent(cookieA);

    const listA = await request(ctx.baseUrl, '/organizador', { cookie: cookieA });
    const listP = await request(ctx.baseUrl, '/organizador', { cookie: cookieP });
    const pageP = await request(ctx.baseUrl, `/organizador/eventos/${event.id}`, { cookie: cookieP });
    const listVisitor = await request(ctx.baseUrl, '/organizador');
    const pageVisitor = await request(ctx.baseUrl, `/organizador/eventos/${event.id}`);

    assert.deepEqual([loginA.status, loginA.location], [303, '/organizador']);
    assert.equal(listA.status, 200);
    const item = new RegExp(`<li class="event">(?:(?!</li>)[\\s\\S])*${event.id}[\\s\\S]*?</li>`).exec(listA.text)?.[0] ?? '';
    assert.ok(item.includes(`>${event.name}</a>`) && item.includes('<span class="status">Rascunho</span>'), 'evento na lista');
    for (const response of [listP, pageP]) {
      assert.equal(response.status, 403);
      assert.ok(mainOf(response.text).includes(RESTRICTED), 'acesso restrito');
      assert.deepEqual(leaks(response.text, event), []);
    }
    assert.deepEqual(
      [listVisitor.status, listVisitor.location, pageVisitor.status],
      [303, '/entrar?next=%2Forganizador', 303],
    );
  });
});
