export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

/** Canal da compra: vitrine (participante logado) ou API de parceiros (F04). */
export type TicketChannel = 'web' | 'api';

/** Rótulo exato de cada status na interface (R09; AGENTS.md, seção 5.2). */
export const TICKET_STATUS_LABELS: Readonly<Record<TicketStatus, string>> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

/** Status que ocupam vaga (R05). */
export const OCCUPYING_STATUSES: readonly TicketStatus[] = ['pending', 'confirmed'];

/** Ingresso como guardado no banco. Consumido por F04, F05, F06 e F07. */
export interface TicketRecord {
  id: string;
  code: string;
  eventId: string;
  /** Participante da vitrine; `null` nas compras da API. */
  userId: string | null;
  buyerEmail: string;
  channel: TicketChannel;
  status: TicketStatus;
  /** Check-in feito (F05). Não é status. */
  checkedIn: boolean;
  /** Preço pago: o preço do evento no instante da compra (R03). */
  priceCents: number;
  createdAt: Date;
}
