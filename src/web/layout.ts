import type { FastifyReply } from 'fastify';
import type { SessionUser } from '../auth/types.ts';
import { html, raw, type SafeHtml } from '../lib/html.ts';

/** Envia uma página HTML com o status indicado. */
export function sendPage(reply: FastifyReply, page: string, statusCode = 200): FastifyReply {
  return reply.code(statusCode).type('text/html; charset=utf-8').send(page);
}

const CSS = `
body { font-family: system-ui, sans-serif; margin: 0; color: #1d1d1f; }
header { display: flex; gap: 1.5rem; align-items: center; padding: 0.75rem 1.5rem; border-bottom: 1px solid #ddd; }
header nav { display: flex; gap: 1rem; align-items: center; }
main { padding: 1.5rem; max-width: 960px; }
form.inline { display: inline; margin: 0; }
form.stack { display: grid; gap: 0.75rem; max-width: 420px; }
label { display: grid; gap: 0.25rem; }
.error { color: #b00020; }
.field-error { color: #b00020; font-size: 0.9rem; }
.notice { padding: 0.5rem 0.75rem; background: #eef6ee; }
ul.events { list-style: none; padding: 0; display: grid; gap: 0.75rem; }
li.event { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; padding: 0.5rem 0; border-bottom: 1px solid #eee; }
section { margin-top: 1.5rem; }
dl.details, dl.dashboard-numbers { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; }
dl.details dd, dl.dashboard-numbers dd { margin: 0; }
`;

export interface PageOptions {
  title: string;
  user: SessionUser | null;
  body: SafeHtml;
}

function navigation(user: SessionUser | null): SafeHtml {
  const logout = html`<form method="post" action="/sair" class="inline"><button type="submit">Sair</button></form>`;
  if (!user) {
    return html`<a href="/">Vitrine</a> <a href="/entrar">Entrar</a> <a href="/cadastro">Criar conta</a>`;
  }
  if (user.role === 'organizer') {
    return html`<a href="/">Vitrine</a> <a href="/organizador">Meus eventos</a> ${logout}`;
  }
  return html`<a href="/">Vitrine</a> <a href="/meus-ingressos">Meus ingressos</a> ${logout}`;
}

/** Página HTML completa, com o cabeçalho conforme o papel de quem está logado. */
export function layout({ title, user, body }: PageOptions): string {
  const page = html`<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Catraca</title>
<style>${raw(CSS)}</style>
</head>
<body>
<header>
<strong>Catraca</strong>
<nav>${navigation(user)}</nav>
${user ? html`<span class="user">${user.name}</span>` : ''}
</header>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>`;
  return `<!doctype html>\n${page.value}`;
}
