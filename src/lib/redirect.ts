/** Caminho relativo seguro para redirecionar depois do login; qualquer outra coisa vira `/`. */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}
