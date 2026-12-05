import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendPage } from '../web/layout.ts';
import { forbiddenPage } from '../web/pages/errors.ts';

export const PARTICIPANT_ONLY_MESSAGE = 'Acesso restrito a participantes';

function redirectToLogin(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.redirect(`/entrar?next=${encodeURIComponent(request.url)}`, 303);
}

/** Exige sessão de qualquer papel; visitante vai ao login. */
export async function requireUser(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return redirectToLogin(request, reply);
}

/** Exige organizador; visitante vai ao login, participante recebe 403 sem dados. */
export async function requireOrganizer(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return redirectToLogin(request, reply);
  if (request.user.role !== 'organizer') return sendPage(reply, forbiddenPage(request.user), 403);
}

/** Exige participante; visitante vai ao login, organizador recebe 403. */
export async function requireParticipant(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return redirectToLogin(request, reply);
  if (request.user.role !== 'participant') {
    return sendPage(reply, forbiddenPage(request.user, PARTICIPANT_ONLY_MESSAGE), 403);
  }
}

export function isOrganizerArea(url: string): boolean {
  const path = url.split('?')[0] ?? '';
  return path === '/organizador' || path.startsWith('/organizador/');
}

/**
 * Hook global (`onRequest`): protege todo o prefixo `/organizador`, inclusive rotas que ainda não
 * existem, antes do roteamento. As rotas da área de organizador (F02 em diante) herdam a guarda.
 */
export async function organizerAreaGuard(request: FastifyRequest, reply: FastifyReply) {
  if (isOrganizerArea(request.url)) return requireOrganizer(request, reply);
}
