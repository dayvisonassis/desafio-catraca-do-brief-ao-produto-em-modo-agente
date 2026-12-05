import type { SessionUser } from '../auth/types.ts';
import { CANCELLATION_MESSAGES } from '../cancellation/rules.ts';
import { formatDateTime, toDateTimeLocalValue } from '../lib/datetime.ts';
import { html, type SafeHtml } from '../lib/html.ts';
import { formatBRL, formatPriceInput } from '../lib/money.ts';
import { layout } from '../web/layout.ts';
import { EVENT_STATUS_LABELS, type EventRecord } from './types.ts';
import type { EventFormErrors, EventFormValues } from './validation.ts';

/** Avisos depois do redirecionamento (`?aviso=<chave>`); outros valores são ignorados. */
export const EVENT_NOTICES = {
  criado: 'Evento criado como rascunho.',
  salvo: 'Alterações salvas.',
  publicado: 'Evento publicado.',
  /** Texto exato do PRD (F07), sem ponto final. */
  cancelado: CANCELLATION_MESSAGES.done,
} as const;

export type EventNotice = keyof typeof EVENT_NOTICES;

export function noticeText(value: unknown): string | undefined {
  return typeof value === 'string' && Object.hasOwn(EVENT_NOTICES, value)
    ? EVENT_NOTICES[value as EventNotice]
    : undefined;
}

const EMPTY_FORM: EventFormValues = { nome: '', inicio: '', local: '', lotacao: '', preco: '' };

/** Valores do formulário de edição a partir do evento gravado. */
export function formValuesOf(event: EventRecord): EventFormValues {
  return {
    nome: event.name,
    inicio: toDateTimeLocalValue(event.startsAt),
    local: event.venue,
    lotacao: String(event.capacity),
    preco: formatPriceInput(event.priceCents),
  };
}

function fieldError(message: string | undefined): SafeHtml | string {
  return message ? html`<span class="field-error">${message}</span>` : '';
}

/** Os cinco campos do evento, comuns à criação e à edição. A validação é só a do servidor. */
function eventFields(values: EventFormValues, errors: EventFormErrors): SafeHtml {
  return html`<label>Nome <input name="nome" value="${values.nome}"></label>
${fieldError(errors.nome)}
<label>Data e hora de início <input name="inicio" type="datetime-local" value="${values.inicio}"></label>
${fieldError(errors.inicio)}
<label>Local <input name="local" value="${values.local}"></label>
${fieldError(errors.local)}
<label>Lotação <input name="lotacao" inputmode="numeric" value="${values.lotacao}"></label>
${fieldError(errors.lotacao)}
<label>Preço (R$) <input name="preco" inputmode="decimal" value="${values.preco}"></label>
${fieldError(errors.preco)}`;
}

function managementUrl(event: EventRecord): string {
  return `/organizador/eventos/${event.id}`;
}

/** "Meus eventos": só os eventos do organizador logado, em qualquer estado. */
export function myEventsPage(user: SessionUser, events: EventRecord[]): string {
  const list =
    events.length === 0
      ? html`<p>Você ainda não tem eventos.</p>`
      : html`<ul class="events">
${events.map(
  (event) => html`<li class="event"><a href="${managementUrl(event)}">${event.name}</a>
<span class="date">${formatDateTime(event.startsAt)}</span>
<span class="status">${EVENT_STATUS_LABELS[event.status]}</span></li>
`,
)}</ul>`;
  return layout({
    title: 'Meus eventos',
    user,
    body: html`<p><a href="/organizador/eventos/novo">Novo evento</a></p>
${list}`,
  });
}

/** "Novo evento": formulário vazio, ou re-renderizado com os valores digitados e os erros. */
export function newEventPage(
  user: SessionUser,
  options: { values?: EventFormValues; errors?: EventFormErrors } = {},
): string {
  const { values = EMPTY_FORM, errors = {} } = options;
  return layout({
    title: 'Novo evento',
    user,
    body: html`<form method="post" action="/organizador/eventos" class="stack" novalidate>
${eventFields(values, errors)}
<button type="submit">Criar evento</button>
</form>`,
  });
}

export interface ManagementPageOptions {
  user: SessionUser;
  event: EventRecord;
  /** Valores do formulário de edição; padrão: os do evento gravado. */
  values?: EventFormValues;
  errors?: EventFormErrors;
  /** Aviso de sucesso (depois de um redirecionamento). */
  notice?: string;
  /** Mensagem de recusa de uma ação (ex.: evento cancelado, cancelar o que não está publicado). */
  error?: string;
  /** Seções das features seguintes, nesta ordem: check-in (F05), painel (F06), cancelamento (F07). */
  sections?: SafeHtml[];
}

function readOnlyDetails(event: EventRecord): SafeHtml {
  return html`<dl class="details">
<dt>Data e hora de início</dt><dd>${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd>${event.venue}</dd>
<dt>Lotação</dt><dd>${event.capacity}</dd>
<dt>Preço</dt><dd>${formatBRL(event.priceCents)}</dd>
</dl>`;
}

/**
 * Página de gestão do evento (R04), só para o dono. Rascunho: edição e "Publicar"; publicado:
 * edição e o link para a vitrine; cancelado: dados só para leitura, sem formulário.
 */
export function managementPage(options: ManagementPageOptions): string {
  const { user, event, errors = {}, notice, error, sections = [] } = options;
  const values = options.values ?? formValuesOf(event);
  const url = managementUrl(event);

  const editing =
    event.status === 'cancelled'
      ? readOnlyDetails(event)
      : html`<form method="post" action="${url}/editar" class="stack" novalidate>
${eventFields(values, errors)}
<button type="submit">Salvar alterações</button>
</form>`;
  const publish =
    event.status === 'draft'
      ? html`<form method="post" action="${url}/publicar" class="inline"><button type="submit">Publicar</button></form>`
      : '';
  const publicLink =
    event.status === 'published' ? html`<p><a href="/eventos/${event.id}">Ver na vitrine</a></p>` : '';

  return layout({
    title: event.name,
    user,
    body: html`${notice ? html`<p class="notice">${notice}</p>` : ''}
${error ? html`<p class="error">${error}</p>` : ''}
<p>Estado: <strong class="status">${EVENT_STATUS_LABELS[event.status]}</strong></p>
${publicLink}
<section class="event-section" id="evento">
<h2>Evento</h2>
${editing}
${publish}
</section>
${sections}`,
  });
}
