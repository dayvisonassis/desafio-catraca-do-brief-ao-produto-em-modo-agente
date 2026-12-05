// Teste-semente do harness (infraestrutura do gate, não da feature): prova que o app sobe contra
// o banco de teste e responde por HTTP. Os testes de feature ficam com as test-writers.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp, type TestApp } from '../support/app.ts';
import { request } from '../support/http.ts';

let ctx: TestApp;

before(async () => {
  ctx = await startTestApp();
});

after(async () => {
  await ctx.close();
});

test('harness: o app sobe contra o banco de teste e responde em /healthz', async () => {
  const response = await request(ctx.baseUrl, '/healthz');
  assert.equal(response.status, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
});
