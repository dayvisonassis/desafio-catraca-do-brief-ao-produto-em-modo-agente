// Harness da suíte de integração (F06): leitura da seção "Painel" da página de gestão.

export interface DashboardEntry {
  /** Texto do `<dt>` (o rótulo exibido). */
  label: string;
  /** Valor do atributo `data-metric` do `<dd>`. */
  metric: string;
  /** Texto do `<dd>` (o número exibido), sem decodificar entidades. */
  value: string;
}

const SECTION = /<section class="dashboard" id="painel">([\s\S]*?)<\/section>/;
const PAIR = /<dt>([^<]*)<\/dt><dd data-metric="([^"]*)">([^<]*)<\/dd>/g;

/**
 * Os pares do painel na ordem da página, lidos dos `<dt>`/`<dd data-metric>` da seção
 * `id="painel"`. Sem a seção (ex.: a página 404 de evento alheio), devolve `[]`.
 */
export function readDashboard(page: string): DashboardEntry[] {
  const section = SECTION.exec(page)?.[1];
  if (section === undefined) return [];
  return [...section.matchAll(PAIR)].map(([, label = '', metric = '', value = '']) => ({ label, metric, value }));
}
