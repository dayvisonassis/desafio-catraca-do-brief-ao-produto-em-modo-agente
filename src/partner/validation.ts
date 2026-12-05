import { isValidEmail } from '../auth/validation.ts';
import { isValidCardNumber } from '../tickets/card.ts';

/** Corpo da compra pela API de parceiros, já validado e normalizado. */
export interface PartnerPurchaseBody {
  /** Depois do `trim`, em minúsculas. */
  buyerEmail: string;
  /** Exatamente 16 dígitos, depois do `trim`. */
  cardNumber: string;
}

export type PartnerPurchaseBodyResult = { ok: true; value: PartnerPurchaseBody } | { ok: false };

/**
 * Valida o corpo de `POST /api/partner/events/{eventId}/purchases` com as regras que já existem: o
 * e-mail do cadastro (F01, `isValidEmail`) e o cartão da vitrine (F03, `isValidCardNumber`). O corpo
 * precisa ser um objeto JSON; os dois campos precisam ser texto. Campos extras são ignorados.
 * Qualquer recusa vira `422` `{"error":"invalid_request"}` na rota, antes de olhar o evento.
 */
export function parsePurchaseBody(body: unknown): PartnerPurchaseBodyResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false };
  const { buyerEmail, cardNumber } = body as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || !isValidCardNumber(cardNumber)) return { ok: false };

  const email = buyerEmail.trim().toLowerCase();
  if (!isValidEmail(email)) return { ok: false };
  return { ok: true, value: { buyerEmail: email, cardNumber: cardNumber.trim() } };
}
