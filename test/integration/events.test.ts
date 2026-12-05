// Integração da área do organizador (ORG-EVENTS-01): criar, validar, editar e publicar eventos e a
// página de gestão por estado, por HTTP contra o app real e o Postgres dos gates.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { createUser, loginCookie } from '../support/auth.ts';
import { request } from '../support/http.ts';

// Textos exatos da spec da F02 (seção 5); os de data, lotação e preço vêm do PRD.
const MSG = {
  name: 'Informe o nome do evento',
  nameTooLong: 'O nome pode ter até 120 caracteres',
  startsAt: 'Informe a data e hora de início',
  startsAtPast: 'A data de início precisa estar no futuro',
  venue: 'Informe o local',
  capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
  capacityTooHigh: 'A lotação pode ser de no máximo 100.000',
  price: 'O preço precisa ser maior que zero',
  priceTooHigh: 'O preço pode ser de no máximo R$ 100.000,00',
  notFound: 'Evento não encontrado',
  cancelled: 'Evento cancelado não pode ser editado',
};

let ctx: TestApp;
let organizerId: string;
let organizerCookie: string;

before(async () => {
  ctx = await startTestApp();
  const organizer = await createUser(ctx.pool, { role: 'organizer' });
  organizerId = organizer.id;
  organizerCookie = await loginCookie(ctx.baseUrl, organizer.email, organizer.password);
});

after(async () => {
  await ctx.close();
});

// Limpeza (D7): o banco dos gates é descartável e a política de dados do GATES.md não prevê remoção
// por teste. Cada evento leva um nome com marcador único.

function uniqueName(prefix = 'Evento'): string {
  return `${prefix} ${randomBytes(4).toString('hex')}`;
}

/** Data e hora `days` dias a partir de hoje, no horário de São Paulo, no formato do campo. */
function localDateTime(days: number, time = '21:00'): string {
  const saoPaulo = new Date(Date.now() + days * 86_400_000 - 3 * 3_600_000);
  return `${saoPaulo.toISOString().slice(0, 10)}T${time}`;
}

function validForm(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    nome: uniqueName(),
    inicio: '2030-03-10T20:30',
    local: 'Bar do Zé',
    lotacao: '2',
    preco: '100,00',
    ...overrides,
  };
}

function mainOf(page: string): string {
  return /<main>([\s\S]*?)<\/main>/.exec(page)?.[1] ?? '';
}

function fieldError(message: string): string {
  return `<span class="field-error">${message}</span>`;
}

/** Cria um evento pelo formulário e devolve o id (lança se a criação não redirecionar à gestão). */
async function createEvent(cookie: string, form: Record<string, string>): Promise<string> {
  const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(response.location ?? '')?.[1];
  if (response.status !== 303 || !id) {
    throw new Error(`criação falhou: ${response.status} ${response.location}`);
  }
  return id;
}

async function publish(cookie: string, id: string): Promise<void> {
  const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, { method: 'POST', cookie });
  if (response.status !== 303) throw new Error(`publicação falhou: ${response.status}`);
}

interface EventRow {
  organizer_id: string;
  name: string;
  venue: string;
  capacity: number;
  price_cents: number;
  status: string;
  starts_at: Date;
  updated_at: Date;
}

async function readEvent(id: string): Promise<EventRow | undefined> {
  const { rows } = await ctx.pool.query<EventRow>(
    'SELECT organizer_id, name, venue, capacity, price_cents, status, starts_at, updated_at FROM events WHERE id = $1',
    [id],
  );
  return rows[0];
}

async function countByName(name: string): Promise<number> {
  const { rows } = await ctx.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM events WHERE name = $1', [name]);
  return rows[0]?.n ?? -1;
}

/** Estado que só a F07 alcança pela interface: posto direto no banco. */
async function setStatus(id: string, status: string): Promise<void> {
  await ctx.pool.query('UPDATE events SET status = $2 WHERE id = $1', [id, status]);
}

