// Integração da vitrine e da página pública (SHOWCASE-01, R02): só evento publicado e não cancelado
// aparece ao público, com data, local e preço formatados, por HTTP contra o app real.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

const NOT_FOUND = 'Evento não encontrado';

let ctx: TestApp;
let organizerCookie: string;
let participantCookie: string;

before(async () => {
  ctx = await startTestApp();
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  const participant = await createUser(ctx.pool, { role: 'participant' });
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
  participantCookie = await loginCookie(ctx.baseUrl, participant.email, participant.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada evento leva um nome com marcador único; a vitrine é procurada pelo próprio evento.

interface CreatedEvent {
  id: string;
  name: string;
}

/** Cria um evento pelo formulário do organizador (lança se a criação não redirecionar). */
async function createEvent(overrides: Record<string, string> = {}): Promise<CreatedEvent> {
  const name = overrides.nome ?? `Show ${randomBytes(4).toString('hex')}`;
  const form = { nome: name, inicio: '2030-03-10T20:30', local: 'Bar do Zé', lotacao: '2', preco: '100,00', ...overrides };
  const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(response.location ?? '')?.[1];
  if (response.status !== 303 || !id) throw new Error(`criação falhou: ${response.status} ${response.location}`);
  return { id, name };
}

async function publish(event: CreatedEvent): Promise<void> {
  const response = await request(ctx.baseUrl, `/organizador/eventos/${event.id}/publicar`, {
    method: 'POST',
    cookie: organizerCookie,
  });
  if (response.status !== 303) throw new Error(`publicação falhou: ${response.status}`);
}

async function createPublished(overrides: Record<string, string> = {}): Promise<CreatedEvent> {
  const event = await createEvent(overrides);
  await publish(event);
  return event;
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

/** O item da vitrine do evento, ou `''`. */
function showcaseItem(page: string, event: CreatedEvent): string {
  return new RegExp(`<li class="event">(?:(?!</li>)[\\s\\S])*/eventos/${event.id}"[\\s\\S]*?</li>`).exec(page)?.[0] ?? '';
}

describe('GET / (vitrine)', () => {
  test('não mostra o evento em rascunho para o visitante', async () => {
    const draft = await createEvent();

    const response = await request(ctx.baseUrl, '/');

    assert.equal(response.status, 200);
    assert.ok(!response.text.includes(draft.name), 'nome do rascunho ausente');
    assert.ok(!response.text.includes(draft.id), 'id do rascunho ausente');
  });

  test('mostra o evento publicado com link, data e hora, local e preço "R$ 100,00"', async () => {
    const event = await createPublished();

    const response = await request(ctx.baseUrl, '/');

    assert.equal(response.status, 200);
    const item = showcaseItem(response.text, event);
    assert.ok(item.includes(`<a href="/eventos/${event.id}">${event.name}</a>`), 'nome com link para a página pública');
    assert.ok(item.includes('<span class="date">10/03/2030 20:30</span>'), 'data e hora');
    assert.ok(item.includes('<span class="venue">Bar do Zé</span>'), 'local');
    assert.ok(item.includes('<span class="price">R$ 100,00</span>'), 'preço');
  });

  test('ordena pela data de início: o evento de data anterior vem antes, mesmo criado depois', async () => {
    const later = await createPublished({ inicio: '2031-02-02T20:00' });
    const earlier = await createPublished({ inicio: '2031-01-01T20:00' });

    const response = await request(ctx.baseUrl, '/', { cookie: participantCookie });

    assert.equal(response.status, 200);
    const positions = [response.text.indexOf(`/eventos/${earlier.id}"`), response.text.indexOf(`/eventos/${later.id}"`)];
    assert.ok(positions[0] !== -1 && positions[1] !== -1, `os dois na vitrine: ${positions.join(', ')}`);
    assert.ok(positions[0] < positions[1], `anterior antes: ${positions.join(' < ')}`);
  });

  test('não mostra o evento cancelado', async () => {
    const event = await createPublished();
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [event.id]);

    const response = await request(ctx.baseUrl, '/');

    assert.equal(response.status, 200);
    assert.ok(!response.text.includes(event.name), 'nome do cancelado ausente');
  });

  test('continua mostrando o evento publicado cuja data de início já passou', async () => {
    const event = await createPublished();
    await ctx.pool.query("UPDATE events SET starts_at = now() - interval '1 day' WHERE id = $1", [event.id]);

    const listing = await request(ctx.baseUrl, '/');
    const page = await request(ctx.baseUrl, `/eventos/${event.id}`);

    assert.equal(listing.status, 200);
    assert.notEqual(showcaseItem(listing.text, event), '', 'item na vitrine');
    assert.equal(page.status, 200);
  });

  test('mostra o nome com HTML escapado', async () => {
    const event = await createPublished({ nome: `<b>Show</b> ${randomBytes(4).toString('hex')}` });

    const response = await request(ctx.baseUrl, '/');

    assert.equal(response.status, 200);
    assert.ok(!response.text.includes(event.name), 'o HTML do nome não vai cru');
    assert.ok(response.text.includes(event.name.replace('<b>', '&lt;b&gt;').replace('</b>', '&lt;/b&gt;')), 'nome escapado');
  });
});

describe('GET /eventos/:id (página pública)', () => {
  test('mostra nome, data e hora, local e preço do evento publicado', async () => {
    const event = await createPublished();

    const response = await request(ctx.baseUrl, `/eventos/${event.id}`);

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    assert.ok(main.includes(`<h1>${event.name}</h1>`), 'nome');
    assert.ok(main.includes('<dd class="date">10/03/2030 20:30</dd>'), 'data e hora');
    assert.ok(main.includes('<dd class="venue">Bar do Zé</dd>'), 'local');
    assert.ok(main.includes('<dd class="price">R$ 100,00</dd>'), 'preço');
  });

  test('responde 404 "Evento não encontrado" sem dados para rascunho (inclusive ao dono) e cancelado', async () => {
    const draft = await createEvent();
    const cancelled = await createPublished();
    await ctx.pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelled.id]);

    const responses = [
      [draft, await request(ctx.baseUrl, `/eventos/${draft.id}`)],
      [draft, await request(ctx.baseUrl, `/eventos/${draft.id}`, { cookie: organizerCookie })],
      [cancelled, await request(ctx.baseUrl, `/eventos/${cancelled.id}`)],
    ] as const;

    for (const [event, response] of responses) {
      assert.equal(response.status, 404);
      assert.ok(mainOf(response.text).includes(`<p class="error">${NOT_FOUND}</p>`), 'mensagem');
      assert.ok(!response.text.includes(event.name), 'sem o nome do evento');
    }
  });

  test('responde 404 "Evento não encontrado" para id inexistente, sem o formato evt_ ou com byte NUL', async () => {
    for (const id of ['evt_aaaaaaaaaaaaaaaa', 'qualquer', '%00']) {
      const response = await request(ctx.baseUrl, `/eventos/${id}`);

      assert.equal(response.status, 404, `id ${id}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${NOT_FOUND}</p>`), `mensagem para ${id}`);
    }
  });
});
