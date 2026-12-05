export type Role = 'organizer' | 'participant';

/** Usuário da sessão, disponível em `request.user` em toda requisição (ou `null`). */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}
