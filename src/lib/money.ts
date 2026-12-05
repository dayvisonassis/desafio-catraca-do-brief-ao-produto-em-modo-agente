// Dinheiro em centavos inteiros. A formatação é montada à mão: o `Intl.NumberFormat` em pt-BR
// separa "R$" do número com um espaço não separável (U+00A0), e a interface usa espaço comum.

const PRICE_PATTERN = /^(\d+)(?:[.,](\d{1,2}))?$/;

/**
 * Converte o preço digitado em centavos: aceita "150", "150,00", "150.00" e o prefixo "R$"
 * opcional, com até duas casas decimais. Devolve `null` para qualquer outro formato (letras,
 * sinal, mais de duas casas, separador de milhar). Não confere limites: isso é da validação.
 */
export function parsePriceToCents(text: string): number | null {
  let value = text.trim();
  if (value.startsWith('R$')) value = value.slice(2).trim();
  const match = PRICE_PATTERN.exec(value);
  if (!match) return null;
  const [, reais = '', fraction = ''] = match;
  return Number(reais) * 100 + Number(fraction.padEnd(2, '0'));
}

function splitCents(cents: number): { reais: string; centavos: string } {
  return { reais: String(Math.floor(cents / 100)), centavos: String(cents % 100).padStart(2, '0') };
}

/** "R$ 1.500,00": ponto no milhar, vírgula nos centavos e espaço comum depois de "R$". */
export function formatBRL(cents: number): string {
  const { reais, centavos } = splitCents(cents);
  return `R$ ${reais.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${centavos}`;
}

/** "1500,00": valor do campo de preço no formulário de edição (relido por `parsePriceToCents`). */
export function formatPriceInput(cents: number): string {
  const { reais, centavos } = splitCents(cents);
  return `${reais},${centavos}`;
}
