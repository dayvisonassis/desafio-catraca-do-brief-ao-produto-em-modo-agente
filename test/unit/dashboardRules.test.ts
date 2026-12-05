import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DASHBOARD_LABELS,
  DASHBOARD_METRICS,
  DASHBOARD_TITLE,
  type DashboardCounts,
  dashboardItems,
} from '../../src/dashboard/rules.ts';

/** Contagens de um evento publicado sem vendas, com os campos do caso sobrescritos. */
function counts(overrides: Partial<DashboardCounts> = {}): DashboardCounts {
  return {
    capacity: 10,
    eventStatus: 'published',
    confirmed: 0,
    pending: 0,
    checkIns: 0,
    refunded: 0,
    revenueCents: 0,
    ...overrides,
  };
}

/** Valor exibido de uma métrica do painel. */
function valueOf(items: ReturnType<typeof dashboardItems>, metric: string): string | undefined {
  return items.find((item) => item.metric === metric)?.value;
}

describe('regras do painel', () => {
  test('DASHBOARD_LABELS e DASHBOARD_METRICS trazem os seis rótulos exatos da R12, nesta ordem', () => {
    assert.equal(DASHBOARD_TITLE, 'Painel');
    assert.deepEqual(
      [...DASHBOARD_METRICS],
      ['confirmed', 'pending', 'check_ins', 'available_seats', 'revenue', 'refunded'],
    );
    assert.deepEqual(
      DASHBOARD_METRICS.map((metric) => DASHBOARD_LABELS[metric]),
      ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'],
    );
    assert.deepEqual(
      dashboardItems(counts()).map((item) => item.label),
      ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'],
    );
  });

  test('evento sem vendas dá zeros, a lotação em Vagas disponíveis e R$ 0,00', () => {
    const expected = [
      { metric: 'confirmed', label: 'Confirmados', value: '0' },
      { metric: 'pending', label: 'Pendentes', value: '0' },
      { metric: 'check_ins', label: 'Check-ins', value: '0' },
      { metric: 'available_seats', label: 'Vagas disponíveis', value: '7' },
      { metric: 'revenue', label: 'Receita', value: 'R$ 0,00' },
      { metric: 'refunded', label: 'Estornados', value: '0' },
    ];
    assert.deepEqual(dashboardItems(counts({ capacity: 7, eventStatus: 'published' })), expected);
    assert.deepEqual(dashboardItems(counts({ capacity: 7, eventStatus: 'draft' })), expected);
  });

  test('Vagas disponíveis é lotação menos pendentes e confirmados (R05)', () => {
    const items = dashboardItems(
      counts({ capacity: 10, confirmed: 3, pending: 1, checkIns: 1, refunded: 2, revenueCents: 24000 }),
    );
    // 10 − (3 confirmados + 1 pendente) = 6; os 2 estornados não ocupam vaga.
    assert.equal(valueOf(items, 'available_seats'), '6');
  });

  test('Vagas disponíveis é 0 em evento cancelado e nunca negativo', () => {
    const cancelled = dashboardItems(counts({ capacity: 5, eventStatus: 'cancelled', confirmed: 2, revenueCents: 8000 }));
    assert.equal(valueOf(cancelled, 'available_seats'), '0');

    const overbooked = dashboardItems(counts({ capacity: 3, eventStatus: 'published', confirmed: 3, pending: 2 }));
    assert.equal(valueOf(overbooked, 'available_seats'), '0');
  });

  test('Receita vem de formatBRL com espaço comum', () => {
    const revenues = [35000, 0, 150000].map((revenueCents) => valueOf(dashboardItems(counts({ revenueCents })), 'revenue'));
    assert.deepEqual(revenues, ['R$ 350,00', 'R$ 0,00', 'R$ 1.500,00']);
    for (const revenue of revenues) {
      assert.equal(revenue?.includes('\u00a0'), false);
      assert.equal(revenue?.startsWith('R$\u0020'), true);
    }
  });

  test('Check-ins, Pendentes e Estornados passam como vieram, sem separador de milhar', () => {
    const items = dashboardItems(
      counts({ capacity: 2000, confirmed: 1000, pending: 3, checkIns: 2, refunded: 4, revenueCents: 100000 }),
    );
    assert.deepEqual(
      items.map((item) => [item.label, item.value]),
      [
        ['Confirmados', '1000'],
        ['Pendentes', '3'],
        ['Check-ins', '2'],
        ['Vagas disponíveis', '997'],
        ['Receita', 'R$ 1.000,00'],
        ['Estornados', '4'],
      ],
    );
  });
});