describe('POST /organizador/eventos', () => {
  test('cria o evento em rascunho e redireciona para a página de gestão dele', async () => {
    const form = validForm();

    const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

    assert.equal(response.status, 303);
    const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(response.location ?? '')?.[1] ?? '';
    assert.match(id, /^evt_[a-z2-7]{16}$/);
    const row = await readEvent(id);
    assert.deepEqual(row && { ...row, updated_at: undefined }, {
      organizer_id: organizerId,
      name: form.nome,
      venue: 'Bar do Zé',
      capacity: 2,
      price_cents: 10000,
      status: 'draft',
      starts_at: new Date('2030-03-10T23:30:00.000Z'),
      updated_at: undefined,
    });
    const page = await request(ctx.baseUrl, response.location ?? '', { cookie: organizerCookie });
    assert.equal(page.status, 200);
    const main = mainOf(page.text);
    assert.ok(main.includes(`<h1>${form.nome}</h1>`), 'título com o nome');
    assert.ok(main.includes('<p class="notice">Evento criado como rascunho.</p>'), 'aviso de criação');
    assert.ok(main.includes('Estado: <strong class="status">Rascunho</strong>'), 'estado Rascunho');
    for (const value of [form.nome, '2030-03-10T20:30', 'Bar do Zé', '2', '100,00']) {
      assert.ok(main.includes(`value="${value}"`), `campo preenchido com ${value}`);
    }
    assert.ok(main.includes('>Salvar alterações</button>'), 'botão Salvar alterações');
    assert.ok(main.includes('>Publicar</button>'), 'botão Publicar');
  });

  test('ignora estado e dono enviados no corpo: nasce rascunho do organizador da sessão', async () => {
    const other = await createUser(ctx.pool, { role: 'organizer' });

    const id = await createEvent(organizerCookie, { ...validForm(), status: 'published', organizer_id: other.id });

    const row = await readEvent(id);
    assert.deepEqual(row && [row.status, row.organizer_id], ['draft', organizerId]);
  });

  test('com a data de ontem responde 422 "A data de início precisa estar no futuro" e não grava', async () => {
    const form = validForm({ inicio: localDateTime(-1) });

    const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(fieldError(MSG.startsAtPast)), 'mensagem junto do campo');
    assert.equal(await countByName(form.nome), 0);
  });

  test('com lotação 0, 2.5 ou abc responde 422 com a mensagem de lotação e não grava', async () => {
    for (const lotacao of ['0', '2.5', 'abc']) {
      const form = validForm({ lotacao });

      const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

      assert.equal(response.status, 422, `lotacao ${lotacao}`);
      assert.ok(mainOf(response.text).includes(fieldError(MSG.capacity)), `mensagem para lotacao ${lotacao}`);
      assert.equal(await countByName(form.nome), 0, `nada gravado para lotacao ${lotacao}`);
    }
  });

  test('com preço 0, -10 ou abc responde 422 com a mensagem de preço e não grava', async () => {
    for (const preco of ['0', '-10', 'abc']) {
      const form = validForm({ preco });

      const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

      assert.equal(response.status, 422, `preco ${preco}`);
      assert.ok(mainOf(response.text).includes(fieldError(MSG.price)), `mensagem para preco ${preco}`);
      assert.equal(await countByName(form.nome), 0, `nada gravado para preco ${preco}`);
    }
  });

  test('com nome, data e local vazios mostra as três mensagens e mantém lotação e preço digitados', async () => {
    const form = { nome: '', inicio: '', local: '', lotacao: '37', preco: '123,45' };

    const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    for (const message of [MSG.name, MSG.startsAt, MSG.venue]) {
      assert.ok(main.includes(fieldError(message)), message);
    }
    assert.ok(main.includes('name="lotacao" inputmode="numeric" value="37"'), 'lotação mantida');
    assert.ok(main.includes('name="preco" inputmode="decimal" value="123,45"'), 'preço mantido');
  });

  test('aceita o preço como "150", "150,00" e "150.00" e grava 15000 centavos nos três', async () => {
    for (const preco of ['150', '150,00', '150.00']) {
      const id = await createEvent(organizerCookie, validForm({ preco }));

      const row = await readEvent(id);
      const page = await request(ctx.baseUrl, `/organizador/eventos/${id}`, { cookie: organizerCookie });

      assert.equal(row?.price_cents, 15000, `preco ${preco}`);
      assert.equal(page.status, 200);
      assert.ok(mainOf(page.text).includes('name="preco" inputmode="decimal" value="150,00"'), `campo para ${preco}`);
    }
  });

  test('acima dos limites (nome com 121, lotação 100001, preço 100000,01) mostra as mensagens de máximo', async () => {
    const form = validForm({ nome: 'n'.repeat(121), lotacao: '100001', preco: '100000,01' });

    const response = await request(ctx.baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    for (const message of [MSG.nameTooLong, MSG.capacityTooHigh, MSG.priceTooHigh]) {
      assert.ok(main.includes(fieldError(message)), message);
    }
    assert.equal(await countByName('n'.repeat(121)), 0);
  });
});

