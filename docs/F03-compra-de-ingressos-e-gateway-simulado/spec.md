# Spec — F03. Compra de ingressos e gateway simulado

## 1. Technical Overview

**What.** A compra de ingressos e tudo que vem dela: o **serviço único de compra** (validação do
cartão, reserva atômica de vaga, ingresso pendente com código e preço pago), o **gateway de
pagamento simulado** persistido no banco e resolvido por um worker no processo do app, o cálculo de
**vagas ocupadas e disponíveis** (R05), a área de compra na página pública, "Ingressos esgotados" na
vitrine, a página **"Meus ingressos"** e a validação **lotação × vagas ocupadas** na edição do evento
(R03), no ponto que a F02 deixou (`capacityEditError`).

**Why.** É aqui que o produto da primeira tentativa vendeu 112 ingressos num show de 100 e deixou
vagas presas em pagamentos que nunca respondiam. Por isso esta feature fixa quatro garantias que as
seguintes herdam sem reescrever:
- uma só porta de compra (`purchaseTicket`), que a F04 chama do mesmo jeito que a vitrine;
- a vaga reservada sob a trava da linha do evento (`SELECT … FOR UPDATE`), provada por um teste de 30
  compras simultâneas nos gates;
- a resposta do gateway aplicada só a ingresso ainda pendente, sob a mesma trava (a F07 conta com isso
  para que uma resposta tardia não ressuscite ingresso cancelado);
- pagamentos gravados com o seu prazo, que um `npm run down`/`up` no meio não perde.

**Scope.**

*Included:*
- Migração `003_tickets.sql`: tabelas `tickets` e `payments`.
- Regras puras: código do ingresso, validação do cartão, decisão e prazo do gateway, vagas disponíveis.
- Configuração `CATRACA_GATEWAY_DELAY_FACTOR` (padrão 1), definida só no comando do gate
  `test-integration` (decisão do usuário, seção 3).
