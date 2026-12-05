// Caracteres de controle (tabulação, quebras de linha…): o parser de URL do navegador os descarta,
// e `/\t/evil.com` viraria `//evil.com`, um redirecionamento para outro site.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Caminho relativo seguro para redirecionar depois do login; qualquer outra coisa vira `/`. */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (CONTROL_CHARS.test(value)) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}
