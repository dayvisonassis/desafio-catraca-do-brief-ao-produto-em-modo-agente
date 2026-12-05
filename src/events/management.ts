import { cancellationSection } from '../cancellation/pages.ts';
import { checkinSection } from '../checkin/pages.ts';
import type { CheckinReply } from '../checkin/rules.ts';
import { dashboardSection } from '../dashboard/pages.ts';
import { loadDashboardCounts } from '../dashboard/repository.ts';
import { dashboardItems } from '../dashboard/rules.ts';
import type { Queryable } from '../db/pool.ts';
import type { SafeHtml } from '../lib/html.ts';
import { managementPage, type ManagementPageOptions } from './pages.ts';

export interface RenderManagementOptions extends Omit<ManagementPageOptions, 'sections'> {
  /** Resultado da leitura de check-in a mostrar na seção (só na resposta do `POST …/checkin`). */
  checkin?: CheckinReply;
  /** Abre a seção "Cancelamento" em modo de confirmação (só na resposta do `GET …/cancelar`). */
  confirmCancellation?: boolean;
}

/**
 * Ponto único de montagem da página de gestão (R04): toda resposta que mostra a gestão passa por
 * aqui, com as seções das features nesta ordem — check-in (F05), painel (F06), cancelamento (F07,
 * ausente em rascunho). O painel é lido do banco a cada montagem (sem cache), filtrado também pelo
 * dono da sessão (R13). Os chamadores já conferiram o dono; se a leitura não achar o evento do
 * organizador, nada é mostrado: o erro vira a página 500 genérica, sem dados.
 */
export async function renderManagementPage(db: Queryable, options: RenderManagementOptions): Promise<string> {
  const { checkin, confirmCancellation, ...pageOptions } = options;
  const counts = await loadDashboardCounts(db, pageOptions.event.id, pageOptions.user.id);
  if (!counts) {
    throw new Error('Painel sem o evento do organizador da sessão (dono não conferido)');
  }
  const sections: SafeHtml[] = [checkinSection(pageOptions.event, checkin), dashboardSection(dashboardItems(counts))];
  const cancellation = cancellationSection(pageOptions.event, { confirming: confirmCancellation });
  if (cancellation) sections.push(cancellation);
  return managementPage({ ...pageOptions, sections });
}