describe('POST /organizador/eventos — entradas hostis e de outro tipo', () => {
  test('guarda HTML e SQL do nome e do local como texto e os mostra escapados', async () => {
    const name = `<script>alert(1)</script> ${randomBytes(4).toString('hex')}`;
    const venue = "'; DROP TABLE events; --";

    const id = await createEvent(organizerCookie, validForm({ nome: name, local: venue }));

    const row = await readEvent(id);
    assert.deepEqual(row && [row.name, row.venue], [name, venue]);
    const page = await request(ctx.baseUrl, `/organizador/eventos/${id}`, { cookie: organizerCookie });
    assert.equal(page.status, 200);
    assert.ok(!page.text.includes('<script>alert(1)</script>'), 'o HTML do nome não é executável');
    assert.ok(page.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'o nome aparece escapado');
    assert.ok(page.text.includes('value="&#39;; DROP TABLE events; --"'), 'o local aparece escapado');
  });

  test('com o campo nome repetido (chega como lista) responde 422 "Informe o nome do evento"', async () => {
    const body = 'nome=Show+A&nome=Show+B&inicio=2030-03-10T20%3A30&local=Bar&lotacao=2&preco=100';

    const response = await request(ctx.baseUrl, '/organizador/eventos', {
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      cookie: organizerCookie,
    });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(fieldError(MSG.name)));
  });
});

describe('GET /organizador/eventos/novo', () => {
  test('mostra o formulário com os cinco campos e o botão "Criar evento"', async () => {
    const response = await request(ctx.baseUrl, '/organizador/eventos/novo', { cookie: organizerCookie });

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    assert.ok(main.includes('<h1>Novo evento</h1>'), 'título');
    assert.ok(main.includes('<form method="post" action="/organizador/eventos"'), 'envia para POST /organizador/eventos');
    for (const label of ['Nome', 'Data e hora de início', 'Local', 'Lotação', 'Preço (R$)']) {
      assert.ok(main.includes(`<label>${label} <input`), `rótulo ${label}`);
    }
    assert.ok(main.includes('name="inicio" type="datetime-local"'), 'data em datetime-local');
    assert.ok(main.includes('<button type="submit">Criar evento</button>'), 'botão Criar evento');
  });
});

