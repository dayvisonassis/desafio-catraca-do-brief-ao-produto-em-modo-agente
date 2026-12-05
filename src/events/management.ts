import { checkinSection } from '../checkin/pages.ts';
import type { CheckinReply } from '../checkin/rules.ts';
import type { Queryable } from '../db/pool.ts';
import { managementPage, type ManagementPageOptions } from './pages.ts';

export interface RenderManagementOptions extends Omit<ManagementPageOptions, 'sections'> {
  /** Resultado da leitura de check-in a mostrar na seção (só na resposta do `POST …/checkin`). */
  checkin?: CheckinReply;
}

/**
 * Ponto único de montagem da página de gestão (R04): toda resposta que mostra a gestão passa por
 * aqui, com as seções das features nesta ordem — check-in (F05), painel (F06), cancelamento (F07).
 * Recebe `db` porque o painel (F06) lê o banco; as seções seguintes entram aqui, sem mudar os
 * chamadores.
 */
export async function renderManagementPage(_db: Queryable, options: RenderManagementOptions): Promise<string> {
  const { checkin, ...pageOptions } = options;
  const sections = [checkinSection(pageOptions.event, checkin)];
  return managementPage({ ...pageOptions, sections });
}
