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

/** E-mail bem formado, até 254 caracteres. Também usado na compra pela API (F04). */
export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_PATTERN.test(value);
}

const signupSchema = z.object({
  nome: z.string({ error: MESSAGES.name }).trim().min(1, MESSAGES.name).max(100, MESSAGES.nameTooLong),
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

/** Lê o formulário de login: e-mail normalizado e senha, ou `null` se faltar algum. */
export function parseLogin(body: Record<string, unknown>): { email: string; senha: string } | null {
  const email = text(body.email).trim().toLowerCase();
  const senha = text(body.senha);
  return email && senha ? { email, senha } : null;
}
