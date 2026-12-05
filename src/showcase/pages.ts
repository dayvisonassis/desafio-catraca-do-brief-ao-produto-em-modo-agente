import type { SessionUser } from '../auth/types.ts';
import type { EventRecord } from '../events/types.ts';
import { formatDateTime } from '../lib/datetime.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { formatBRL } from '../lib/money.ts';
import { layout } from '../web/layout.ts';

/** Conteúdo que a F03 acrescenta a um evento à venda (compra ou "Ingressos esgotados"). */
export type EventExtra<E extends EventRecord = EventRecord> = (event: E) => SafeHtml | string;

const NOTHING: EventExtra = () => '';

/** Vitrine: eventos à venda (publicados e não cancelados), na ordem recebida. */
export function showcasePage<E extends EventRecord>(
  user: SessionUser | null,
  events: E[],
  extra: EventExtra<E> = NOTHING,
): string {
  const body =
    events.length === 0
      ? html`<p>Nenhum evento à venda no momento.</p>`
      : html`<ul class="events">
${events.map(
  (event) => html`<li class="event"><a href="/eventos/${event.id}">${event.name}</a>
<span class="date">${formatDateTime(event.startsAt)}</span>
<span class="venue">${event.venue}</span>
<span class="price">${formatBRL(event.priceCents)}</span>
${extra(event)}</li>
`,
)}</ul>`;
  return layout({ title: 'Vitrine', user, body });
}

/**
 * Página pública de um evento à venda. `purchase` é a área de compra e `availableSeats` as vagas
 * disponíveis (R05), mostradas como "Vagas disponíveis: N" (F03).
 */
export function publicEventPage(
  user: SessionUser | null,
  event: EventRecord,
  purchase: SafeHtml | string = '',
  availableSeats?: number,
): string {
  return layout({
    title: event.name,
    user,
    body: html`<dl class="details">
<dt>Data e hora de início</dt><dd class="date">${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd class="venue">${event.venue}</dd>
<dt>Preço</dt><dd class="price">${formatBRL(event.priceCents)}</dd>
</dl>
${availableSeats === undefined ? '' : html`<p class="seats">Vagas disponíveis: ${availableSeats}</p>`}
${purchase}`,
  });
}
