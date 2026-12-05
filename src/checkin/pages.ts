import type { EventRecord } from '../events/types.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { CHECKIN_MESSAGES, type CheckinReply } from './rules.ts';

/** Textos fixos da seção (spec da F05, seção 5). */
export const CHECKIN_LABELS = {
  title: 'Check-in',
  code: 'Código do ingresso',
  submit: 'Registrar entrada',
} as const;

/** Endereço da ação de check-in de um evento. */
export function checkinUrl(eventId: string): string {
  return `/organizador/eventos/${eventId}/checkin`;
}

/**
 * Seção "Check-in" da página de gestão (R04, R10), em qualquer estado do evento. Depois de uma
 * leitura (`reply`), o resultado aparece em destaque logo abaixo do campo, e o campo volta vazio e
 * com o foco, pronto para o próximo código.
 */
export function checkinSection(event: EventRecord, reply?: CheckinReply): SafeHtml {
  const result = reply
    ? html`<p class="checkin-result" data-outcome="${reply}" role="status"><strong>${CHECKIN_MESSAGES[reply]}</strong></p>
`
    : '';
  const focus = reply ? html` autofocus` : '';
  return html`<section class="checkin" id="check-in">
<h2>${CHECKIN_LABELS.title}</h2>
<form method="post" action="${checkinUrl(event.id)}#check-in" class="stack" novalidate>
<label>${CHECKIN_LABELS.code} <input name="codigo" autocomplete="off" autocapitalize="characters" spellcheck="false"${focus}></label>
${result}<button type="submit">${CHECKIN_LABELS.submit}</button>
</form>
</section>`;
}
