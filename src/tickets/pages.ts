import type { SessionUser } from '../auth/types.ts';
import type { EventRecord } from '../events/types.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { layout } from '../web/layout.ts';

/** Textos fixos da compra (spec, seção 5). */
export const PURCHASE_MESSAGES = {
  soldOut: 'Ingressos esgotados',
  notAvailable: 'Evento não disponível para compra',
  failed: 'Não foi possível registrar a compra. Tente de novo.',
  organizerNote: 'Compras são feitas com uma conta de participante.',
  loginToBuy: 'Entrar para comprar',
  cardLabel: 'Número do cartão',
  buy: 'Comprar ingresso',
} as const;

export interface PurchaseAreaOptions {
  /** Mensagem de recusa do cartão, junto do campo (ou acima da área, se o formulário não aparece). */
  cardError?: string;
}

function fieldError(message: string | undefined): SafeHtml | string {
  return message ? html`<span class="field-error">${message}</span>` : '';
}

/**
 * Área de compra da página pública (R06, R07), conforme as vagas e quem está logado: sem vaga,
 * "Ingressos esgotados" no lugar da compra, para qualquer sessão; com vaga, o botão "Entrar para
 * comprar" (visitante, de volta à página do evento depois do login), o formulário do cartão
 * (participante) ou o aviso de que só participante compra (organizador).
 */
export function purchaseArea(
  user: SessionUser | null,
  event: EventRecord,
  available: number,
  options: PurchaseAreaOptions = {},
): SafeHtml {
  const { cardError } = options;
  let content: SafeHtml;
  if (available <= 0) {
    content = html`${cardError ? html`<p class="error">${cardError}</p>` : ''}
<p class="sold-out">${PURCHASE_MESSAGES.soldOut}</p>`;
  } else if (!user) {
    content = html`<form method="get" action="/entrar" class="inline">
<input type="hidden" name="next" value="/eventos/${event.id}">
<button type="submit">${PURCHASE_MESSAGES.loginToBuy}</button>
</form>`;
  } else if (user.role !== 'participant') {
    content = html`<p class="purchase-note">${PURCHASE_MESSAGES.organizerNote}</p>`;
  } else {
    content = html`<form method="post" action="/eventos/${event.id}/comprar" class="stack" novalidate>
<label>${PURCHASE_MESSAGES.cardLabel} <input name="cartao" inputmode="numeric" autocomplete="cc-number"></label>
${fieldError(cardError)}
<button type="submit">${PURCHASE_MESSAGES.buy}</button>
</form>`;
  }
  return html`<section class="purchase" id="compra">
<h2>Ingressos</h2>
${content}
</section>`;
}

/** Marca de evento esgotado no item da vitrine. */
export function soldOutBadge(): SafeHtml {
  return html`<span class="sold-out">${PURCHASE_MESSAGES.soldOut}</span>`;
}

/** Falha inesperada ao gravar a compra (a transação foi desfeita). */
export function purchaseFailedPage(user: SessionUser | null): string {
  return layout({ title: 'Erro', user, body: html`<p class="error">${PURCHASE_MESSAGES.failed}</p>` });
}
