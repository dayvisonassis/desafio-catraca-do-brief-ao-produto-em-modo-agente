import type { EventStatus } from '../events/types.ts';

/**
 * Só evento publicado pode ser cancelado (R11). Rascunho não oferece a ação; cancelado já não volta
 * atrás e não é cancelado de novo.
 */
export function canCancel(status: EventStatus): boolean {
  return status === 'published';
}

/**
 * Textos da seção "Cancelamento" da página de gestão (spec da F07, seção 5). "Cancelamento",
 * "Cancelar evento" e "Confirmar cancelamento" são do PRD; os demais, da spec (A4). A nota de
 * evento cancelado não contém "Evento cancelado", para não se confundir com o aviso da ação nem
 * com a mensagem do check-in.
 */
export const CANCELLATION_LABELS = {
  title: 'Cancelamento',
  cancel: 'Cancelar evento',
  confirm: 'Confirmar cancelamento',
  back: 'Voltar sem cancelar',
  explanation:
    'O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados.',
  prompt: 'Confirma o cancelamento deste evento? Não será possível desfazer.',
  cancelledNote: 'Este evento foi cancelado. O cancelamento não pode ser desfeito.',
} as const;

/** Mensagens exatas do PRD: a recusa de cancelar o que não está publicado e o aviso do sucesso. */
export const CANCELLATION_MESSAGES = {
  notPublished: 'Só eventos publicados podem ser cancelados',
  done: 'Evento cancelado',
} as const;
