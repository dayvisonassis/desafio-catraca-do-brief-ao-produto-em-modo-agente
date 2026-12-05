import type { SessionUser } from '../../auth/types.ts';
import { html } from '../../lib/html.ts';
import { layout } from '../layout.ts';

export const ORGANIZER_ONLY_MESSAGE = 'Acesso restrito a organizadores';

export function forbiddenPage(user: SessionUser | null, message: string = ORGANIZER_ONLY_MESSAGE): string {
  return layout({ title: 'Acesso restrito', user, body: html`<p class="error">${message}</p>` });
}

export function notFoundPage(user: SessionUser | null, message = 'Página não encontrada'): string {
  return layout({ title: 'Não encontrado', user, body: html`<p class="error">${message}</p>` });
}

export function badRequestPage(user: SessionUser | null): string {
  return layout({
    title: 'Requisição inválida',
    user,
    body: html`<p class="error">Não foi possível entender o envio. Volte e tente de novo.</p>`,
  });
}

export function errorPage(user: SessionUser | null): string {
  return layout({
    title: 'Erro',
    user,
    body: html`<p class="error">Algo deu errado. Tente de novo em instantes.</p>`,
  });
}
