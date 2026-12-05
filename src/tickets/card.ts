/** Mensagem da recusa do cartão, na vitrine (a API responde `422` `invalid_request`). */
export const CARD_MESSAGE = 'O número do cartão precisa ter 16 dígitos';

const CARD_PATTERN = /^[0-9]{16}$/;

/**
 * Cartão válido: exatamente 16 dígitos depois do `trim` (a mesma regra na vitrine e na API).
 * Espaços ou hífens no meio, letras, outro tamanho e valores que não são texto são recusados.
 */
export function isValidCardNumber(value: unknown): value is string {
  return typeof value === 'string' && CARD_PATTERN.test(value.trim());
}

/** Os 4 últimos dígitos de um cartão já validado: o único pedaço guardado no banco. */
export function cardLast4(value: string): string {
  return value.trim().slice(-4);
}