describe('GET /organizador', () => {
  test('lista o evento criado com link para a gestão, a data formatada e o estado "Rascunho"', async () => {
    const form = validForm();
    const id = await createEvent(organizerCookie, form);

    const response = await request(ctx.baseUrl, '/organizador', { cookie: organizerCookie });

    assert.equal(response.status, 200);
    const item = new RegExp(`<li class="event">(?:(?!</li>)[\\s\\S])*${id}[\\s\\S]*?</li>`).exec(response.text)?.[0] ?? '';
    assert.ok(item.includes(`<a href="/organizador/eventos/${id}">${form.nome}</a>`), 'nome com link para a gestão');
    assert.ok(item.includes('<span class="date">10/03/2030 20:30</span>'), 'data formatada');
    assert.ok(item.includes('<span class="status">Rascunho</span>'), 'estado');
  });

  test('sem eventos mostra "Você ainda não tem eventos." e o link "Novo evento"', async () => {
    const fresh = await createUser(ctx.pool, { role: 'organizer' });
    const cookie = await loginCookie(ctx.baseUrl, fresh.email, fresh.password);

    const response = await request(ctx.baseUrl, '/organizador', { cookie });

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    assert.ok(main.includes('<p>Você ainda não tem eventos.</p>'), 'lista vazia');
    assert.ok(main.includes('<a href="/organizador/eventos/novo">Novo evento</a>'), 'link Novo evento');
  });

  test('lista os três estados pela data de início: Publicado, Rascunho e Cancelado', async () => {
    const fresh = await createUser(ctx.pool, { role: 'organizer' });
    const cookie = await loginCookie(ctx.baseUrl, fresh.email, fresh.password);
    const may = await createEvent(cookie, validForm({ inicio: '2030-05-01T20:00' }));
    const april = await createEvent(cookie, validForm({ inicio: '2030-04-01T20:00' }));
    const june = await createEvent(cookie, validForm({ inicio: '2030-06-01T20:00' }));
    await publish(cookie, april);
    await setStatus(june, 'cancelled');

    const response = await request(ctx.baseUrl, '/organizador', { cookie });

    assert.equal(response.status, 200);
    const items = [...response.text.matchAll(/<li class="event">([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? '');
    const summary = items.map((item) => [
      /eventos\/(evt_[a-z2-7]{16})/.exec(item)?.[1],
      /<span class="status">([^<]*)<\/span>/.exec(item)?.[1],
    ]);
    assert.deepEqual(summary, [
      [april, 'Publicado'],
      [may, 'Rascunho'],
      [june, 'Cancelado'],
    ]);
  });
});

describe('GET /organizador/eventos/:id', () => {
  test('em evento publicado mostra "Estado: Publicado", o link "Ver na vitrine" e nenhum "Publicar"', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await publish(organizerCookie, id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}`, { cookie: organizerCookie });

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    assert.ok(main.includes('Estado: <strong class="status">Publicado</strong>'), 'estado Publicado');
    assert.ok(main.includes(`<a href="/eventos/${id}">Ver na vitrine</a>`), 'link para a página pública');
    assert.ok(main.includes('>Salvar alterações</button>'), 'continua editável');
    assert.ok(!main.includes('>Publicar</button>'), 'sem botão Publicar');
  });

  test('em evento cancelado mostra "Estado: Cancelado" e os dados só para leitura, sem formulário de edição nem de publicação', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await setStatus(id, 'cancelled');

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}`, { cookie: organizerCookie });

    assert.equal(response.status, 200);
    const main = mainOf(response.text);
    assert.ok(main.includes('Estado: <strong class="status">Cancelado</strong>'), 'estado Cancelado');
    // A seção de check-in (F05) continua com o seu formulário; edição e publicação somem.
    assert.ok(!main.includes(`action="/organizador/eventos/${id}/editar"`), 'nenhum formulário de edição');
    assert.ok(!main.includes(`action="/organizador/eventos/${id}/publicar"`), 'nenhum formulário de publicação');
    assert.ok(!main.includes('Salvar alterações') && !main.includes('>Publicar<'), 'sem Salvar alterações nem Publicar');
    for (const value of ['<dd>10/03/2030 20:30</dd>', '<dd>Bar do Zé</dd>', '<dd>2</dd>', '<dd>R$ 100,00</dd>']) {
      assert.ok(main.includes(value), `dado ${value}`);
    }
  });
});

describe('GET /organizador/eventos/:id — não encontrado e avisos', () => {
  test('com id inexistente, sem o formato evt_ ou com byte NUL responde 404 "Evento não encontrado"', async () => {
    for (const id of ['evt_aaaaaaaaaaaaaaaa', 'qualquer', '%00']) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${id}`, { cookie: organizerCookie });

      assert.equal(response.status, 404, `id ${id}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.notFound}</p>`), `mensagem para ${id}`);
    }
  });

  test('ignora um aviso desconhecido no endereço, sem repeti-lo na página', async () => {
    const id = await createEvent(organizerCookie, validForm());

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}?aviso=%3Cb%3Exyz%3C%2Fb%3E`, {
      cookie: organizerCookie,
    });

    assert.equal(response.status, 200);
    assert.ok(!response.text.includes('class="notice"'), 'nenhum aviso');
    assert.ok(!response.text.includes('xyz'), 'o valor do endereço não aparece');
  });
});

