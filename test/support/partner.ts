// Harness da suíte de integração (F04): requisições à API de parceiros e eventos criados pelos
// formulários do organizador (F02).
import { randomBytes } from 'node:crypto';
import { type HttpResponse, request, type RequestOptions } from './http.ts';

/** A chave de parceiro fixa da seed (README). O arquivo de teste roda `seed(pool)` antes de usá-la. */
export const PARTNER_KEY = 'catraca-parceiro-local';

export interface PartnerRequestOptions extends RequestOptions {
  /** Valor de `X-Api-Key`; `null` não envia o cabeçalho. Padrão: a chave da seed. */
  key?: string | null;
}

/** Requisição a `$API` com `X-Api-Key` (a chave da seed, por padrão), sem seguir redirecionamentos. */
export function partnerRequest(baseUrl: string, path: string, options: PartnerRequestOptions = {}): Promise<HttpResponse> {
  const { key = PARTNER_KEY, headers = {}, ...rest } = options;
  const allHeaders: Record<string, string> = { ...headers };
  if (key !== null) allHeaders['x-api-key'] = key;
  return request(baseUrl, path, { ...rest, headers: allHeaders });
}

export interface NewEventOptions {
  /** Lotação (padrão 2). */
  capacity?: number;
  /** Preço como digitado no formulário (padrão `100,00`). */
  price?: string;
  /** Início no formato do `datetime-local` (padrão `2030-05-20T21:00`). */
  startsAt?: string;
  /** Publica depois de criar (padrão `true`); `false` deixa em rascunho. */
  publish?: boolean;
}

export interface CreatedEvent {
  id: string;
  /** Campos do formulário enviado (o nome tem um marcador único), para editar depois. */
  form: Record<string, string>;
}

/**
 * Cria um evento pelo formulário "Novo evento" da F02 e, por padrão, o publica, com a sessão de um
 * organizador. Lança se a criação ou a publicação não forem aceitas (é preparo, não asserção).
 */
export async function createPublishedEvent(
  baseUrl: string,
  organizerCookie: string,
  options: NewEventOptions = {},
): Promise<CreatedEvent> {
  const form = {
    nome: `Parceiro ${randomBytes(4).toString('hex')}`,
    inicio: options.startsAt ?? '2030-05-20T21:00',
    local: 'Casa de Shows',
    lotacao: String(options.capacity ?? 2),
    preco: options.price ?? '100,00',
  };
  const created = await request(baseUrl, '/organizador/eventos', { form, cookie: organizerCookie });
  const id = /^\/organizador\/eventos\/(evt_[a-z2-7]{16})\?aviso=criado$/.exec(created.location ?? '')?.[1];
  if (created.status !== 303 || !id) throw new Error(`criação falhou: ${created.status} ${created.location}`);

  if (options.publish ?? true) {
    const published = await request(baseUrl, `/organizador/eventos/${id}/publicar`, { method: 'POST', cookie: organizerCookie });
    if (published.status !== 303) throw new Error(`publicação falhou: ${published.status}`);
  }
  return { id, form };
}
