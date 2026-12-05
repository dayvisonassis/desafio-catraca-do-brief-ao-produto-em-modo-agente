import { html, type SafeHtml } from '../lib/html.ts';
import { DASHBOARD_TITLE, type DashboardItem } from './rules.ts';

/**
 * Seção "Painel" da página de gestão (R12): os seis números, cada um ao lado do seu rótulo, com
 * uma marcação estável — um par `<dt>rótulo</dt><dd data-metric="…">valor</dd>` por linha, sem
 * espaço entre as tags — que os testes e a avaliação leem.
 */
export function dashboardSection(items: DashboardItem[]): SafeHtml {
  return html`<section class="dashboard" id="painel">
<h2>${DASHBOARD_TITLE}</h2>
<dl class="dashboard-numbers">
${items.map((item) => html`<dt>${item.label}</dt><dd data-metric="${item.metric}">${item.value}</dd>
`)}</dl>
</section>`;
}
