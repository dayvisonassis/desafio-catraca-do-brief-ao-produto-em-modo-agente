# Spec — F07. Cancelamento de evento

## 1. Technical Overview

**What.** A ação de cancelar um evento publicado, na página de gestão (`/organizador/eventos/{id}`): a
seção "Cancelamento", a última da página (depois de "Check-in", da F05, e de "Painel", da F06), com o
botão "Cancelar evento"; a confirmação na própria página de gestão ("Confirmar cancelamento"), sem caixa
de diálogo do navegador e sem JavaScript; e uma **transação única** que trava a linha do evento, marca o
evento como `cancelled`, converte **primeiro** os ingressos `pending` em `cancelled` e **depois** os
`confirmed` em `refunded`, tudo na própria requisição. Depois do `COMMIT`, a resposta redireciona para a
gestão com o aviso "Evento cancelado".

O resto do efeito do cancelamento já existe nas features anteriores e passa a ser alcançado pela ação
real, sem mudança de código nelas:
- regra "à venda" (`status = 'published'`, F02): o evento sai da vitrine, da página pública ("Evento não
  encontrado") e de `GET /api/partner/events`;
- serviço único de compra (F03): a compra pela vitrine responde "Evento não disponível para compra" e a
  pela API, `404` `{"error":"event_not_available"}`;
- gestão de evento cancelado (F02): só leitura, sem formulário de edição nem "Publicar"; editar e
  publicar por requisição direta respondem `409` "Evento cancelado não pode ser editado";
- worker de pagamentos (F03): com a mesma trava do evento, nunca muda ingresso de evento cancelado — a
  resposta tardia do gateway é registrada e ignorada;
- check-in (F05): códigos do evento respondem "Evento cancelado", na ordem da R10;
- painel (F06): "Vagas disponíveis" 0, os estornados em "Estornados" e a receita sem eles;
- "Meus ingressos" (F03) e `GET /api/partner/tickets/{id}` (F04): os rótulos "estornado"/"cancelado" e
  os valores `refunded`/`cancelled`.

**Why.** O cancelamento é o ponto em que a primeira tentativa do produto mais falhou: evento cancelado
deixava gente entrar e estorno virava receita. Por isso esta feature fixa estas garantias:
- **uma operação só, atômica:** evento e ingressos mudam na mesma transação; uma falha no meio desfaz
  tudo (o evento continua publicado e os ingressos ficam como estavam);
- **a mesma trava de todos os caminhos:** a transação toma a linha do evento com `FOR UPDATE`
  (`lockOwnedEvent`), a mesma trava da compra, do worker, do check-in, da edição e da publicação. O
  worker não aplica resposta do gateway no meio do cancelamento, e depois dele vê o evento cancelado e
  não muda nada (R11);
- **ordem pendentes → confirmados:** mesmo que um pagamento aprovado tivesse sido aplicado entre as duas
  conversões, o ingresso acabaria estornado, nunca confirmado num evento cancelado;
- **na própria requisição:** os ingressos estão convertidos quando a resposta chega, bem antes do limite
  de 10 s, sem fila nem job;
- **sem bloqueio por versão:** a ação decide pelo estado atual do banco, sob a trava; uma página de
  gestão (ou de confirmação) carregada antes de novas compras cancela e converte também essas compras;
- **dono conferido no backend** em toda rota da feature (R13), dentro da mesma transação da ação.

**Scope.**

*Included:*
- Regra e textos (`src/cancellation/rules.ts`): quem pode ser cancelado (só `published`), os rótulos da
  seção e as mensagens do PRD.
- Escritas (`src/cancellation/repository.ts`): evento `published → cancelled`, ingressos
  `pending → cancelled` e `confirmed → refunded`.
- Serviço (`src/cancellation/service.ts`): a transação com a trava, o dono, o estado e a ordem.
- Seção "Cancelamento" (`src/cancellation/pages.ts`), nos estados publicado, publicado em confirmação e
  cancelado; nenhuma seção em rascunho.
- Rotas (`src/cancellation/routes.ts`): `GET /organizador/eventos/{id}/cancelar` (confirmação) e
  `POST /organizador/eventos/{id}/cancelar` (ação).
- `src/events/management.ts`: a seção entra depois do painel; `src/events/pages.ts`: o aviso
  `?aviso=cancelado`; `src/app.ts`: registro das rotas.
- Testes unitários da regra e testes de integração por HTTP, inclusive a cadeia dos passos 12 a 14 do
  Fluxo do avaliador (XF-15 a XF-19), a resposta tardia do gateway, a corrida entre o cancelamento e o
  worker e o desfazer em caso de falha.

*Excluded:*
- Reativar, despublicar ou excluir evento (fora de escopo no PRD); cancelamento de ingresso pelo
  participante.
- Estorno com movimentação de dinheiro, e-mail ou notificação (fora de escopo: o estorno é só um status).
- Mudanças nas regras das features anteriores (vitrine, compra, worker, API, check-in, painel): a F07
  só as alcança pela ação real e as verifica de ponta a ponta.
- Migração, coluna `cancelled_at` ou índice novo (A5).
- Campo novo na API de parceiros (contrato fixo).

**Input contracts (Consumes):**
- F02: `events.status` (`draft`, `published`, `cancelled`) e `events.organizer_id`; `lockOwnedEvent(db,
  id, organizerId)` (dono + `FOR UPDATE`; id mal formado, inexistente ou alheio → `null`) e
  `findOwnedEvent`; `currentOrganizer` e `sendEventNotFound` (`src/events/routes.ts`); a montagem única
  `renderManagementPage` e o slot `error` de `managementPage`; os avisos `?aviso=<chave>`
  (`EVENT_NOTICES`); a gestão de evento `cancelled` sem formulário nem "Publicar" e a recusa `409`
  "Evento cancelado não pode ser editado" em `updateEvent`/`publishEvent`; a regra "à venda" da vitrine e
  da página pública.
- F03: tabela `tickets` (`event_id`, `status`, `updated_at`), índice `ix_tickets_event_status`;
  `purchaseTicket` (recusa `not_available` para evento não publicado); o worker (`settlePaymentRow`:
  `FOR UPDATE OF e`, ignora evento cancelado e ingresso não pendente); "Meus ingressos" com
  `TICKET_STATUS_LABELS` ("estornado", "cancelado"); `availableSeats` (0 em evento cancelado, R05).
- F04: `GET /api/partner/events` (só `status = 'published'`), `POST …/purchases` (`404`
  `event_not_available`), `GET /api/partner/tickets/{ticketId}` (`refunded`, `cancelled`); ingressos
  `channel = 'api'` na mesma tabela — a conversão não filtra o canal.
- F05: `checkInTicket`/`decideCheckin` (código do evento cancelado → "Evento cancelado"; código
  inexistente ou de outro evento → "Ingresso inválido para este evento"); o campo continua na gestão do
  evento cancelado.
- F06: `loadDashboardCounts`/`dashboardItems` (Confirmados 0, Pendentes 0, Check-ins 0, Vagas
  disponíveis 0, Receita "R$ 0,00", Estornados = estornados) e a seção "Painel", antes da seção desta
  feature.

**Output contracts (Provides):** Nenhum (PRD). A F07 é a última feature do grafo.

## 2. Architecture Impact

```mermaid
graph TD
    O["Organizador dono"] -->|"GET /organizador/eventos/{id}/cancelar"| G["organizerAreaGuard (F01)"]
    O -->|"POST /organizador/eventos/{id}/cancelar"| G
    G --> CR["src/cancellation/routes.ts"]
    CR -->|"POST"| CS["src/cancellation/service.ts (cancelEvent)"]
    CS -->|"lockOwnedEvent: dono + FOR UPDATE"| ER["src/events/repository.ts (F02)"]
    CS --> CP["src/cancellation/repository.ts (evento, pendentes, confirmados)"]
    ER --> DB[("Postgres: events, tickets")]
    CP --> DB
    CR -->|"GET, recusa 409"| MG["src/events/management.ts (renderManagementPage)"]
    MG --> CK["seção Check-in (F05)"]
    MG --> DS["seção Painel (F06)"]
    MG --> CN["src/cancellation/pages.ts (seção Cancelamento)"]
    W["src/tickets/worker.ts (F03)"] -->|"FOR UPDATE OF e; ignora evento cancelado"| DB
    SH["vitrine, página pública e compra (F02, F03)"] -->|"status = published"| DB
    API["API de parceiros (F04)"] -->|"listagem, compra 404, consulta"| DB
    CI["check-in (F05)"] -->|"Evento cancelado"| DB
```

**Componentes afetados:** novos em `src/cancellation/` (regras, escritas, serviço, seção e rotas);
modificados `src/events/management.ts` (a seção entra depois do painel), `src/events/pages.ts` (o aviso
`cancelado`) e `src/app.ts` (registro das rotas). Nenhuma mudança em `src/tickets/`, `src/partner/`,
`src/checkin/`, `src/dashboard/` nem `src/showcase/`. Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Atomicidade e trava | `cancelEvent` numa `withTransaction`: `lockOwnedEvent` (dono + `SELECT … FOR UPDATE`) → confere `published` → `UPDATE events` → `UPDATE tickets` pendentes → `UPDATE tickets` confirmados → `COMMIT` | `UPDATE` soltos sem trava; isolamento serializável com nova tentativa | Uma transação que segura a linha do evento enquanto converte os ingressos (dois `UPDATE` por índice); em troca, compra, worker, check-in, edição e cancelamento do mesmo evento passam pela mesma trava, um de cada vez, e nenhuma combinação deixa ingresso confirmado ou pendente num evento cancelado |
| Quando converter | Na própria requisição, antes da resposta | Job ou worker que converte depois (até 10 s) | A requisição dura o tempo de dois `UPDATE`; em troca, o limite de 10 s da R11 é cumprido por construção e não há janela em que o evento já é cancelado e ainda tem confirmados |
| Ordem das conversões | Pendentes → `cancelled` **antes** de confirmados → `refunded` (`AGENTS.md`, seção 6, item 5) | Confirmados primeiro, ou um `UPDATE` com `CASE` | Duas instruções; em troca, mesmo sem a trava um aprovado aplicado entre elas acabaria estornado. Com a trava, a ordem é defesa extra |
| Pagamentos dos pendentes | Não são tocados: o worker os processa no prazo, marca `processed_at` e, com o evento cancelado, não muda o ingresso (`settlePaymentRow` → `ignored`, F03) | Marcar os pagamentos como processados no cancelamento | Pagamentos continuam na fila até o prazo; em troca, a regra "resposta tardia não muda nada" (R11) é exercitada pelo caminho real do worker, e o cancelamento não depende da tabela `payments` |
| Confirmação | Duas etapas no servidor, sem JavaScript: o botão "Cancelar evento" é um formulário `GET` para `/organizador/eventos/{id}/cancelar`, que mostra a própria gestão com a confirmação na seção; "Confirmar cancelamento" é um formulário `POST` para o mesmo endereço | `confirm()` do navegador (proibido pelo PRD); `<details>` com o botão de confirmar já na página; um campo `confirmar=sim` no `POST` | Uma ida ao servidor a mais; em troca, nenhuma caixa de diálogo, nenhum script, o `GET` é seguro (não muda nada) e a confirmação abre já com o estado atual |
| Página carregada antes | O `POST` não leva campo de versão nem de instante; a decisão é pelo estado do banco sob a trava | Token de versão do evento no formulário | Uma página antiga cancela também as compras feitas depois de carregada (é o que o PRD pede); a única recusa é o evento já não estar publicado |
| Recusas | Rascunho ou já cancelado: `409` com a gestão e "Só eventos publicados podem ser cancelados" no slot de erro; alheio, inexistente ou id mal formado: `404` "Evento não encontrado" (`sendEventNotFound`); `GET` de confirmação de evento não publicado: `303` para a gestão | `422`; mensagem na seção | Mesmo padrão da recusa de editar evento cancelado (F02, `409`); o rascunho não tem a seção, então a mensagem vai para o topo da página |
| Resposta de sucesso | `303` para `/organizador/eventos/{id}?aviso=cancelado`; a gestão mostra o aviso "Evento cancelado" (mecanismo de avisos da F02), "Estado: Cancelado" e o painel atualizado | Responder a gestão com `200` direto | Um redirecionamento; em troca, recarregar a página não reenvia o cancelamento (Post/Redirect/Get), como na criação e na publicação |
| Onde fica o código | Módulo `src/cancellation/` (regras, escritas, serviço, seção e rotas), como `src/checkin/` (F05) e `src/dashboard/` (F06); a escrita do evento fica com as dos ingressos | `cancelEvent` em `src/events/service.ts` e `markCancelled` em `src/events/repository.ts` | O `UPDATE events` mora fora de `src/events/`; em troca, a transação inteira da feature fica num lugar só, e as features anteriores quase não mudam |
| Esquema | Nenhuma migração: `events.updated_at` e `tickets.updated_at` (`now()` da transação) registram o instante do cancelamento | Coluna `events.cancelled_at` (migração `004`) | Sem coluna dedicada; o mesmo `now()` nas três escritas mostra que evento e ingressos mudaram na mesma transação |

### Assumptions

Decisões tomadas pela **Auto-Accept Policy** (sem usuário disponível; o usuário autorizou o trabalho
autônomo). Cada uma cita a linha da política que a produziu; todas ficam para revisão do usuário.

- **A1 — Confirmação em duas etapas no servidor** ("Partial PRD specifications"): `GET
  /organizador/eventos/{id}/cancelar` mostra a gestão com a confirmação na seção "Cancelamento"; `POST`
  no mesmo endereço cancela. O `POST` não exige campo de confirmação: a interface só o oferece depois da
  confirmação, e uma requisição direta do dono é uma ação explícita (como publicar). O cookie de sessão é
  `SameSite=Lax` (F01): outro site não dispara o `POST` com a sessão.
- **A2 — Rascunho sem a seção** ("Partial PRD specifications"): a gestão de rascunho não tem a seção
  "Cancelamento" nem o botão; o `POST` direto responde `409` "Só eventos publicados podem ser
  cancelados" e nada muda; o `GET` de confirmação responde `303` para a gestão. O mesmo vale para evento
  já cancelado (a gestão mostra a seção só com a nota de cancelado).
- **A3 — Códigos HTTP** ("Technical decisions with a clear recommendation"): `303` no sucesso (PRG),
  `409` nas recusas de estado (como a F02), `404` para evento alheio, inexistente ou id mal formado
  (sem nenhum dado, R13), `500` com a página genérica se a transação falhar (tudo desfeito). Participante
  e visitante: a guarda da F01 (`403` "Acesso restrito a organizadores"; `303` para
  `/entrar?next=<endereço>`).
- **A4 — Textos que o PRD não fixa** ("Partial PRD specifications"): a explicação da seção ("O
  cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são
  estornados e os pendentes, cancelados."), a pergunta da confirmação ("Confirma o cancelamento deste
  evento? Não será possível desfazer."), o link "Voltar sem cancelar" e a nota de evento cancelado ("Este
  evento foi cancelado. O cancelamento não pode ser desfeito."). Os textos do PRD ficam exatos:
  "Cancelamento", "Cancelar evento", "Confirmar cancelamento", "Evento cancelado" (aviso depois do
  cancelamento) e "Só eventos publicados podem ser cancelados". A nota de cancelado não contém a
  sequência "Evento cancelado", para não se confundir com o aviso nem com a mensagem do check-in.
- **A5 — Sem migração** ("Technical decisions with a clear recommendation"): nada no PRD pede a data do
  cancelamento; as colunas `updated_at` bastam como evidência. A migração `004` continua livre.
- **A6 — Pagamentos intocados** (mesma linha): o cancelamento não escreve em `payments`; o worker da F03
  resolve cada pagamento no prazo e o ignora (seção 3).
- **A7 — Estornado mantém `checked_in`** ("Partial PRD specifications"): o cancelamento muda só o
  `status`; um ingresso que já entrou continua com `checked_in = true`, e o painel da F06 já não o conta
  em "Check-ins" (que só conta confirmados).
- **A8 — Check-in continua disponível** ("Technical decisions with a clear recommendation"; mantém a
  decisão da F05): em evento cancelado o campo fica, e a lista da R10 vale como está ("Evento cancelado"
  para os códigos do evento).
- **A9 — Aviso pelo mecanismo da F02** ("Technical decisions with a clear recommendation"):
  `EVENT_NOTICES` ganha a chave `cancelado` com o texto exato "Evento cancelado" (sem ponto final, como no
  PRD).
- **A10 — Pendente que dura nos testes** ("Technical decisions with a clear recommendation", padrão da
  F06, A8): no gate `test-integration` o fator 0,05 deixa o `0003` pendente só por 1,5 a 2 s. A cadeia
  pela API (XF-16) compra pela rota com esse fator e cancela logo depois de o `0001` confirmar,
  conferindo antes que o `0003` ainda está `pending`; os testes que precisam de um pendente estável
  compram pelo serviço `purchaseTicket` com fator 1 (30 a 40 s) e, para simular a resposta tardia sem
  esperar, antecipam o prazo do pagamento no banco (`payments.due_at = now()`) depois do cancelamento.
- **A11 — Falha no meio simulada por gatilho** ("Contract environment/criteria not derivable"): o teste
  (e o avaliador) cria um gatilho temporário do Postgres que lança erro ao estornar um ingresso **daquele
  evento**, confere que nada mudou e remove o gatilho no fim. O banco é descartável.
- **A12 — Sem helper novo no harness** ("Technical decisions with a clear recommendation"): os testes
  usam `readDashboard`, `partnerRequest`, `createPublishedEvent`, `createUser`, `loginCookie` e `seed`;
  o `GATES.md` não muda.

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/cancellation/rules.ts` | New | Regra e textos (R11) | `canCancel(status: EventStatus): boolean` (só `published`); `CANCELLATION_LABELS` (`title` "Cancelamento", `cancel` "Cancelar evento", `confirm` "Confirmar cancelamento", `back` "Voltar sem cancelar", `explanation`, `prompt`, `cancelledNote` — textos da seção 5); `CANCELLATION_MESSAGES` (`notPublished` "Só eventos publicados podem ser cancelados", `done` "Evento cancelado") |
| `src/cancellation/repository.ts` | New | Escritas do cancelamento | `markEventCancelled(db: Queryable, eventId): Promise<boolean>` (`published → cancelled`, `updated_at = now()`; `false` se não estava publicado); `cancelPendingTickets(db, eventId): Promise<number>` (`pending → cancelled`); `refundConfirmedTickets(db, eventId): Promise<number>` (`confirmed → refunded`). Todas com `updated_at = now()`; chame com a linha do evento já travada |
| `src/cancellation/service.ts` | New | Transação | `cancelEvent(pool: Pool, organizerId, eventId): Promise<CancelEventResult>`; `CancelEventResult = { ok: true; event: EventRecord; cancelledTickets: number; refundedTickets: number } \| { ok: false; reason: 'not_found' } \| { ok: false; reason: 'not_published'; event: EventRecord }`. Ordem: `lockOwnedEvent` (sem linha → `not_found`) → `canCancel` (falso → `not_published`, nada gravado) → `markEventCancelled` → `cancelPendingTickets` → `refundConfirmedTickets`. Qualquer erro desfaz tudo (`withTransaction`) |
| `src/cancellation/pages.ts` | New | HTML da seção | `cancellationUrl(eventId)` → `/organizador/eventos/{id}/cancelar`; `cancellationSection(event: EventRecord, options: { confirming?: boolean } = {}): SafeHtml \| null` — `null` em rascunho; marcação da seção 5 nos estados publicado, publicado em confirmação e cancelado. Função pura, sem consulta ao banco |
| `src/cancellation/routes.ts` | New | Rotas (R04, R11, R13) | `cancellationRoutes(app)`: `GET /organizador/eventos/:id/cancelar` (`findOwnedEvent`; sem evento → `sendEventNotFound`; não publicado → `303` para a gestão; publicado → `200` com `renderManagementPage(app.db, { user, event, confirmCancellation: true })`); `POST /organizador/eventos/:id/cancelar` (`cancelEvent`; `not_found` → `sendEventNotFound`; `not_published` → `409` com `renderManagementPage(app.db, { user, event, error: CANCELLATION_MESSAGES.notPublished })`; ok → `303` para `/organizador/eventos/{id}?aviso=cancelado`). Usa `currentOrganizer` (F02) |
| `src/events/management.ts` | Modified | Montagem única da gestão | `RenderManagementOptions` ganha `confirmCancellation?: boolean`; `sections` passa a ser `[checkinSection(…), dashboardSection(…), cancellationSection(event, { confirming })]`, sem a última quando ela é `null`. Nenhuma consulta nova: o número de consultas da montagem não muda (o teste de consulta única da F06 continua valendo) |
| `src/events/pages.ts` | Modified | Avisos da gestão | `EVENT_NOTICES.cancelado = 'Evento cancelado'` |
| `src/app.ts` | Modified | Registro | `await app.register(cancellationRoutes)` depois de `checkinRoutes` |

**Testes:**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `test/unit/cancellationRules.test.ts` | New | Unit | `canCancel` e os textos exatos |
| `test/integration/cancellation.test.ts` | New | Integration | `CANCEL-01` e `CANCEL-ISOLATION-01` |
| `test/integration/cancellationGateway.test.ts` | New | Integration | resposta tardia do gateway e corrida com o worker (R11) |
| `test/integration/cancellationCrossFeature.test.ts` | New | Integration | `CANCEL-XF-01`: passos 12 a 14 do Fluxo do avaliador (XF-15 a XF-19) |

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| — | `events`, `tickets` (escrita de `status` e `updated_at`) | Nenhuma | Sem migração nem índice novo (A5) |

## 5. API Contracts

Rotas HTML da área de organizador (guarda global da F01 antes do roteamento). A API de parceiros não
muda.

### Endpoint: Confirmação do cancelamento
- **Method:** GET · **Path:** `/organizador/eventos/{id}/cancelar` · **Authentication:** organizador dono

**Request:** nenhum parâmetro além do id (query string ignorada).

**Response:**

| Caso | HTTP | Resposta |
|---|---|---|
| evento publicado do organizador | 200 | a página de gestão (mesmo título, estado, formulário de edição, check-in e painel), com a seção "Cancelamento" em modo de confirmação; nada muda no banco |
| rascunho ou cancelado do organizador | 303 | `Location: /organizador/eventos/{id}` |
| id mal formado, inexistente ou de outro organizador | 404 | "Evento não encontrado" (página de erro, sem nenhum dado do evento) |
| participante / visitante | 403 / 303 | guarda da F01: "Acesso restrito a organizadores" / `/entrar?next=%2Forganizador%2Feventos%2F{id}%2Fcancelar` |

### Endpoint: Cancelar evento
- **Method:** POST · **Path:** `/organizador/eventos/{id}/cancelar` · **Authentication:** organizador dono

**Request:** nenhum campo (o corpo, se houver, é ignorado); nenhum campo de versão.

**Response (303):** `Location: /organizador/eventos/{id}?aviso=cancelado`. No `GET` seguinte: aviso
`<p class="notice">Evento cancelado</p>`, `Estado: <strong class="status">Cancelado</strong>`, dados só
para leitura (F02), seções "Check-in", "Painel" (números já convertidos) e "Cancelamento" com a nota de
cancelado.

**Ordem de verificação (transação com a linha do evento travada):**

| Ordem | Caso | HTTP | Resposta | Banco |
|---|---|---|---|---|
| 1 | id mal formado, inexistente ou de outro organizador | 404 | "Evento não encontrado", sem dados | nada muda |
| 2 | evento em rascunho ou já cancelado | 409 | a gestão do evento com `<p class="error">Só eventos publicados podem ser cancelados</p>` | nada muda |
| 3 | evento publicado | 303 | `?aviso=cancelado` | evento `cancelled`; pendentes → `cancelled`; depois confirmados → `refunded`; `declined` e `checked_in` intocados; `payments` intocados |
| — | erro no meio da transação | 500 | página genérica "Algo deu errado. Tente de novo em instantes." | tudo desfeito: evento `published`, ingressos como estavam |

Participante e visitante: como no `GET` (guarda da F01); nada muda.

**Textos fixos da interface:**

| Onde | Texto | Origem |
|---|---|---|
| Título da seção | "Cancelamento" | PRD |
| Botão (publicado) | "Cancelar evento" | PRD |
| Botão (confirmação) | "Confirmar cancelamento" | PRD |
| Aviso depois do cancelamento | "Evento cancelado" | PRD |
| Recusa (rascunho ou cancelado) | "Só eventos publicados podem ser cancelados" | PRD |
| Recusa (alheio) | "Evento não encontrado" | PRD (F02) |
| Explicação (publicado) | "O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados." | spec (A4) |
| Pergunta (confirmação) | "Confirma o cancelamento deste evento? Não será possível desfazer." | spec (A4) |
| Link (confirmação) | "Voltar sem cancelar" | spec (A4) |
| Nota (cancelado) | "Este evento foi cancelado. O cancelamento não pode ser desfeito." | spec (A4) |

**Seção na página (depois da seção "Painel"), por estado do evento:**

| Estado | Seção "Cancelamento" |
|---|---|
| `draft` | ausente (nenhum `id="cancelamento"`, nenhum "Cancelar evento") |
| `published` | explicação + formulário `GET` com o botão "Cancelar evento" |
| `published`, na resposta de `GET …/cancelar` | pergunta + explicação + formulário `POST` com o botão "Confirmar cancelamento" + link "Voltar sem cancelar"; sem o botão "Cancelar evento" |
| `cancelled` | só a nota de cancelado; nenhum botão nem formulário |

Marcação (id do evento `evt_…`; cada botão numa linha, sem atributos de script):

```html
<!-- publicado -->
<section class="cancellation" id="cancelamento">
<h2>Cancelamento</h2>
<p>O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados.</p>
<form method="get" action="/organizador/eventos/evt_…/cancelar#cancelamento" class="inline"><button type="submit">Cancelar evento</button></form>
</section>

<!-- publicado, em confirmação (GET …/cancelar) -->
<section class="cancellation" id="cancelamento">
<h2>Cancelamento</h2>
<p class="cancel-prompt"><strong>Confirma o cancelamento deste evento? Não será possível desfazer.</strong></p>
<p>O cancelamento é irreversível: o evento sai da vitrine e da API de parceiros, os ingressos confirmados são estornados e os pendentes, cancelados.</p>
<form method="post" action="/organizador/eventos/evt_…/cancelar" class="inline"><button type="submit">Confirmar cancelamento</button></form>
<a href="/organizador/eventos/evt_…">Voltar sem cancelar</a>
</section>

<!-- cancelado -->
<section class="cancellation" id="cancelamento">
<h2>Cancelamento</h2>
<p class="cancel-status">Este evento foi cancelado. O cancelamento não pode ser desfeito.</p>
</section>
```

Nenhuma página da feature tem `<script>`, `onclick` nem `confirm(`: não há caixa de diálogo do navegador.

**Efeitos observáveis depois do cancelamento (das features anteriores, verificados aqui):**

| Superfície | Antes (publicado) | Depois (cancelado) |
|---|---|---|
| Vitrine `/` | lista o evento | não lista |
| Página pública `/eventos/{id}` | 200 com a compra | 404 "Evento não encontrado" (qualquer sessão, inclusive o dono) |
| Compra pela vitrine (`POST /eventos/{id}/comprar`, de uma página carregada antes) | 303 | 404 "Evento não disponível para compra"; nenhum ingresso criado |
| `GET /api/partner/events` | item com `availableSeats` | sem o item |
| `POST /api/partner/events/{id}/purchases` (corpo válido) | 202 / 409 | 404 `{"error":"event_not_available"}`; nenhum ingresso criado |
| `GET /api/partner/tickets/{id}` | `pending` / `confirmed` | `cancelled` / `refunded`; `checkedIn` como estava |
| "Meus ingressos" | "pendente" / "confirmado" | "cancelado" / "estornado" |
| "Meus eventos" | "Publicado" | "Cancelado" (o evento continua listado) |
| Gestão | formulário de edição, check-in, painel, "Cancelar evento" | dados só para leitura, check-in, painel, nota de cancelado; sem "Salvar alterações", "Publicar", "Cancelar evento" |
| Editar / publicar por requisição direta | 303 | 409 "Evento cancelado não pode ser editado" |
| Cancelar de novo | — | 409 "Só eventos publicados podem ser cancelados" |
| Check-in | R10 | código do evento → "Evento cancelado"; inexistente ou de outro evento → "Ingresso inválido para este evento" |
| Painel | números do evento | Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita "R$ 0,00", Estornados = estornados |
| Resposta tardia do gateway | aplica | pagamento marcado `processed_at`; ingresso não muda |

### Módulo: `cancelEvent(pool, organizerId, eventId)`

| Entrada | Tipo | Observação |
|---|---|---|
| `pool` | `Pool` | abre a própria transação |
| `organizerId` | string | `user.id` da sessão |
| `eventId` | string | como veio da URL; mal formado → `not_found` sem consultar (`lockOwnedEvent`) |

**Resultado** — exemplo para o E3 do Fluxo do avaliador (T5 pendente, T6 confirmado):

```json
{
  "ok": true,
  "event": { "id": "evt_k3m5q7s2u4w6y8ab", "status": "cancelled", "capacity": 5, "priceCents": 5000 },
  "cancelledTickets": 1,
  "refundedTickets": 1
}
```

Recusas: `{ "ok": false, "reason": "not_found" }`; `{ "ok": false, "reason": "not_published", "event": { … } }`.

### Montagem: `renderManagementPage(db, options)`

`options` ganha `confirmCancellation?: boolean` (só o `GET …/cancelar` o usa). As seções ficam
`[check-in, painel, cancelamento]`; em rascunho, `[check-in, painel]`. As demais chamadas (gestão,
check-in, recusas da edição e da publicação, recusa do cancelamento) não mudam.

## 6. Data Model

**Sem mudança de esquema** (A5). Colunas usadas, todas da F02 e da F03:

**Table: `events` (F02)**

| Column | Type | Uso na F07 |
|---|---|---|
| `id`, `organizer_id` | `text` | trava e dono (`lockOwnedEvent`) |
| `status` | `varchar(20)` | `published → cancelled` (o `CHECK` da F02 já aceita `cancelled`) |
| `updated_at` | `timestamptz` | `now()` da transação |

**Table: `tickets` (F03)**

| Column | Type | Uso na F07 |
|---|---|---|
| `event_id` | `text` | filtro das conversões |
| `status` | `varchar(20)` | `pending → cancelled`, `confirmed → refunded`; `declined`, `cancelled`, `refunded` intocados |
| `updated_at` | `timestamptz` | `now()` da transação (o mesmo do evento) |
| `checked_in` | `boolean` | intocado (A7) |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `events_pkey` (F02) | `id` | btree | trava da linha do evento |
| `ix_tickets_event_status` (F03) | `event_id, status` | btree | as duas conversões acham os ingressos do evento pelo status |

**Escritas da transação (nesta ordem, com a linha do evento já travada):**

```sql
-- 1. evento (rowCount 1; 0 só se não estivesse publicado, o que a conferência anterior já exclui)
UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status = 'published';
-- 2. pendentes primeiro
UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending';
-- 3. depois os confirmados
UPDATE tickets SET status = 'refunded', updated_at = now() WHERE event_id = $1 AND status = 'confirmed';
```

**Ordem de travas (a mesma em todos os caminhos que mudam ingressos de um evento):**

| Caminho | Primeira trava | Depois |
|---|---|---|
| Compra (F03, vitrine e API) | evento `FOR UPDATE` (`lockEventById`) | insere ingresso e pagamento |
| Worker (F03) | evento `FOR UPDATE OF e` (`settlePaymentRow`) | pagamento → ingresso, só se `pending` e evento não `cancelled` |
| Check-in (F05) | evento `FOR UPDATE` (`lockOwnedEvent`) | ingresso `FOR UPDATE` |
| Edição e publicação (F02) | evento `FOR UPDATE` (`lockOwnedEvent`) | contagem de ocupadas, evento |
| **Cancelamento (F07)** | evento `FOR UPDATE` (`lockOwnedEvent`) | evento → ingressos pendentes → ingressos confirmados |

Consequências: nenhuma compra é aceita depois do cancelamento (a compra trava o evento e vê
`cancelled`); um pagamento vencido durante o cancelamento espera a trava e, depois, é ignorado; um
pagamento aplicado antes do cancelamento deixa o ingresso confirmado, que o cancelamento estorna.

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (`src/cancellation/rules.ts`) e **integration** (app real por HTTP,
Postgres dos gates, worker de pagamentos ligado, `CATRACA_GATEWAY_DELAY_FACTOR=0.05` definido pelo comando
do gate: rápido 100 a 200 ms, lento 1,5 a 2 s). Sem suíte e2e: o navegador (confirmação sem caixa de
diálogo, página aberta antes) é verificação em tempo de execução (contrato).

Política de dados: cada teste cria as próprias contas (`createUser`), os próprios eventos pelos
formulários da F02 (`createPublishedEvent`, ou com `publish: false`), as compras pela rota da vitrine,
pela API (`partnerRequest`, com `seed(pool)` no `before`) ou pelo serviço `purchaseTicket` com fator 1
(A10), e lê só os próprios ingressos. Nenhum estado é posto direto no banco, exceto o prazo antecipado de
um pagamento (`payments.due_at = now()`, A10) e o gatilho temporário de falha (A11), sempre restritos ao
evento do teste. Esperas pelo worker por consulta repetida com limite de tempo, nunca pausa fixa. As
asserções comparam com os textos **literais** do PRD (não importam `CANCELLATION_LABELS` nem
`CANCELLATION_MESSAGES`), e o painel é lido por `readDashboard`.

Notação: ⟨C; P; K; V; R; E⟩ = Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/cancellationRules.test.ts` | Unit | `src/cancellation/rules.ts` | regra de quem pode ser cancelado e os textos |
| `test/integration/cancellation.test.ts` | Integration | rotas, serviço, escritas e seção | `CANCEL-01` (exceto a resposta tardia) e `CANCEL-ISOLATION-01` |
| `test/integration/cancellationGateway.test.ts` | Integration | serviço × worker da F03 | resposta tardia do gateway e corrida (R11) |
| `test/integration/cancellationCrossFeature.test.ts` | Integration | cadeia F02/F03/F04/F05/F06 → F07 | `CANCEL-XF-01` (XF-15 a XF-19) |

**`test/unit/cancellationRules.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `canCancel só aceita evento publicado` | `draft`, `published`, `cancelled` | `false`, `true`, `false` |
| `os textos do cancelamento são os do PRD` | rótulos e mensagens | "Cancelamento", "Cancelar evento", "Confirmar cancelamento", "Evento cancelado", "Só eventos publicados podem ser cancelados"; a nota de cancelado não contém "Evento cancelado" |

**`test/integration/cancellation.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `a seção Cancelamento vem depois do Painel só em evento publicado, com o botão Cancelar evento e sem caixa de diálogo (AC-F07-01, AC-F07-09)` | um rascunho e um publicado | rascunho: `200`, sem `id="cancelamento"` nem ">Cancelar evento</button>"; publicado: índices `id="check-in"` < `id="painel"` < `id="cancelamento"`, `<h2>Cancelamento</h2>`, formulário `method="get"` para `…/cancelar#cancelamento` com ">Cancelar evento</button>", sem ">Confirmar cancelamento</button>"; nenhuma das páginas com `<script`, `onclick` ou `confirm(` |
| `GET …/cancelar mostra a confirmação na própria gestão e não muda nada (AC-F07-01)` | publicado com um confirmado | `200`; título e "Estado: Publicado"; formulário `method="post"` para `…/cancelar` com ">Confirmar cancelamento</button>"; link "Voltar sem cancelar" para a gestão; sem ">Cancelar evento</button>"; "Salvar alterações" presente; banco: evento `published`, ingresso `confirmed` |
| `Confirmar cancelamento cancela o evento: 303 com aviso, Estado Cancelado e sem edição, publicação nem novo cancelamento (AC-F07-01, AC-F07-03)` | publicado | `303` `/organizador/eventos/{id}?aviso=cancelado`; o `GET` desse endereço: `<p class="notice">Evento cancelado</p>`, "Estado: Cancelado", a nota de cancelado; sem "Salvar alterações", ">Publicar</button>", ">Cancelar evento</button>", ">Confirmar cancelamento</button>"; os únicos `action=` da página são `/sair` e o do check-in; banco `cancelled` |
| `o cancelamento é irreversível: cancelar de novo, publicar e editar são recusados e nada muda (AC-F07-01, AC-F07-03)` | evento cancelado pela ação | `POST …/cancelar` → `409` com "Só eventos publicados podem ser cancelados"; `POST …/publicar` e `POST …/editar` (campos válidos) → `409` com "Evento cancelado não pode ser editado"; `GET …/cancelar` → `303` para a gestão; banco: `cancelled`, nome, lotação e preço iguais |
| `evento em rascunho não oferece a ação, e cancelar por requisição direta é recusado (AC-F07-09)` | rascunho | `POST …/cancelar` → `409` com "Só eventos publicados podem ser cancelados" e "Estado: Rascunho"; `GET …/cancelar` → `303`; banco `draft`; publicar depois → `303` (continua publicável) |
| `converte na própria requisição pendentes em cancelados e confirmados em estornados; recusados e o check-in não mudam (AC-F07-04)` | lotação 10, R$ 40,00: K1, K2 `0001` e K3 `0002` pela vitrine; espera; check-in de K1; K4 `0003` por `purchaseTicket` (fator 1) e K5 `0004` pela API por `purchaseTicket` com `channel: 'api'` (fator 1) | antes: ⟨2; 2; 1; 6; R$ 80,00; 0⟩; logo depois do `303` (sem espera, menos de 10 s desde o envio): K1 `refunded` com `checked_in` verdadeiro, K2 `refunded`, K3 `declined`, K4 e K5 `cancelled`; `updated_at` de K1, K2, K4, K5 igual ao do evento; painel ⟨0; 0; 0; 0; R$ 0,00; 2⟩ |
| `evento cancelado sai da vitrine e da página pública, recusa a compra da vitrine e tem 0 vagas (AC-F07-02, AC-F07-06)` | lotação 3, sem vendas; página pública carregada antes pelo participante | antes: `/` com o nome, `/eventos/{id}` `200` com "Comprar ingresso", `availableSeats` 3; depois: `/` sem o nome (visitante e participante), `/eventos/{id}` `404` "Evento não encontrado" (visitante, participante e dono), `POST /eventos/{id}/comprar` → `404` "Evento não disponível para compra" e nenhum ingresso no evento, ausente de `GET /api/partner/events`, painel ⟨0; 0; 0; 0; R$ 0,00; 0⟩ |
| `cancela a partir de uma gestão e de uma confirmação carregadas antes de novas compras (AC-F07-07)` | publicado de lotação 5 sem vendas; guarda o HTML da gestão e o da confirmação; depois, uma compra `0001` (espera `confirmed`) e uma `0003` (`purchaseTicket`, fator 1) | o `action` do formulário de confirmação guardado é `/organizador/eventos/{id}/cancelar`, sem campo oculto; o `POST` para esse `action`, sem corpo → `303`; os dois ingressos comprados depois do carregamento ficam `refunded` e `cancelled` |
| `Meus ingressos mostra estornado para o confirmado e cancelado para o pendente (AC-F07-08)` | participante compra V1 `0001` (espera) e V2 `0003` (`purchaseTicket`, fator 1) | antes: "confirmado" e "pendente" com os códigos; depois do cancelamento: a linha de V1 com "estornado" e a de V2 com "cancelado", com o nome do evento e os códigos |
| `uma falha no meio desfaz o cancelamento inteiro (Error Handling do PRD)` | lotação 5: F1 `0001` (espera) e F2 `0003` (`purchaseTicket`, fator 1); gatilho temporário que lança erro ao estornar ingresso deste evento (A11) | `POST …/cancelar` → `500`; banco: evento `published`, F1 `confirmed`, F2 `pending` (a conversão dos pendentes, feita antes, também foi desfeita); gatilho removido no `finally`; um novo `POST` → `303` e F1 `refunded`, F2 `cancelled` |
| `outro organizador recebe 404 Evento não encontrado ao cancelar ou abrir a confirmação, sem nenhum dado, e nada muda (AC-F07-09)` | evento de A com um confirmado; sessão de B | `POST …/cancelar` e `GET …/cancelar` → `404`, "Evento não encontrado", sem o nome, `data-metric` nem "Cancelar evento"; banco: `published`, ingresso `confirmed`; o painel de A igual |
| `participante recebe 403, visitante vai ao login e id mal formado ou inexistente responde 404, sem cancelar nada (AC-F07-09)` | mesmo evento | participante: `403` "Acesso restrito a organizadores" nos dois métodos; visitante: `303` para `/entrar?next=%2Forganizador%2Feventos%2F{id}%2Fcancelar`; A com `evt_invalido` e com um id bem formado inexistente → `404`; banco: `published` |

**`test/integration/cancellationGateway.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `resposta tardia do gateway, aprovada ou recusada, não muda ingresso cancelado (AC-F07-05)` | lotação 5: G1 `0001` pela vitrine (espera `confirmed`); L1 `0003` e L2 `0004` por `purchaseTicket` (fator 1); cancela; antecipa `due_at` de L1 e L2 para `now()` (A10); espera `processed_at` dos dois | L1 e L2 `cancelled`, G1 `refunded`; os dois pagamentos com `processed_at`; `GET /api/partner/tickets/{L1}` → `"status":"cancelled"`; painel ⟨0; 0; 0; 0; R$ 0,00; 1⟩ |
| `com o fator do gate, o 0003 comprado pela API e cancelado continua cancelled depois do prazo do gateway (AC-F07-05)` | compra `0003` pela API (prazo 1,5 a 2 s); confere `pending` e `processed_at` nulo; cancela; espera o `processed_at` (limite 10 s) e pelo menos 2,25 s da compra (45 s × 0,05) | `cancelled` logo depois do `303`; `cancelled` depois do processamento, pelo banco e pela API |
| `cancelamento e resposta do gateway ao mesmo tempo nunca deixam ingresso confirmado ou pendente em evento cancelado (R11)` | 10 rodadas, cada uma num evento novo de lotação 2: compra `0001` por `purchaseTicket` (fator 1); ao mesmo tempo, antecipa o `due_at` e envia `POST …/cancelar`; espera o `processed_at` | `303` em todas; evento `cancelled`; ingresso `refunded` (o worker veio antes) ou `cancelled` (o cancelamento veio antes), nunca `confirmed` nem `pending`; painel com Confirmados 0, Pendentes 0 e Vagas disponíveis 0 |

**`test/integration/cancellationCrossFeature.test.ts`:**

Helper do arquivo, `runE3ThroughCancel()`: como organizador próprio, cria e publica E3 (lotação 5,
R$ 50,00), guarda o HTML da gestão (página carregada antes), compra pela API T5 (`0003`) e, logo depois,
T6 (`0001`); espera T6 `confirmed` pela API; confere T5 `pending` e o pagamento dele sem `processed_at`;
lê o painel; cancela pelo formulário de confirmação (`GET` do `action` do botão "Cancelar evento" da
página guardada, depois `POST` do `action` de "Confirmar cancelamento"); devolve os ids, os códigos C5 e
C6, o instante do envio e os HTMLs.

| Test Function | Description | Assertions |
|---|---|---|
| `XF-15 (F02 → F07): depois do cancelamento, o evento sai da vitrine, continua em Meus eventos como Cancelado e a gestão não permite editar nem republicar` | `runE3ThroughCancel()` | `/` sem o nome (visitante e participante); `/eventos/{id}` `404` "Evento não encontrado"; `/organizador` com o nome e "Cancelado" no mesmo item; gestão sem "Salvar alterações" e ">Publicar</button>"; `POST …/editar` e `POST …/publicar` → `409` "Evento cancelado não pode ser editado"; banco igual |
| `XF-16 (F03 → F07): passos 12 a 14 — em até 10 s T6 refunded e T5 cancelled; depois do prazo do gateway, T5 continua cancelled; vitrine em Meus ingressos` | `runE3ThroughCancel()`; espera o `processed_at` de T5; outro evento E3V com V1 `0001` (espera) e V2 `0003` pela vitrine, cancelado logo depois de V1 confirmar (V2 conferido `pending` antes) | logo depois do `303` (menos de 10 s do envio): T6 `refunded`, T5 `cancelled` pela API; depois do processamento de T5 (e pelo menos 2,25 s da compra): T5 `cancelled`, T6 `refunded`; "Meus ingressos": V1 "estornado", V2 "cancelado", e depois do processamento de V2 ainda "cancelado" |
| `XF-17 (F04 → F07): depois do cancelamento, o evento sai de GET /api/partner/events, a compra pela API responde 404 event_not_available e a consulta mostra refunded e cancelled` | `runE3ThroughCancel()` | antes: `availableSeats` 3; depois: sem o item; `POST …/purchases` com corpo válido → `404` `{"error":"event_not_available"}` e o evento continua com 2 ingressos; `GET /api/partner/tickets/{T6}` → exatamente `ticketId`, `code` (C6), `eventId`, `status` `refunded`, `checkedIn` `false`; T5 → `cancelled` |
| `XF-18 (F05 → F07): no check-in do evento cancelado, C6 resulta em Evento cancelado e um código inexistente em Ingresso inválido para este evento` | `runE3ThroughCancel()`; um evento publicado à parte com um código confirmado | C6 → `200` "Evento cancelado"; C5 → "Evento cancelado"; `ZZZZZZZZ` → "Ingresso inválido para este evento"; o código do outro evento → "Ingresso inválido para este evento"; o campo "Código do ingresso" continua; nenhum `checked_in` no E3 |
| `XF-19 (F06 → F07): depois do cancelamento de E3, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1` | `runE3ThroughCancel()` | antes ⟨1; 1; 0; 3; R$ 50,00; 0⟩; na gestão do redirecionamento ⟨0; 0; 0; 0; R$ 0,00; 1⟩, com espaço comum depois de "R$"; depois do processamento de T5, o mesmo painel |

**Cross-feature:** `XF-15` (F02 → F07), `XF-16` (F03 → F07), `XF-17` (F04 → F07), `XF-18` (F05 → F07)
e `XF-19` (F06 → F07) são cobertos aqui, no contrato consumidor; cada teste exercita a cadeia inteira dos
passos 12 a 14 do Fluxo do avaliador (compras pela API, página carregada antes, cancelamento pela
confirmação e leitura na superfície da feature provedora).
