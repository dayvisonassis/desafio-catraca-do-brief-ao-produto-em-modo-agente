export type EventStatus = 'draft' | 'published' | 'cancelled';

/** Rótulo de cada estado na interface. */
export const EVENT_STATUS_LABELS: Readonly<Record<EventStatus, string>> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
};

/** Campos que o organizador informa ao criar e ao editar (já validados). */
export interface EventInput {
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  /** Preço atual, em centavos. O preço pago fica no ingresso (F03). */
  priceCents: number;
}

/** Evento como guardado no banco. Consumido por F03, F04, F05, F06 e F07. */
export interface EventRecord extends EventInput {
  id: string;
  organizerId: string;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}