- Serviço de compra e repositório de ingressos e pagamentos.
- Worker de pagamentos no processo do app, ligado ao ciclo de vida do Fastify (decisão do usuário).
- Página pública: área de compra ("Entrar para comprar", formulário com "Número do cartão" e "Comprar
  ingresso", "Ingressos esgotados") e "Vagas disponíveis: N"; vitrine com "Ingressos esgotados".
- `POST /eventos/{id}/comprar` e "Meus ingressos" (`/meus-ingressos`) com dados reais.
- `capacityEditError` real: "A lotação não pode ficar menor que as vagas ocupadas (N)".
- Prova da R07 nos gates: teste de integração com 30 compras simultâneas por HTTP, repetido em eventos
  novos.

*Excluded (outras features):* rotas da API de parceiros e a validação de `buyerEmail` (F04); check-in,
que usa o campo `checked_in` criado aqui (F05); painel (F06); cancelamento do evento e a conversão de
ingressos em cancelados e estornados (F07).

**Input contracts (Consumes):**
- F01: `request.user` com papel; `requireParticipant` (participante só; visitante `303` para o login,
  organizador `403` "Acesso restrito a participantes"); `requireUser`; login com `next`.
- F02: `EventRecord`, `findOnSaleEvent`/`listOnSaleEvents` (regra "à venda"), a transação de edição que
  trava o evento e chama `capacityEditError`, `publicEventPage(user, event, purchase)` e
  `showcasePage(user, events, extra)` com os pontos de extensão, `formatBRL`, `formatDateTime`, `isId`.

**Output contracts (Provides):**
- `purchaseTicket(pool, request, options)` — serviço único de compra (F04).
- Tabela `tickets` e `TicketRecord` (`id`, `code`, `eventId`, `userId`, `buyerEmail`, `channel`,
  `status`, `checkedIn`, `priceCents`, `createdAt`) e `findTicketById` (F04, F05, F06, F07).
- `occupiedSeats`, `availableSeats` e as listagens "à venda" com vagas (`listOnSaleEventsWithSeats`,
  `findOnSaleEventWithSeats`) — F04 e F06.
- Worker de pagamentos com transição só a partir de `pending`, sob a trava do evento (F04, F07).
- Página "Meus ingressos" com os rótulos de status (F07).
- `TICKET_STATUS_LABELS` ("pendente", "confirmado", "recusado", "cancelado", "estornado") e
  `CARD_MESSAGE`.

## 2. Architecture Impact

```mermaid
graph TD
    P["Participante"] -->|"POST /eventos/{id}/comprar"| TR["src/tickets/routes.ts"]
    PARTNER["F04 API"] -.->|"purchaseTicket"| SVC
    TR --> SVC["src/tickets/purchase.ts"]
    SVC --> CARD["src/tickets/card.ts"]
    SVC --> GW["src/tickets/gateway.ts (decisão e prazo)"]
    SVC --> CODES["src/tickets/codes.ts"]
    SVC -->|"BEGIN; evento FOR UPDATE; conta; INSERT"| DB[("Postgres: events, tickets, payments")]
    WK["src/tickets/worker.ts (no processo do app)"] -->|"a cada 100 ms: pagamentos vencidos"| DB
    SR["src/showcase/routes.ts"] --> SEATS["src/tickets/seats.ts"]
    SEATS --> DB
    EDIT["F02 updateEvent"] --> OCC["src/events/occupancy.ts"]
    OCC --> SEATS
    MT["GET /meus-ingressos"] --> TR
    APP["src/app.ts"] -->|"onReady / onClose"| WK
```

**Componentes afetados:** novos em `src/tickets/` e a migração `003_tickets.sql`; modificados
`src/config.ts`, `src/app.ts`, `src/server.ts`, `src/events/occupancy.ts`, `src/events/repository.ts`,
`src/showcase/routes.ts`, `src/showcase/pages.ts`, `src/web/routes.ts`, `scripts/check.mjs` e
`GATES.md`. Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Vaga atômica (R07) | Uma transação: `SELECT … FROM events WHERE id = $1 FOR UPDATE`, conta pendentes + confirmados, recusa se não há vaga, insere ingresso e pagamento, `COMMIT`. Em `READ COMMITTED`, quem pega a trava em seguida conta o que o anterior gravou | `UPDATE` condicional de um contador; isolamento serializável com nova tentativa | Compras do mesmo evento esperam em fila na trava (milissegundos cada); em troca, nenhum contador paralelo que possa divergir dos ingressos, e a mesma trava serve à edição de lotação (F02), ao gateway e ao cancelamento (F07) |
| Gateway simulado | O resultado e o prazo são decididos na compra pelo final do cartão (`approved`/`declined`, atraso sorteado) e gravados em `payments.due_at`; o worker aplica o resultado quando o prazo vence | Chamar uma rotina de gateway no vencimento | Nada que se possa chamar de "externo" no modo padrão; em troca, cada pagamento tem o seu prazo próprio no banco, independente dos outros, e nenhum `setTimeout` em memória |
| Onde roda o worker | No processo do app, ligado ao Fastify: começa no `onReady`, para no `onClose`; a cada 100 ms lê os pagamentos vencidos (decisão do usuário) | Container `worker` separado | Uma falha grave do worker derruba o app junto; em troca, nenhum serviço novo no compose, `down` encerra tudo como antes e os testes de integração ganham o worker ao subir o app |
| Sobrevivência a `down`/`up` | Pagamento pendente fica na tabela com `processed_at` nulo; ao subir, o worker resolve os vencidos na primeira volta | Reagendar em memória na subida | Depois de um `up` tardio o ingresso pode resolver depois do prazo nominal; em troca, nunca fica pendente para sempre ocupando vaga |
| Transição só a partir de `pending` | O worker, numa transação por pagamento: trava o evento, marca o pagamento processado (`WHERE processed_at IS NULL`), aplica `UPDATE tickets … WHERE status = 'pending'` só se o evento não está cancelado | Atualizar o ingresso direto | Uma consulta a mais por pagamento; em troca, resposta tardia não muda ingresso cancelado ou estornado (R11), e a ordem de travas é sempre evento → pagamento → ingresso (sem deadlock com compra, edição e cancelamento) |
| Prazos do gateway | Rápido: 2000 + sorteio × 2000 ms (2 a 4 s); lento: 30000 + sorteio × 10000 ms (30 a 40 s); varredura a cada 100 ms (revisto depois da avaliação; ver a nota abaixo) | Faixa inteira de 2 a 5 s | Sobra folga para "confirmado em até 5 s depois da resposta" (pior caso ~4,1 s mais a transação) e "resolvido antes de 45 s", contando a varredura |
| Atrasos nos testes | `CATRACA_GATEWAY_DELAY_FACTOR` multiplica atrasos e intervalo de varredura (mínimo 20 ms); padrão 1; o compose do `up` não a repassa; o comando do gate `test-integration` a define com `0.05` (decisão do usuário) | Opção só nos testes, sem variável | Os testes de integração não provam os prazos reais (as faixas ficam nos testes unitários e na verificação em tempo de execução); em troca, a suíte não espera 40 s por teste |
| Código do ingresso | 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (sem `0`, `O`, `1`, `I`), 5 bits por byte aleatório; índice único; nova tentativa em colisão | UUID curto, sequencial | 32⁸ ≈ 10¹² combinações; colisão rara e tratada |
| Cartão | Exatamente 16 dígitos depois do `trim` (`^\d{16}$`), a mesma regra na vitrine e na API; guarda-se só o final (`card_last4`) | Aceitar espaços e hífens | Quem digita "4000 0000 0000 0001" recebe a mensagem; em troca, uma só regra nos dois canais e nenhum número completo no banco |
| Recusas da compra, em ordem | cartão inválido → evento indisponível → sem vaga | Evento antes do cartão | A mesma ordem do contrato da API (422 → 404 → 409), que a F04 mapeia sem lógica própria |
| Vagas na página pública | A página pública mostra "Vagas disponíveis: N" e "Meus ingressos" mostra "Valor pago" | Só no painel (F06) e na API (F04) | Dois textos a mais; em troca, R05 e R03 ficam observáveis na interface já nesta feature |

**Decisão registrada depois da avaliação da F03 (2026-12-05).** A avaliação
`avaliacoes/2026-12-05T1907Z-9f7a27b.md` aprovou a feature, mas apontou que, com o atraso rápido de até
4,5 s e a varredura a cada 200 ms, a regra "final `0001` confirmado em até 5 s depois da resposta da
compra" (`AGENTS.md`, seção 5.4) ficava com só ~0,3 s de folga para a transação do worker e a leitura
do status. Para ampliar a folga, o orquestrador decidiu:
- atraso rápido (finais `0001`, `0002` e outro) de **2 a 4 s**: `FAST_DELAY = { minMs: 2000, spanMs: 2000 }`
  (antes `spanMs: 2500`, 2 a 4,5 s);
- varredura do worker a cada **100 ms** no modo padrão: `SWEEP_INTERVAL_MS = 100` (antes 200 ms); com o
  fator, continua `max(20, round(100 × fator))`, nunca abaixo de 20 ms;
- o lento (finais `0003` e `0004`, 30 a 40 s) não muda.

O pior caso do final `0001` passa a ~4,1 s (4 s de atraso + até 100 ms de varredura) mais a transação,
~0,9 s abaixo dos 5 s; a faixa continua dentro dos 2 a 5 s do brief. Com o fator `0.05` dos testes: rápido
100 a 200 ms, lento 1,5 a 2 s, varredura 20 ms (100 × 0,05 = 5 ms, elevado ao mínimo). O contrato não
muda: ele já pede os prazos do brief (5 s, 30 s, 45 s), não as faixas internas.

### Assumptions

- Decisões do usuário nesta spec (2026-12-05): worker no processo do app; atraso encurtado só pela
  variável `CATRACA_GATEWAY_DELAY_FACTOR`, definida apenas no comando do gate `test-integration`.
- Fator nos testes: `0.05` (rápido 100 a 200 ms, lento 1,5 a 2 s, varredura 20 ms): a janela "pendente"
  dura mais que uma requisição de teste, e a suíte não fica lenta. Fator fora de `(0, 1]` faz o app
  falhar ao subir, com mensagem que nomeia a variável.
- A compra pela vitrine é só de participante. Visitante que envia a compra vai ao login com
  `next=/eventos/{id}`; organizador vê, no lugar da compra, "Compras são feitas com uma conta de
  participante." e recebe `403` "Acesso restrito a participantes" se enviar.
- "Meus ingressos" mostra, por ingresso: nome do evento, data do evento, rótulo do status, código e
  "Valor pago"; do mais recente para o mais antigo. Organizador vê a lista vazia (não compra).
- Evento que deixou de estar à venda (rascunho, cancelado, inexistente, id mal formado) responde à
  compra com `404` "Evento não disponível para compra". A página pública desses continua "Evento não
  encontrado" (F02).
- Falha inesperada ao gravar a compra responde `500` com "Não foi possível registrar a compra. Tente de
  novo."; a transação é desfeita e a vaga não fica reservada.
- O banco dos gates roda Postgres 16 com `fsync=off` (só durabilidade): trava de linha e isolamento são
  os mesmos do `up`, então a prova da R07 vale para a stack do `up`. A rajada também é conferida na
  stack real pelo avaliador.
- A decisão do processamento assíncrono vai para o README no fechamento (`AGENTS.md`, seção 12).

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/db/migrations/003_tickets.sql` | New | Esquema | `tickets`, `payments`, índices e restrições (seção 6) |
| `src/config.ts` | Modified | Configuração | `gatewayDelayFactor` de `CATRACA_GATEWAY_DELAY_FACTOR` (padrão 1; `(0, 1]`; inválido → erro); função exportada `readGatewayDelayFactor(env)` |
| `src/tickets/types.ts` | New | Tipos | `TicketStatus`, `TicketChannel`, `TicketRecord`, `TICKET_STATUS_LABELS` |
| `src/tickets/codes.ts` | New | Código do ingresso | `newTicketCode(random)` → 8 caracteres do alfabeto da seção 3; `TICKET_CODE_PATTERN` |
| `src/tickets/card.ts` | New | Cartão | `isValidCardNumber(value)`, `cardLast4(value)`, `CARD_MESSAGE` = "O número do cartão precisa ter 16 dígitos" |
| `src/tickets/gateway.ts` | New | Gateway simulado (regra pura) | `decidePayment(cardNumber, random, factor)` → `{ outcome: 'approved' \| 'declined', delayMs }` pela tabela do brief; `sweepIntervalMs(factor)` |
| `src/tickets/seats.ts` | New | Vagas (R05) | `availableSeats(event, occupied)` (cancelado → 0; nunca negativo); `occupiedSeats(db, eventId)`; `listOnSaleEventsWithSeats(db)` e `findOnSaleEventWithSeats(db, id)` numa consulta com contagem agregada (sem consulta por evento) |
| `src/tickets/repository.ts` | New | SQL de ingressos | `insertTicket` (tenta outro código em colisão), `insertPayment`, `listTicketsByUser` (com nome e data do evento), `findTicketById`, `duePaymentIds`, `settlePaymentRow` |
| `src/tickets/purchase.ts` | New | Serviço único de compra | `purchaseTicket(pool, { eventId, cardNumber, channel, userId?, buyerEmail }, { delayFactor, random })` → `ok` com o ingresso, ou `invalid_card`, `not_available`, `sold_out`; transação com a trava do evento |
| `src/tickets/worker.ts` | New | Processamento do gateway | `settlePayment(pool, paymentId)` (transação: trava o evento, marca o pagamento, aplica a transição só se `pending` e o evento não está cancelado); `startPaymentWorker(pool, { intervalMs, log })` → `{ stop() }` (voltas encadeadas, sem sobreposição; erro registrado e a volta seguinte continua) |
| `src/tickets/pages.ts` | New | HTML | `purchaseArea(user, event, available, options)` (Entrar para comprar / formulário / Ingressos esgotados / aviso para organizador), `soldOutBadge`, `myTicketsPage(user, tickets, notice)` |
| `src/tickets/routes.ts` | New | Rotas | `POST /eventos/:id/comprar`, `GET /meus-ingressos` |
| `src/events/occupancy.ts` | Modified | Ponto de validação da lotação | `capacityEditError` passa a contar as vagas ocupadas e devolver "A lotação não pode ficar menor que as vagas ocupadas (N)" quando a nova lotação é menor |
| `src/events/repository.ts` | Modified | Trava para a compra | `lockEventById(db, id)` (`FOR UPDATE`, sem filtro de dono, `isId` antes) |
| `src/showcase/routes.ts` | Modified | Vitrine e página pública | usam as listagens com vagas; passam a área de compra e "Ingressos esgotados" |
| `src/showcase/pages.ts` | Modified | Página pública | linha "Vagas disponíveis: N" |
| `src/web/routes.ts` | Modified | Páginas-base | remove o "Meus ingressos" provisório |
| `src/app.ts` | Modified | Montagem | registra `ticketRoutes`; opções `gatewayDelayFactor` (padrão: da variável) e `paymentWorker` (padrão `true`); inicia o worker no `onReady` e o para no `onClose` |
| `src/server.ts` | Modified | Entrada | passa o fator da configuração ao `buildApp` |

**Harness (`gate-builder`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `scripts/check.mjs` | Modified | Comando dos gates | o gate `test-integration` roda com `CATRACA_GATEWAY_DELAY_FACTOR=0.05` no ambiente do `node --test`; os outros gates sem ela |
| `GATES.md` | Modified | Documentação | a variável, onde é definida e que o `up` nunca a define; o teste da R07 na suíte `integration` |

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| `src/db/migrations/003_tickets.sql` | `tickets`, `payments` | CREATE | Aplicada pelo runner da F01 na subida e nos gates |

## 5. API Contracts

Rotas HTML, no padrão das features anteriores (formulário `application/x-www-form-urlencoded`, `303`
no sucesso, página com a mensagem no erro).

**Textos fixos da interface:**

| Onde | Texto |
|---|---|
| Status (R09) | "pendente", "confirmado", "recusado", "cancelado", "estornado" |
| Página pública, visitante | botão "Entrar para comprar" (link para `/entrar?next=/eventos/{id}`) |
| Página pública, participante | rótulo "Número do cartão", botão "Comprar ingresso" |
| Página pública, organizador | "Compras são feitas com uma conta de participante." |
| Sem vaga (R07) | "Ingressos esgotados" (vitrine, página pública e resposta à tentativa) |
| Página pública | "Vagas disponíveis: N" |
| Compra aceita | "Compra registrada. Aguardando o pagamento." (em "Meus ingressos") |
| Erros | "O número do cartão precisa ter 16 dígitos"; "Evento não disponível para compra"; "Não foi possível registrar a compra. Tente de novo."; "A lotação não pode ficar menor que as vagas ocupadas (N)" |
| "Meus ingressos" vazio | "Você ainda não tem ingressos." |

### Endpoint: Comprar ingresso (vitrine)
- **Method:** POST · **Path:** `/eventos/{id}/comprar` · **Authentication:** sessão de participante

**Request:**

| Field | Type | Required | Validation | Description |
|---|---|---|---|---|
| `cartao` | string | Yes | exatamente 16 dígitos depois do `trim` | Número do cartão |

**Request Example:** `cartao=4000000000000001`

**Response (303):** `Location: /meus-ingressos?aviso=compra`. O ingresso nasce `pending`, com código,
`price_cents` = preço do evento naquele instante, `channel = 'web'`, `user_id` e `buyer_email` do
participante; o pagamento nasce com o resultado e o prazo do gateway. A resposta não espera o gateway.

**Errors (na ordem do serviço):**

| Caso | HTTP Status | Response |
|---|---|---|
| visitante | 303 | `Location: /entrar?next=%2Feventos%2F<id>` |
| organizador | 403 | "Acesso restrito a participantes" |
| cartão sem 16 dígitos | 422 | página pública com "O número do cartão precisa ter 16 dígitos" junto do campo; nenhum ingresso (se o evento já não está à venda: 404 abaixo) |
| evento inexistente, id mal formado, rascunho ou cancelado | 404 | "Evento não disponível para compra"; nenhum ingresso |
| sem vaga | 409 | página pública com "Ingressos esgotados" no lugar da compra; nenhum ingresso |
| falha ao gravar | 500 | "Não foi possível registrar a compra. Tente de novo."; nada gravado |

### Serviço: `purchaseTicket` (Provides para a F04)

| Entrada | Tipo | Observação |
|---|---|---|
| `eventId` | string | id do evento (`isId` antes do banco) |
| `cardNumber` | string | validado aqui (`invalid_card`) |
| `channel` | `'web' \| 'api'` | canal |
| `userId` | string \| null | participante (vitrine); `null` na API |
| `buyerEmail` | string | e-mail do participante, ou `buyerEmail` da API (a F04 valida o formato antes) |

**Resultado:** `{ ok: true, ticket: { id, code, status: 'pending', eventId, priceCents } }` ou
`{ ok: false, reason: 'invalid_card' | 'not_available' | 'sold_out' }`. A F04 mapeia para `422`, `404`
e `409`.

### Endpoint: Meus ingressos
- **Method:** GET · **Path:** `/meus-ingressos` · **Authentication:** sessão (visitante → login)

**Response (200):** título "Meus ingressos"; aviso "Compra registrada. Aguardando o pagamento." quando
`?aviso=compra`; um item por ingresso do usuário da sessão (`user_id`), do mais recente ao mais antigo:

```html
<li class="ticket"><span class="event">Jazz no Porão</span> <span class="date">05/12/2026 21:00</span>
<span class="status">pendente</span> Código: <span class="code">K7Q2M9XA</span>
Valor pago: <span class="price">R$ 100,00</span></li>
```

Sem ingressos: "Você ainda não tem ingressos.". Compras da API (sem `user_id`) não aparecem para ninguém.

### Página pública e vitrine (modificadas)

| Situação | Página pública (`/eventos/{id}`) | Item da vitrine |
|---|---|---|
| vagas > 0, visitante | "Vagas disponíveis: N"; botão "Entrar para comprar" | sem marca |
| vagas > 0, participante | "Vagas disponíveis: N"; campo "Número do cartão" e "Comprar ingresso" | sem marca |
| vagas > 0, organizador | "Vagas disponíveis: N"; "Compras são feitas com uma conta de participante." | sem marca |
| vagas = 0, qualquer sessão | "Vagas disponíveis: 0"; "Ingressos esgotados" no lugar da compra | "Ingressos esgotados" |

### Edição do evento (F02, modificada pelo ponto de validação)
`POST /organizador/eventos/{id}/editar` com lotação menor que as vagas ocupadas → `422`, a página de
gestão com "A lotação não pode ficar menor que as vagas ocupadas (N)" junto do campo Lotação; nada muda.
Lotação igual ou maior → aceita. Preço novo vale só para compras feitas depois (o pago fica no ingresso).

### Gateway simulado (regra)

| Final do cartão | `outcome` | Atraso (fator 1) | Status final |
|---|---|---|---|
| `0001` | `approved` | 2000 a 4000 ms | confirmado |
| `0002` | `declined` | 2000 a 4000 ms | recusado |
| `0003` | `approved` | 30000 a 40000 ms | confirmado |
| `0004` | `declined` | 30000 a 40000 ms | recusado |
| outro | `declined` | 2000 a 4000 ms | recusado |

## 6. Data Model

**Table: `tickets`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `tkt_` + 16 caracteres |
| `code` | `char(8)` | No | - | Código único do ingresso |
| `event_id` | `text` | No | - | Evento |
| `user_id` | `text` | Yes | - | Participante (vitrine); nulo na API |
| `buyer_email` | `varchar(254)` | No | - | E-mail do comprador |
| `channel` | `varchar(10)` | No | - | `web` ou `api` |
| `status` | `varchar(20)` | No | `'pending'` | `pending`, `confirmed`, `declined`, `cancelled`, `refunded` |
| `price_cents` | `integer` | No | - | Preço pago (vigente na compra) |
| `checked_in` | `boolean` | No | `false` | Check-in (F05) |
| `created_at` | `timestamptz` | No | `now()` | Compra |
| `updated_at` | `timestamptz` | No | `now()` | Última transição |

**Table: `payments`**

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | `text` | No | - | `pay_` + 16 caracteres |
| `ticket_id` | `text` | No | - | Ingresso (um pagamento por ingresso) |
| `card_last4` | `char(4)` | No | - | Final do cartão |
| `outcome` | `varchar(10)` | No | - | `approved` ou `declined` |
| `due_at` | `timestamptz` | No | - | Quando a resposta do gateway "chega" |
| `processed_at` | `timestamptz` | Yes | - | Quando o worker aplicou a resposta |
| `created_at` | `timestamptz` | No | `now()` | Criação |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `ux_tickets_code` | `code` | unique btree | Código único (R09) e busca do check-in (F05) |
| `ix_tickets_event_status` | `event_id, status` | btree | Vagas ocupadas, painel, cancelamento |
| `ix_tickets_user_created_at` | `user_id, created_at DESC` `WHERE user_id IS NOT NULL` | btree parcial | "Meus ingressos" |
| `ux_payments_ticket_id` | `ticket_id` | unique btree | Um pagamento por ingresso |
| `ix_payments_due` | `due_at` `WHERE processed_at IS NULL` | btree parcial | Varredura do worker |

**Constraints:**

| Constraint | Type | Definition | Purpose |
|---|---|---|---|
| `fk_tickets_event` | FOREIGN KEY | `event_id REFERENCES events(id)` | Integridade |
| `fk_tickets_user` | FOREIGN KEY | `user_id REFERENCES users(id)` | Integridade |
| `ck_tickets_code` | CHECK | `code ~ '^[A-HJ-NP-Z2-9]{8}$'` | Formato do código |
| `ck_tickets_status` | CHECK | `status IN ('pending','confirmed','declined','cancelled','refunded')` | Estados válidos |
| `ck_tickets_channel` | CHECK | `channel IN ('web','api')` | Canais |
| `ck_tickets_channel_user` | CHECK | `(channel = 'web') = (user_id IS NOT NULL)` | Vitrine sempre tem conta; API nunca |
| `ck_tickets_price_cents` | CHECK | `price_cents > 0` | Preço pago |
| `fk_payments_ticket` | FOREIGN KEY | `ticket_id REFERENCES tickets(id)` | Integridade |
| `ck_payments_outcome` | CHECK | `outcome IN ('approved','declined')` | Resultados |
| `ck_payments_card_last4` | CHECK | `card_last4 ~ '^[0-9]{4}$'` | Só o final do cartão |

**Migration Example (`003_tickets.sql`):**

```sql
-- F03: ingressos e pagamentos do gateway simulado.
CREATE TABLE tickets (
    id TEXT PRIMARY KEY,
    code CHAR(8) NOT NULL CONSTRAINT ck_tickets_code CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
    event_id TEXT NOT NULL CONSTRAINT fk_tickets_event REFERENCES events (id),
    user_id TEXT CONSTRAINT fk_tickets_user REFERENCES users (id),
    buyer_email VARCHAR(254) NOT NULL,
    channel VARCHAR(10) NOT NULL CONSTRAINT ck_tickets_channel CHECK (channel IN ('web', 'api')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CONSTRAINT ck_tickets_status CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
    price_cents INTEGER NOT NULL CONSTRAINT ck_tickets_price_cents CHECK (price_cents > 0),
    checked_in BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_tickets_channel_user CHECK ((channel = 'web') = (user_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_tickets_code ON tickets (code);
CREATE INDEX ix_tickets_event_status ON tickets (event_id, status);
CREATE INDEX ix_tickets_user_created_at ON tickets (user_id, created_at DESC) WHERE user_id IS NOT NULL;

CREATE TABLE payments (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL CONSTRAINT fk_payments_ticket REFERENCES tickets (id),
    card_last4 CHAR(4) NOT NULL CONSTRAINT ck_payments_card_last4 CHECK (card_last4 ~ '^[0-9]{4}$'),
    outcome VARCHAR(10) NOT NULL CONSTRAINT ck_payments_outcome CHECK (outcome IN ('approved', 'declined')),
    due_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_payments_ticket_id ON payments (ticket_id);
CREATE INDEX ix_payments_due ON payments (due_at) WHERE processed_at IS NULL;
```

**Transações (descritas, sem código):**
- **Compra:** `BEGIN` → evento `FOR UPDATE` (`isId` antes; inexistente ou `status <> 'published'` →
  `not_available`) → `count(*)` de `tickets` com `status IN ('pending','confirmed')` do evento →
  ocupadas ≥ lotação → `sold_out` → `INSERT tickets` (código; colisão do índice único → outro código,
  até 5 tentativas, cada uma com `ON CONFLICT (code) DO NOTHING`) → `INSERT payments` com
  `due_at = now() + atraso` (relógio do banco) → `COMMIT`.
- **Resposta do gateway:** a varredura lê `payments` com `processed_at IS NULL AND due_at <= now()`
  (até 100 por volta, por `due_at`); para cada um, uma transação: evento do ingresso `FOR UPDATE` →
  `UPDATE payments SET processed_at = now() WHERE id = $1 AND processed_at IS NULL` (0 linhas → já
  processado, fim) → se o evento não está cancelado, `UPDATE tickets SET status = 'confirmed'|'declined',
  updated_at = now() WHERE id = $2 AND status = 'pending'` → `COMMIT`.
- **Edição de lotação (F02):** dentro da transação que já travou o evento, `capacityEditError` conta as
  ocupadas e recusa lotação menor.

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (regras puras, aleatoriedade e fator como argumento) e **integration**
(app real por HTTP, Postgres dos gates, worker ligado, `CATRACA_GATEWAY_DELAY_FACTOR=0.05` definido pelo
comando do gate). Os prazos reais (2 a 5 s, 30 a 40 s, 5 s, 45 s) não são provados pela integração: as
faixas ficam nos testes unitários do gateway, e os prazos na stack do `up`, pelo avaliador.

Política de dados: cada teste cria os próprios eventos (organizador próprio, via formulário da F02) e
contas (`createUser`); procura os próprios ingressos por id, código ou evento; nunca conta tabelas
inteiras. Esperas pelo worker são por consulta repetida com limite de tempo, nunca uma pausa fixa.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/ticketCodes.test.ts` | Unit | `src/tickets/codes.ts` | alfabeto, tamanho, caracteres excluídos |
| `test/unit/card.test.ts` | Unit | `src/tickets/card.ts` | 16 dígitos, limites, tipo |
| `test/unit/gateway.test.ts` | Unit | `src/tickets/gateway.ts` | cada final, faixas de atraso nos dois extremos do sorteio, fator, intervalo |
| `test/unit/seats.test.ts` | Unit | `availableSeats` | lotação − ocupadas, cancelado = 0, nunca negativo |
| `test/unit/config.test.ts` | Unit | `src/config.ts` | fator padrão, válido e inválido |
| `test/integration/purchase.test.ts` | Integration | `POST /eventos/:id/comprar`, página pública, vitrine | `PURCHASE-01` e XF-03 |
| `test/integration/gateway.test.ts` | Integration | `src/tickets/worker.ts` com o app | `GATEWAY-01` (transições, vaga liberada, independência, reinício, só de `pending`) |
| `test/integration/myTickets.test.ts` | Integration | `GET /meus-ingressos` | `MYTICKETS-01` e XF-02 |
| `test/integration/capacityEdit.test.ts` | Integration | edição da F02 com ingressos | `CAPACITY-01` e XF-04 |
| `test/integration/purchaseConcurrency.test.ts` | Integration | serviço de compra sob concorrência | `CONCURRENCY-01` (R07) |
| `test/integration/access.test.ts` | Integration (sem mudança esperada) | F01 | os testes que esperam "Você ainda não tem ingressos." continuam valendo: a conta deles não compra, e a lista real fica vazia |

| Test Function | Description | Assertions |
|---|---|---|
| `newTicketCode usa 8 caracteres do alfabeto sem 0, O, 1 e I` | bytes 0..31 | mapeamento exato; regex `^[A-HJ-NP-Z2-9]{8}$` |
| `isValidCardNumber aceita exatamente 16 dígitos` | `4000000000000001`, com espaços nas pontas | `true` |
| `isValidCardNumber recusa 15, 17, letras, espaços no meio e vazio` | `123`, 15 e 17 dígitos, `4000 0000 0000 0001`, `""` | `false` |
| `decidePayment segue o final do cartão` | 0001, 0002, 0003, 0004, 0009 | outcome da tabela |
| `decidePayment sorteia rápido entre 2000 e 4000 ms e lento entre 30000 e 40000 ms` | sorteio 0 e ~1 | 2000/4000 e 30000/40000 |
| `decidePayment multiplica pelo fator` | fator 0.05 | 100 a 200 e 1500 a 2000 ms |
| `sweepIntervalMs é 100 ms no fator 1 e nunca abaixo de 20 ms` | fator 1, sem fator, 0.5, 0.05 | 100, 100, 50, 20 |
| `availableSeats é lotação menos ocupadas, zero se cancelado, nunca negativo` | 2/1, 2/2, 5/7, cancelado | 1, 0, 0, 0 |
| `readGatewayDelayFactor usa 1 sem a variável e recusa fora de (0, 1]` | ausente, `0.05`, `0`, `2`, `abc` | 1, 0.05, erro |
| `compra na vitrine nasce pendente e vai a Meus ingressos com o aviso` | participante, `4000000000000003` | 303 `/meus-ingressos?aviso=compra`; aviso; item com evento, "pendente", código de 8; banco `pending`, `web`, `price_cents` |
| `compra responde antes do gateway` | `4000000000000001` | status `pending` logo depois da resposta |
| `cartão sem 16 dígitos é recusado sem criar ingresso` | `123`, 15, 17 dígitos, letras | 422 e "O número do cartão precisa ter 16 dígitos"; 0 ingressos do evento |
| `rascunho não vende e depois de publicado vende (XF-03)` | rascunho; publicar | 404 "Evento não disponível para compra", 0 ingressos; depois 303 |
| `evento cancelado ou inexistente não vende` | `cancelled` (banco); `evt_aaaaaaaaaaaaaaaa`; `qualquer` | 404 e a mensagem; 0 ingressos |
| `sem vaga a vitrine e a página mostram Ingressos esgotados` | lotação 1, uma compra; participante e visitante | item com "Ingressos esgotados"; página com "Ingressos esgotados", sem o formulário nem "Entrar para comprar"; "Vagas disponíveis: 0" |
| `tentativa de página carregada antes recebe Ingressos esgotados` | lotação 1 esgotada; POST | 409, "Ingressos esgotados"; 1 ingresso no evento |
| `página pública mostra Vagas disponíveis e a área por papel` | visitante, participante, organizador | "Vagas disponíveis: 2"; "Entrar para comprar" com `next`; formulário; aviso de organizador |
| `visitante que envia a compra vai ao login e volta à página do evento (AC-F03-13)` | sem cookie; login com `next` | 303 `/entrar?next=%2Feventos%2F<id>`; depois do login 303 `/eventos/<id>`; página com o formulário |
| `organizador não compra` | POST com sessão de organizador | 403 "Acesso restrito a participantes"; 0 ingressos |
| `pendente ocupa vaga e recusado libera (AC-F03-06)` | lotação 2, `4000000000000002` | "Vagas disponíveis: 1" logo depois; 2 depois do worker |
| `final 0001 fica confirmado` | `4000000000000001` | `confirmed` dentro do limite do teste |
| `finais 0002 e 0009 ficam recusados` | dois ingressos | `declined` |
| `finais 0003 e 0004 ficam pendentes mais que os rápidos e depois confirmado e recusado` | dois ingressos | `pending` passado o prazo rápido; depois `confirmed` e `declined` |
| `cartão lento não atrasa outro (AC-F03-09)` | 0003 e logo 0001 | 0001 `confirmed` enquanto 0003 `pending` |
| `resposta do gateway só muda ingresso pendente` | ingresso pendente posto `cancelled` no banco antes do prazo | continua `cancelled`; pagamento marcado processado |
| `evento cancelado não recebe resposta do gateway` | evento `cancelled` (banco) com ingresso `pending` | ingresso continua `pending` (a F07 o converte) |
| `pagamento pendente sobrevive ao app parado (AC-F03-12)` | compra com 0003; fecha o app; sobe outro | o ingresso sai de `pending` no app novo |
| `Meus ingressos lista só os do participante, do mais recente ao mais antigo` | duas contas, compras alternadas | só os próprios; ordem por compra; nome e data do evento, rótulo, código, valor pago |
| `códigos têm 8 caracteres e são únicos` | 10 compras | regex; códigos distintos; índice único no banco |
| `conta criada pela interface compra e vê o ingresso pendente e depois confirmado (XF-02)` | `/cadastro`, compra 0001 | "pendente" e depois "confirmado"; outra conta não vê |
| `lotação abaixo das ocupadas é recusada com o número e aumentar é aceito (AC-F03-10)` | lotação 2, 2 ocupadas | "A lotação não pode ficar menor que as vagas ocupadas (2)" ao pôr 1; 3 aceito |
| `preço novo vale só para compras seguintes (AC-F03-11, XF-04)` | 100 → 150 | antigos 10000; seguinte 15000; "Valor pago" em Meus ingressos |
| `30 compras simultâneas num evento de lotação 5 aceitam exatamente 5, em vários eventos (AC-F03-08)` | 5 eventos novos, 30 POST em paralelo cada | em cada um: 5 respostas 303, 25 respostas 409 com "Ingressos esgotados", nenhuma outra; 5 ingressos `pending`/`confirmed` no banco |

**Cross-feature:** `XF-02` (F01 → F03), `XF-03` e `XF-04` (F02 → F03) são cobertos aqui. Os que partem da
F03 ficam nos contratos consumidores: `XF-07` e `XF-08` (F04), `XF-10` (F05), `XF-12` (F06), `XF-16` (F07).
