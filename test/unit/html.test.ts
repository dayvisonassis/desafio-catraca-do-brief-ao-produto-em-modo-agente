import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { escapeHtml, html, raw } from '../../src/lib/html.ts';

describe('html', () => {
  test('escapa interpolações de texto', () => {
    const result = html`<p>${'<script>alert("x")</script>'}</p>`;

    assert.equal(result.value, '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
  });

  test('insere o conteúdo de raw() sem escapar', () => {
    const result = html`<div>${raw('<b>negrito</b>')}</div>`;

    assert.equal(result.value, '<div><b>negrito</b></div>');
  });

  test('insere o resultado de outro html sem escapar de novo', () => {
    const inner = html`<p>${'a & b'}</p>`;

    const result = html`<div>${inner}</div>`;

    assert.equal(result.value, '<div><p>a &amp; b</p></div>');
  });

  test('junta uma lista de fragmentos html sem separador', () => {
    const items = ['<a>', 'b&c'].map((item) => html`<li>${item}</li>`);

    const result = html`<ul>${items}</ul>`;

    assert.equal(result.value, '<ul><li>&lt;a&gt;</li><li>b&amp;c</li></ul>');
  });

  test('escapa cada texto de uma lista', () => {
    const result = html`<p>${['<i>', "it's"]}</p>`;

    assert.equal(result.value, '<p>&lt;i&gt;it&#39;s</p>');
  });

  test('não escreve nada para null, undefined e false', () => {
    const result = html`<p>${null}${undefined}${false}</p>`;

    assert.equal(result.value, '<p></p>');
  });

  test('escreve o número 0 e o booleano true como texto', () => {
    const result = html`<p>${0}|${true}</p>`;

    assert.equal(result.value, '<p>0|true</p>');
  });
});

describe('escapeHtml', () => {
  test('escapa os cinco caracteres especiais do HTML', () => {
    const result = escapeHtml(`<a href="x" title='y'>Tom & Jerry</a>`);

    assert.equal(result, '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/a&gt;');
  });

  test('mantém sem mudança um texto sem caracteres especiais', () => {
    const result = escapeHtml('Olá, São Paulo! 100% (R$ 350,00)');

    assert.equal(result, 'Olá, São Paulo! 100% (R$ 350,00)');
  });
});
