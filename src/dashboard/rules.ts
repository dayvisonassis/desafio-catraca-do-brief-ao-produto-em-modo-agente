import type { EventStatus } from '../events/types.ts';
import { formatBRL } from '../lib/money.ts';
import { availableSeats } from '../tickets/seats.ts';

/** Chave estável de cada número do painel (atributo `data-metric` da seção). */
export type DashboardMetric = 'confirmed' | 'pending' | 'check_ins' | 'available_seats' | 'revenue' | 'refunded';

/** Título da seção do painel na página de gestão. */
export const DASHBOARD_TITLE = 'Painel';

/** Ordem fixa dos seis números do painel (R12). */
export const DASHBOARD_METRICS: readonly DashboardMetric[] = [
  'confirmed',
  'pending',
  'check_ins',
  'available_seats',
  'revenue',
  'refunded',
];

/** Rótulos exatos do brief (R12). */
export const DASHBOARD_LABELS: Readonly<Record<DashboardMetric, string>> = {
  confirmed: 'Confirmados',
  pending: 'Pendentes',
  check_ins: 'Check-ins',
  available_seats: 'Vagas disponíveis',
  revenue: 'Receita',
  refunded: 'Estornados',
};

/** Contagens de um evento, lidas numa só consulta (`loadDashboardCounts`). */
export interface DashboardCounts {
  capacity: number;
  eventStatus: EventStatus;
  /** Ingressos `confirmed`, com ou sem check-in. */
  confirmed: number;
  /** Ingressos `pending`. */
  pending: number;
  /** Ingressos `confirmed` com check-in. */
  checkIns: number;
  /** Ingressos `refunded`. */
  refunded: number;
  /** Soma do preço pago (`tickets.price_cents`) dos `confirmed`, em centavos. */
  revenueCents: number;
}

/** Um número do painel, já no texto exibido. */
export interface DashboardItem {
  metric: DashboardMetric;
  label: string;
  value: string;
}

function metricValue(metric: DashboardMetric, counts: DashboardCounts): string {
  switch (metric) {
    case 'confirmed':
      return String(counts.confirmed);
    case 'pending':
      return String(counts.pending);
    case 'check_ins':
      return String(counts.checkIns);
    case 'available_seats':
      // R05: a mesma regra da compra, da vitrine e da API (vagas ocupadas = pendentes + confirmados).
      return String(
        availableSeats({ capacity: counts.capacity, status: counts.eventStatus }, counts.confirmed + counts.pending),
      );
    case 'revenue':
      return formatBRL(counts.revenueCents);
    case 'refunded':
      return String(counts.refunded);
  }
}

/** Os seis números do painel, na ordem fixa, com os rótulos exatos e os valores já formatados. */
export function dashboardItems(counts: DashboardCounts): DashboardItem[] {
  return DASHBOARD_METRICS.map((metric) => ({
    metric,
    label: DASHBOARD_LABELS[metric],
    value: metricValue(metric, counts),
  }));
}
