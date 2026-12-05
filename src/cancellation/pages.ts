import type { EventRecord } from '../events/types.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { CANCELLATION_LABELS } from './rules.ts';

/** Endereço da confirmação (`GET`) e da ação (`POST`) de cancelar um evento. */
export function cancellationUrl(eventId: string): string {
  return `/organizador/eventos/${eventId}/cancelar`;
}

export interface CancellationSectionOptions {
  /** Mostra a confirmação (resposta de `GET …/cancelar`) no lugar do botão "Cancelar evento". */
  confirming?: boolean;
}

/**
 * Seção "Cancelamento" da página de gestão (R04, R11), a última da página. Rascunho: nenhuma seção
 * (`null`). Publicado: a explicação e o botão "Cancelar evento", um formulário `GET` que abre a
 * confirmação na própria gestão. Publicado em confirmação: a pergunta, a explicação, o botão
 * "Confirmar cancelamento" (formulário `POST`) e o link "Voltar sem cancelar". Cancelado: só a nota.
 * Formulários comuns, sem script nem caixa de diálogo do navegador. Função pura.
 */
export function cancellationSection(event: EventRecord, options: CancellationSectionOptions = {}): SafeHtml | null {
  if (event.status === 'draft') return null;

  if (event.status === 'cancelled') {
    return html`<section class="cancellation" id="cancelamento">
<h2>${CANCELLATION_LABELS.title}</h2>
<p class="cancel-status">${CANCELLATION_LABELS.cancelledNote}</p>
</section>`;
  }

  const url = cancellationUrl(event.id);
  if (options.confirming) {
    return html`<section class="cancellation" id="cancelamento">
<h2>${CANCELLATION_LABELS.title}</h2>
<p class="cancel-prompt"><strong>${CANCELLATION_LABELS.prompt}</strong></p>
<p>${CANCELLATION_LABELS.explanation}</p>
<form method="post" action="${url}" class="inline"><button type="submit">${CANCELLATION_LABELS.confirm}</button></form>
<a href="/organizador/eventos/${event.id}">${CANCELLATION_LABELS.back}</a>
</section>`;
  }

  return html`<section class="cancellation" id="cancelamento">
<h2>${CANCELLATION_LABELS.title}</h2>
<p>${CANCELLATION_LABELS.explanation}</p>
<form method="get" action="${url}#cancelamento" class="inline"><button type="submit">${CANCELLATION_LABELS.cancel}</button></form>
</section>`;
}
