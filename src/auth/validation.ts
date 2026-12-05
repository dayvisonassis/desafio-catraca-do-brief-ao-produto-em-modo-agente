import { z } from 'zod';

export const MESSAGES = {
  name: 'Informe seu nome',
  nameTooLong: 'O nome pode ter até 100 caracteres',
  email: 'Informe um e-mail válido',
  password: 'A senha precisa ter pelo menos 6 caracteres',
  duplicateEmail: 'Este e-mail já está cadastrado',
  invalidLogin: 'E-mail ou senha inválidos',
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Caracteres de controle (inclui o byte NUL, que o Postgres recusa em texto UTF-8).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function hasControlChars(value: string): boolean {
  return CONTROL_CHARS.test(value);
}

/** E-mail bem formado, até 254 caracteres, sem caracteres de controle. Também usado na API (F04). */
export function isValidEmail(value: string): boolean {
  return value.length <= 254 && !hasControlChars(value) && EMAIL_PATTERN.test(value);
}

const signupSchema = z.object({
  nome: z
    .string({ error: MESSAGES.name })
    .trim()
    .min(1, MESSAGES.name)
    .max(100, MESSAGES.nameTooLong)
    .refine((value) => !hasControlChars(value), MESSAGES.name),
  email: z
    .string({ error: MESSAGES.email })
    .trim()
    .toLowerCase()
    .refine(isValidEmail, MESSAGES.email),
  senha: z.string({ error: MESSAGES.password }).min(6, MESSAGES.password),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type SignupField = keyof SignupInput;
export type SignupErrors = Partial<Record<SignupField, string>>;

export type SignupResult =
  | { ok: true; value: SignupInput }
  | { ok: false; errors: SignupErrors; values: { nome: string; email: string } };

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Valida o formulário de cadastro; em erro, devolve a primeira mensagem de cada campo. */
export function parseSignup(body: Record<string, unknown>): SignupResult {
  const result = signupSchema.safeParse({ nome: body.nome, email: body.email, senha: body.senha });
  if (result.success) return { ok: true, value: result.data };

  const errors: SignupErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as SignupField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return { ok: false, errors, values: { nome: text(body.nome), email: text(body.email) } };
}

/**
 * Lê o formulário de login: e-mail normalizado e senha, ou `null` se faltar algum ou se o e-mail
 * tiver caractere de controle (o login então responde "E-mail ou senha inválidos").
 */
export function parseLogin(body: Record<string, unknown>): { email: string; senha: string } | null {
  const email = text(body.email).trim().toLowerCase();
  const senha = text(body.senha);
  if (!email || !senha || hasControlChars(email)) return null;
  return { email, senha };
}