describe('POST /organizador/eventos/:id/editar', () => {
  test('salva os novos valores do rascunho e volta à gestão com "Alterações salvas."', async () => {
    const id = await createEvent(organizerCookie, validForm());
    const form = { nome: uniqueName('Editado'), inicio: '2030-07-15T19:45', local: 'Teatro', lotacao: '4', preco: '120,00' };

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, { form, cookie: organizerCookie });

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${id}?aviso=salvo`);
    const row = await readEvent(id);
    assert.deepEqual(row && [row.name, row.starts_at, row.venue, row.capacity, row.price_cents, row.status], [
      form.nome,
      new Date('2030-07-15T22:45:00.000Z'),
      'Teatro',
      4,
      12000,
      'draft',
    ]);
    const page = await request(ctx.baseUrl, response.location ?? '', { cookie: organizerCookie });
    const main = mainOf(page.text);
    assert.ok(main.includes('<p class="notice">Alterações salvas.</p>'), 'aviso');
    for (const value of [form.nome, '2030-07-15T19:45', 'Teatro', '4', '120,00']) {
      assert.ok(main.includes(`value="${value}"`), `campo com ${value}`);
    }
  });

  test('com a data de ontem responde 422 "A data de início precisa estar no futuro" e não muda nada', async () => {
    const id = await createEvent(organizerCookie, validForm());
    const before = await readEvent(id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, {
      form: validForm({ inicio: localDateTime(-1) }),
      cookie: organizerCookie,
    });

    assert.equal(response.status, 422);
    assert.ok(mainOf(response.text).includes(fieldError(MSG.startsAtPast)), 'mensagem junto do campo');
    assert.deepEqual(await readEvent(id), before);
  });

  test('em evento publicado aceita preço 150,00 e lotação 3, mostra "Alterações salvas." e continua publicado', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await publish(organizerCookie, id);
    const name = (await readEvent(id))?.name ?? '';

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, {
      form: validForm({ nome: name, preco: '150,00', lotacao: '3' }),
      cookie: organizerCookie,
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${id}?aviso=salvo`);
    const row = await readEvent(id);
    assert.deepEqual(row && [row.price_cents, row.capacity, row.status], [15000, 3, 'published']);
    const page = await request(ctx.baseUrl, response.location ?? '', { cookie: organizerCookie });
    const main = mainOf(page.text);
    assert.ok(main.includes('<p class="notice">Alterações salvas.</p>'), 'aviso');
    assert.ok(main.includes('Estado: <strong class="status">Publicado</strong>'), 'continua Publicado');
  });

  test('com lotação 0 e preço abc responde 422 com as duas mensagens, mantém o digitado e não muda nada', async () => {
    const id = await createEvent(organizerCookie, validForm());
    const before = await readEvent(id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, {
      form: validForm({ lotacao: '0', preco: 'abc' }),
      cookie: organizerCookie,
    });

    assert.equal(response.status, 422);
    const main = mainOf(response.text);
    assert.ok(main.includes(fieldError(MSG.capacity)) && main.includes(fieldError(MSG.price)), 'as duas mensagens');
    assert.ok(main.includes('value="0"') && main.includes('value="abc"'), 'valores digitados');
    assert.deepEqual(await readEvent(id), before);
  });

  test('em evento cancelado responde 409 "Evento cancelado não pode ser editado", com campos válidos ou não', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await setStatus(id, 'cancelled');
    const before = await readEvent(id);

    for (const form of [validForm(), validForm({ lotacao: '0' })]) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, { form, cookie: organizerCookie });

      assert.equal(response.status, 409, `lotacao ${form.lotacao}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.cancelled}</p>`), 'mensagem de cancelado');
    }
    assert.deepEqual(await readEvent(id), before);
  });

  test('com id inexistente ou sem o formato evt_ responde 404 "Evento não encontrado"', async () => {
    for (const id of ['evt_aaaaaaaaaaaaaaaa', 'qualquer']) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/editar`, {
        form: validForm(),
        cookie: organizerCookie,
      });

      assert.equal(response.status, 404, `id ${id}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.notFound}</p>`), `mensagem para ${id}`);
    }
  });
});

describe('POST /organizador/eventos/:id/publicar', () => {
  test('publica o rascunho e volta à gestão com "Evento publicado."', async () => {
    const id = await createEvent(organizerCookie, validForm());

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, {
      method: 'POST',
      cookie: organizerCookie,
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${id}?aviso=publicado`);
    assert.equal((await readEvent(id))?.status, 'published');
    const page = await request(ctx.baseUrl, response.location ?? '', { cookie: organizerCookie });
    assert.ok(mainOf(page.text).includes('<p class="notice">Evento publicado.</p>'), 'aviso');
  });

  test('em evento já publicado volta à gestão sem aviso e sem mudar nada', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await publish(organizerCookie, id);
    const before = await readEvent(id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, {
      method: 'POST',
      cookie: organizerCookie,
    });

    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${id}`);
    assert.deepEqual(await readEvent(id), before);
  });

  test('em evento cancelado responde 409 "Evento cancelado não pode ser editado" e não muda nada', async () => {
    const id = await createEvent(organizerCookie, validForm());
    await setStatus(id, 'cancelled');
    const before = await readEvent(id);

    const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, {
      method: 'POST',
      cookie: organizerCookie,
    });

    assert.equal(response.status, 409);
    assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.cancelled}</p>`), 'mensagem de cancelado');
    assert.deepEqual(await readEvent(id), before);
  });

  test('com id inexistente ou sem o formato evt_ responde 404 "Evento não encontrado"', async () => {
    for (const id of ['evt_aaaaaaaaaaaaaaaa', 'qualquer']) {
      const response = await request(ctx.baseUrl, `/organizador/eventos/${id}/publicar`, {
        method: 'POST',
        cookie: organizerCookie,
      });

      assert.equal(response.status, 404, `id ${id}`);
      assert.ok(mainOf(response.text).includes(`<p class="error">${MSG.notFound}</p>`), `mensagem para ${id}`);
    }
  });
});
