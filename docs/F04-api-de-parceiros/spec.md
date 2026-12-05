# Spec — F04. API de parceiros

## 1. Technical Overview

**What.** As três rotas da API de parceiros, com o contrato fixo do brief: listagem dos eventos à
venda (`GET /api/partner/events`), compra de um ingresso (`POST /api/partner/events/{eventId}/purchases`)
e consulta de um ingresso de qualquer canal (`GET /api/partner/tickets/{ticketId}`). Todas autenticadas
só pela chave do cabeçalho `X-Api-Key` (F01), conferida antes de o corpo ser lido. A compra passa pelo
**mesmo serviço** da vitrine (`purchaseTicket`, F03), pelo canal `api`; as vagas e a consulta reusam
as consultas da F03. Nenhuma regra de domínio nova: esta feature é uma borda HTTP sobre o que F01, F02
e F03 já provêm.

**Why.** O brief fixa o contrato porque o avaliador conversa com a API pela linha de comando: campos,
status HTTP, códigos de erro e a **ordem** das verificações (401 → 422 → 404 → 409) não podem variar.
A primeira tentativa do produto falhou nos encontros: canais contando vagas cada um do seu jeito e
verificações que só olhavam uma parte. Por isso a F04 não tem caminho de compra próprio — a reserva
atômica da R07, o gateway e a transição só a partir de `pending` são os da F03 — e a prova da R07
também passa a rodar **pela API** nos gates (30 compras simultâneas, lotação 5, eventos novos).
Um detalhe do Fastify decide a ordem 401 → 422: ele interpreta o corpo JSON antes do `preHandler`, então
a chave é conferida num hook `onRequest` (`AGENTS.md`, seção 6, item 13).

**Scope.**

*Included:*
- Plugin encapsulado `src/partner/routes.ts` com as três rotas, o hook `onRequest` da chave, só o
  parser de JSON no escopo e um handler de erro do escopo (corpo inválido → `422`
  `{"error":"invalid_request"}`; falha inesperada → `500` `{"error":"internal_error"}`).
- Validação do corpo da compra (`src/partner/validation.ts`) com as regras que já existem: e-mail da
  F01 (`isValidEmail`) e cartão da F03 (`isValidCardNumber`).
- Formato das respostas com exatamente os campos do contrato (`src/partner/responses.ts`) e a data com
  fuso (`toIsoWithOffset` em `src/lib/datetime.ts`, `-03:00`).
- Registro do plugin em `src/app.ts` (um import e uma linha).
- Prova da R07 pela API nos gates: `test/integration/partnerConcurrency.test.ts`.

*Excluded (outras features):* check-in (F05); painel (F06); cancelamento e os status `cancelled` e
`refunded` (F07) — a consulta só os reflete quando existirem; gestão de chaves pela interface (fora de
escopo, PRD seção 7). Nenhuma mudança em `src/events/`, na página de gestão, nas migrações nem no
handler de erro global de `src/app.ts`.

**Input contracts (Consumes):**
- F01: `requirePartnerKey` e `verifyPartnerKey` (`src/partner/apiKey.ts`), a chave fixa
  `catraca-parceiro-local` criada pela seed (`partner_keys`, só o SHA-256), `isValidEmail`
  (`src/auth/validation.ts`), o hook global de sessão que já ignora `/api` (`isApiPath`).
- F02: `EventRecord` (id, nome, início, preço atual, estado) e a regra única "à venda"
  (`onSaleCondition`, publicado e não cancelado), usada pelas consultas da F03; o deslocamento fixo
  UTC−03:00 de `src/lib/datetime.ts`.
- F03: `purchaseTicket(pool, request, options)` com `channel: 'api'` e `userId: null`, e o resultado
  `ok` / `invalid_card` / `not_available` / `sold_out`; `listOnSaleEventsWithSeats` (vagas da R05 numa
  consulta); `findTicketById` (qualquer canal; id mal formado → `null`); `isValidCardNumber`; o worker
  de pagamentos, que resolve as compras da API como as da vitrine; o fator de atraso do gateway
  (`gatewayDelayFactor` do `buildApp`).

**Output contracts (Provides):**
- As três rotas com o contrato fixo (F07 verifica a listagem, a compra e a consulta depois do
  cancelamento).
- Ingressos do canal `api` (`channel = 'api'`, `user_id` nulo, `buyer_email` informado), que contam em
  lotação, painel (F06), check-in (F05) e cancelamento (F07) exatamente como os da vitrine, por virem do
  mesmo serviço e da mesma tabela.

## 2. Architecture Impact

```mermaid
graph TD
    PARC["Parceiro (curl)"] -->|"X-Api-Key"| HOOK["onRequest: requirePartnerKey (src/partner/apiKey.ts)"]
    HOOK -->|"chave inválida"| E401["401 unauthorized"]
    HOOK --> ROUTES["src/partner/routes.ts (plugin encapsulado)"]
    ROUTES --> VAL["src/partner/validation.ts"]
    VAL -.->|"isValidEmail"| AUTHV["src/auth/validation.ts"]
    VAL -.->|"isValidCardNumber"| CARD["src/tickets/card.ts"]
    ROUTES --> RESP["src/partner/responses.ts"]
    RESP --> DT["src/lib/datetime.ts (toIsoWithOffset)"]
    ROUTES -->|"canal api"| SVC["src/tickets/purchase.ts (purchaseTicket)"]
    ROUTES --> SEATS["src/tickets/seats.ts (listOnSaleEventsWithSeats)"]
    ROUTES --> REPO["src/tickets/repository.ts (findTicketById)"]
    HOOK --> PK[("partner_keys")]
    SVC --> DB[("Postgres: events, tickets, payments")]
    SEATS --> DB
    REPO --> DB
    WK["src/tickets/worker.ts"] --> DB
    APP["src/app.ts"] -->|"register (delayFactor)"| ROUTES
```

**Componentes afetados:** novos `src/partner/routes.ts`, `src/partner/validation.ts` e
`src/partner/responses.ts`; modificados `src/partner/apiKey.ts` (só o comentário),
`src/lib/datetime.ts` (uma função nova no fim), `src/app.ts` (registro do plugin) e `GATES.md` (uma
frase). Caminhos completos na seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Onde a chave é conferida | Hook `onRequest` no escopo do plugin da API, com o `requirePartnerKey` da F01: roda antes do parse do corpo, então JSON mal formado sem chave dá `401`, não erro de corpo | `preHandler` (o que o comentário da F01 previa) | Uma consulta ao banco por requisição antes do parse; em troca, a ordem 401 → 422 do contrato vale até para corpo ilegível |
| Escopo das mudanças | Plugin encapsulado (`app.register` sem `fastify-plugin`): o hook da chave, os parsers e o handler de erro valem só para as três rotas; `src/app.ts` ganha um import e uma linha de registro; o handler de erro global não muda | Ajustar o handler global de `src/app.ts` para `/api/partner` | Dois handlers de erro para olhar; em troca, a vitrine e a área de organizador não mudam, e o `src/app.ts` quase não muda (a F05 trabalha ao mesmo tempo, em outra branch) |
| Corpo inválido | Handler de erro do escopo: todo erro 4xx do framework (JSON mal formado ou vazio, tipo de conteúdo sem parser `415`, corpo grande demais `413`, `__proto__`) vira `422` `{"error":"invalid_request"}`; qualquer outro erro vira `500` `{"error":"internal_error"}` e é registrado no log | Repassar o status do Fastify (o que o handler global faz hoje para `/api`) | Um `413` ou `415` "vira" `422`; em troca, o parceiro vê um só código para corpo inválido, como o contrato manda |
| Tipo do corpo | Só JSON: no escopo do plugin, os parsers herdados da raiz para `application/x-www-form-urlencoded` (o `@fastify/formbody`) e `text/plain` são removidos; outro tipo → `415` do Fastify → `422` | Aceitar formulário também | Um parceiro que esquece o `Content-Type: application/json` recebe `422`; em troca, o contrato (`Content-Type: application/json`, brief) é o único formato aceito |
| Validação do corpo | Função pura `parsePurchaseBody(body)`: objeto JSON com `buyerEmail` texto (depois de `trim`, `isValidEmail` da F01: até 254 caracteres, sem controle, `a@b.c`) e `cardNumber` texto (`isValidCardNumber` da F03: 16 dígitos depois do `trim`); campos extras ignorados | Schema zod próprio, ou schema JSON do Fastify | Nenhuma regra nova a manter em dois lugares; em troca, a função tem testes unitários próprios |
| Compra | `purchaseTicket(app.db, { eventId, cardNumber, channel: 'api', userId: null, buyerEmail }, { delayFactor })`; recusas mapeadas sem lógica própria: `not_available` → `404`, `sold_out` → `409`, `invalid_card` → `422` (inalcançável depois da validação; mapeado por segurança) | Consulta e inserção próprias da API | Nenhuma; é a garantia da seção 6, item 1 do `AGENTS.md` (um único caminho de compra) |
| Ordem 422 → 404 → 409 | Primeiro `parsePurchaseBody`; só então o serviço, que confere evento (trava) e vaga, nessa ordem | Conferir o evento antes do corpo | Corpo inválido para evento inexistente dá `422` (como o PRD exige), sem consultar o banco |
| Campos exatos | Funções de formato que montam cada objeto campo a campo (`toPartnerEvent`, `toPartnerTicket`, `toPurchaseAccepted`), nunca espalhando o registro do banco | Schema de resposta do Fastify (serialização que descarta o resto) | Um lugar a mais para manter os nomes; em troca, nenhum campo interno (`organizerId`, `buyerEmail`, `priceCents` do ingresso) vaza, e os testes unitários conferem as chaves |
| `startsAt` | `toIsoWithOffset(date)` em `src/lib/datetime.ts`: `AAAA-MM-DDTHH:MM:SS-03:00`, no horário de São Paulo, sem milissegundos (o exemplo do brief: `2026-12-05T21:00:00-03:00`) | `toISOString()` em UTC (`…Z`) | Uma função a mais no módulo de datas; em troca, o valor é igual ao exemplo do brief e usa o mesmo deslocamento fixo do resto do produto |
| Listagem | `listOnSaleEventsWithSeats` da F03 (publicado e não cancelado, ordem por início, criação e id; vagas numa consulta só); sem filtro por vagas: esgotado aparece com `availableSeats: 0` | Filtrar eventos com vaga | Nenhuma; "à venda" é publicado e não cancelado (`AGENTS.md`, 5.5) |
| Concorrência (R07) | Nada novo no caminho: a trava da linha do evento da F03 serializa compras dos dois canais; o pool continua com 20 conexões (a conferência da chave é uma consulta curta, fora da transação, e a transação não pede outra conexão) | Contador próprio na API | Compras do mesmo evento esperam na fila da trava; em troca, a prova da F03 vale para a API e ganha um teste próprio por HTTP nos gates |
| Rotas fora do contrato | Caminho inexistente em `/api` continua com o `404` `{"error":"not_found"}` do handler global (sem conferir chave) | Exigir a chave em todo `/api/partner/*` | Nenhuma: o contrato fala das três rotas |

### Assumptions

Decisões que o PRD não responde, tomadas pela **Auto-Accept Policy** do `spec-writer` (modo batch, sem
usuário disponível), para revisão:

1. **Só corpo JSON** (linha "Partial PRD specifications"): `Content-Type` diferente de
   `application/json` → `422` `{"error":"invalid_request"}`, inclusive formulário.
2. **`cardNumber` precisa ser texto** (linha "Partial PRD specifications"): número JSON
   (`"cardNumber":4000000000000001`), `null` ou outro tipo → `422`. Espaços nas pontas são aceitos (a
   regra da F03 faz `trim`); espaços ou hífens no meio, não.
3. **`buyerEmail`** (linha "Partial PRD specifications"): texto, `trim`, em minúsculas, com a regra de
   e-mail do cadastro (`isValidEmail`, até 254 caracteres). É guardado em `tickets.buyer_email` já
   normalizado. Não precisa ser de uma conta, e o mesmo e-mail compra quantas vezes quiser.
4. **Campos extras no corpo são ignorados** (linha "Technical decisions with a clear recommendation").
5. **Falha inesperada** (banco fora do ar, erro de programação): `500` `{"error":"internal_error"}`,
   com a transação da compra desfeita (padrão do handler global de `/api` desde a F01). Não faz parte do
   contrato e não deve ocorrer na rajada.
6. **Formato de `startsAt`**: sempre com segundos e `-03:00`, sem milissegundos (linha "Partial PRD
   specifications"; o PRD só dá o exemplo).
7. **Ordem da listagem**: pela data de início, depois criação e id (herdada da vitrine). O contrato não
   fixa ordem.
8. **Nenhuma migração** (linha "Technical decisions with a clear recommendation"): o número `004` fica
   reservado e sem uso; a F05 usa o `005`.
9. **Chave conferida a cada requisição** pelo hash no banco, sem cache em memória: a chave é fixa e a
   consulta usa o índice único `ux_partner_keys_key_hash`. Comparação exata (maiúsculas contam), como
   na F01.
10. **Consulta de ingresso sem dono**: há uma chave só; ela consulta ingresso de qualquer canal e de
    qualquer evento (o contrato pede "qualquer canal").
11. **Respostas** com `Content-Type: application/json; charset=utf-8`, sem cabeçalhos de cache. As
    rotas `GET` ganham o `HEAD` automático do Fastify (sem efeito no contrato).
12. **Coordenação com a F05** (wave 4, em paralelo, outra branch): a F04 só cria arquivos em
    `src/partner/` e testes com prefixo `partner` (mais `test/support/partner.ts`); fora disso, mexe só
    em `src/app.ts` (um import em ordem alfabética, depois de `./events/routes.ts`, e o registro logo
    depois de `ticketRoutes`), no fim de `src/lib/datetime.ts`, no fim de `test/unit/datetime.test.ts`
    e numa frase do `GATES.md`. Não toca `src/events/`, a página de gestão, `src/tickets/` nem as
    migrações.
13. **Testes de integração usam a chave da seed** (`seed(pool)` no `before`, como o
    `partnerKey.test.ts` da F01): a seed é idempotente e a chave não muda; nenhum teste a altera.
14. **Prazos reais** (5 s, 30 s, 45 s) ficam na verificação em tempo de execução, como na F03: o gate
    de integração roda com `CATRACA_GATEWAY_DELAY_FACTOR=0.05`.

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/partner/routes.ts` | New | Plugin da API de parceiros | `partnerRoutes(app, { delayFactor })`; no escopo: `addHook('onRequest', requirePartnerKey)`, remove os parsers de formulário e de texto, `setErrorHandler` (4xx do framework → `422` `invalid_request`; demais → `500` `internal_error`); `GET /api/partner/events`, `POST /api/partner/events/:eventId/purchases` (`202`), `GET /api/partner/tickets/:ticketId` |
| `src/partner/validation.ts` | New | Corpo da compra | `parsePurchaseBody(body: unknown)` → `{ ok: true, value: { buyerEmail, cardNumber } }` ou `{ ok: false }`; reusa `isValidEmail` e `isValidCardNumber` |
| `src/partner/responses.ts` | New | Formato do contrato | `PARTNER_ERRORS` (`unauthorized`, `invalid_request`, `event_not_available`, `sold_out`, `ticket_not_found`, `internal_error`); `toPartnerEvent(event: EventWithSeats)`; `toPartnerTicket(ticket: TicketRecord)`; `toPurchaseAccepted(ticket: PurchasedTicket)`; `purchaseRefusal(reason: PurchaseRefusal)` → `{ statusCode, body }` |
| `src/partner/apiKey.ts` | Modified | Chave de parceiro | Só o comentário de `requirePartnerKey`: montado como `onRequest` pela F04 (antes do parse); comportamento igual (o `partnerKey.test.ts` da F01 continua valendo) |
| `src/lib/datetime.ts` | Modified | Data com fuso | `toIsoWithOffset(date)` → `"2026-12-05T21:00:00-03:00"`, com o deslocamento fixo do módulo; no fim do arquivo |
| `src/app.ts` | Modified | Montagem | `import { partnerRoutes } from './partner/routes.ts'` e `await app.register(partnerRoutes, { delayFactor: gatewayDelayFactor })` logo depois de `ticketRoutes`; nada mais |

**Harness:**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `GATES.md` | Modified | Documentação | No item da R07 da política de dados: a prova também roda pela API (`test/integration/partnerConcurrency.test.ts`) |

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| — | — | — | Nenhuma migração (seção 6) |

## 5. API Contracts

Contrato fixo do brief (`REGRAS_DESAFIO.md`, "API de parceiros"; `AGENTS.md`, 5.5). Todas as rotas:
`X-Api-Key` obrigatório; respostas JSON (`Content-Type: application/json; charset=utf-8`); IDs são
strings (`evt_…`, `tkt_…`). Sem sessão, cookie, CSRF, rate limit ou redirecionamento.

**Erros comuns (antes de qualquer outro, no `onRequest`):**

| Caso | HTTP Status | Corpo exato |
|---|---|---|
| sem `X-Api-Key`, vazio ou com chave que não está em `partner_keys` | 401 | `{"error":"unauthorized"}` |
| falha inesperada | 500 | `{"error":"internal_error"}` |

### Endpoint: Eventos à venda
- **Method:** GET · **Path:** `/api/partner/events` · **Authentication:** `X-Api-Key`

**Request:** sem parâmetros.

**Response (Success - 200):** array no topo, um objeto por evento publicado e não cancelado (esgotado
incluído), pela data de início.

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Id do evento (`evt_…`) |
| `name` | `string` | Nome |
| `startsAt` | `string` | Início em ISO 8601 com fuso, `AAAA-MM-DDTHH:MM:SS-03:00` |
| `priceCents` | `integer` | Preço atual em centavos |
| `availableSeats` | `integer` | Vagas disponíveis (R05): lotação − (pendentes + confirmados); nunca negativo |

**Response Example:**
```json
[
  {
    "id": "evt_k3m9q2x7ab4cd5ef",
    "name": "Jazz no Porão",
    "startsAt": "2026-12-05T21:00:00-03:00",
    "priceCents": 10000,
    "availableSeats": 2
  }
]
```

Sem eventos à venda: `[]`.

### Endpoint: Compra de um ingresso
- **Method:** POST · **Path:** `/api/partner/events/{eventId}/purchases` · **Authentication:** `X-Api-Key`
- **Content-Type:** `application/json`

**Request:**

| Field | Type | Required | Validation | Description |
|---|---|---|---|---|
| `buyerEmail` | `string` | Yes | `trim`; e-mail bem formado (`isValidEmail`), até 254 caracteres; guardado em minúsculas | E-mail do comprador; não precisa ser de uma conta |
| `cardNumber` | `string` | Yes | exatamente 16 dígitos depois do `trim` (`isValidCardNumber`) | Cartão; só o final é guardado (`payments.card_last4`); o final decide o gateway simulado |

**Request Example:**
```json
{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }
```

**Response (Success - 202):** responde sem esperar o gateway; o ingresso nasce `pending`, ocupa vaga,
`channel = 'api'`, `user_id` nulo, `price_cents` = preço do evento no instante da compra.

| Field | Type | Description |
|---|---|---|
| `ticketId` | `string` | Id do ingresso (`tkt_…`) |
| `code` | `string` | Código de 8 caracteres (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) |
| `status` | `string` | Sempre `"pending"` |

**Response Example:**
```json
{ "ticketId": "tkt_51xqa7bc2de3fg4h", "code": "K7Q2M9XA", "status": "pending" }
```

**Error Codes (nesta ordem, depois da chave):**

| Code | HTTP Status | Description |
|---|---|---|
| `invalid_request` | 422 | Corpo inválido: não é objeto JSON, `Content-Type` não é JSON, JSON mal formado ou vazio, campo faltando, `buyerEmail` mal formado, `cardNumber` que não é texto de 16 dígitos — mesmo que o evento não exista; nenhum ingresso criado |
| `event_not_available` | 404 | Evento inexistente, id mal formado, rascunho ou cancelado; nenhum ingresso criado |
| `sold_out` | 409 | Sem vaga (ocupadas = lotação, sob a trava do evento); nenhum ingresso criado |

### Endpoint: Consulta de um ingresso
- **Method:** GET · **Path:** `/api/partner/tickets/{ticketId}` · **Authentication:** `X-Api-Key`

**Response (Success - 200):** ingresso de qualquer canal (vitrine ou API).

| Field | Type | Description |
|---|---|---|
| `ticketId` | `string` | Id do ingresso |
| `code` | `string` | Código do ingresso |
| `eventId` | `string` | Id do evento |
| `status` | `string` | `pending`, `confirmed`, `declined`, `cancelled` ou `refunded` (valor do banco) |
| `checkedIn` | `boolean` | Check-in feito (F05) |

**Response Example:**
```json
{ "ticketId": "tkt_51xqa7bc2de3fg4h", "code": "K7Q2M9XA", "eventId": "evt_k3m9q2x7ab4cd5ef", "status": "confirmed", "checkedIn": false }
```

**Error Codes:**

| Code | HTTP Status | Description |
|---|---|---|
| `ticket_not_found` | 404 | Id inexistente ou mal formado (`findTicketById` devolve `null` sem consultar o banco) |

### Mapeamento do serviço de compra (sem regra própria)

| Resultado de `purchaseTicket` | HTTP Status | Corpo |
|---|---|---|
| `{ ok: true, ticket }` | 202 | `toPurchaseAccepted(ticket)` |
| `not_available` | 404 | `{"error":"event_not_available"}` |
| `sold_out` | 409 | `{"error":"sold_out"}` |
| `invalid_card` (inalcançável depois da validação) | 422 | `{"error":"invalid_request"}` |
| exceção | 500 | `{"error":"internal_error"}` (log; transação desfeita pelo `withTransaction`) |

## 6. Data Model

Nenhuma mudança de esquema e nenhuma migração. A F04 lê e escreve só pelo que já existe:

| Tabela | Feature de origem | Uso na F04 |
|---|---|---|
| `partner_keys` | F01 | Conferência da chave pelo hash (`ux_partner_keys_key_hash`), uma consulta por requisição |
| `events` | F02 | Listagem (via `listOnSaleEventsWithSeats`) e trava na compra (via `purchaseTicket`) |
| `tickets` | F03 | Ingressos `channel = 'api'`, `user_id` nulo (a restrição `ck_tickets_channel_user` já garante que nunca aparecem em "Meus ingressos"); consulta por PK |
| `payments` | F03 | Pagamento de cada compra da API, resolvido pelo worker como os da vitrine |

**Consultas (descritas, sem código):**
- **Chave:** `SELECT 1 FROM partner_keys WHERE key_hash = $1` (F01), no `onRequest`.
- **Listagem:** a consulta única da F03 (`events` à venda com a contagem de pendentes + confirmados por
  subconsulta, índice `ix_tickets_event_status`), sem consulta por evento.
- **Compra:** a transação da F03 (evento `FOR UPDATE` → conta ocupadas → insere ingresso e pagamento).
- **Consulta:** `tickets` pela chave primária.

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (funções puras de `src/partner/**` e `src/lib/**`) e **integration** (app
real por HTTP, Postgres dos gates, worker ligado, `CATRACA_GATEWAY_DELAY_FACTOR=0.05`). Os prazos reais
do gateway (5 s, 30 s, 45 s) e a sobrevivência da chave a `down`/`up` ficam na verificação em tempo de
execução (contrato).

Política de dados: cada teste roda `seed(pool)` para ter a chave `catraca-parceiro-local` (idempotente;
nunca a altera), cria o próprio organizador e os próprios eventos pelos formulários da F02 (nomes com
marcador único), procura só os próprios ingressos (por id, código ou evento) e nunca conta tabelas
inteiras. Esperas pelo worker por consulta repetida com limite de tempo, nunca pausa fixa.

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/partnerValidation.test.ts` | Unit | `src/partner/validation.ts` | cada campo, cada tipo, limites |
| `test/unit/partnerResponses.test.ts` | Unit | `src/partner/responses.ts` | chaves exatas, tipos, mapeamento de recusas |
| `test/unit/datetime.test.ts` | Unit (modificado) | `toIsoWithOffset` | formato, viradas, ida e volta |
| `test/support/partner.ts` | Helper (novo) | suíte `integration` | `partnerRequest(baseUrl, path, { key, json, body, headers, cookie })` (com `X-Api-Key` da seed por padrão) e `createPublishedEvent(baseUrl, organizerCookie, { capacity, price, publish })` |
| `test/integration/partnerAuth.test.ts` | Integration | `onRequest` da chave nas três rotas | `API-AUTH-01`, XF-05 |
| `test/integration/partnerEvents.test.ts` | Integration | `GET /api/partner/events` | `API-EVENTS-01`, XF-06 |
| `test/integration/partnerPurchase.test.ts` | Integration | `POST /api/partner/events/:eventId/purchases` | `API-PURCHASE-01`, XF-07 |
| `test/integration/partnerTickets.test.ts` | Integration | `GET /api/partner/tickets/:ticketId` | `API-TICKETS-01`, XF-08 |
| `test/integration/partnerConcurrency.test.ts` | Integration | compra pela API sob concorrência | `API-CONCURRENCY-01` (R07, AC-F04-08) |
| `test/integration/partnerKey.test.ts` | Integration (sem mudança) | `requirePartnerKey` da F01 | continua passando com a mesma função |

| Test Function | Description | Assertions |
|---|---|---|
| `parsePurchaseBody aceita e-mail e cartão válidos e normaliza o e-mail` | `{" Ana@Example.com ", " 4000000000000001 "}` | `ok`; `buyerEmail` `ana@example.com`; cartão aceito |
| `parsePurchaseBody recusa campo faltando ou nulo` | sem `buyerEmail`, sem `cardNumber`, `null` em cada um | `ok: false` |
| `parsePurchaseBody recusa e-mail mal formado` | `ana`, `ana@`, `a b@c.d`, 255 caracteres, byte de controle, número | `ok: false` |
| `parsePurchaseBody recusa cartão que não é texto de 16 dígitos` | `"123"`, 15, 17, letras, espaço no meio, número `4000000000000001` | `ok: false` |
| `parsePurchaseBody recusa corpo que não é objeto` | `undefined`, `null`, `[]`, `"texto"`, `42` | `ok: false` |
| `parsePurchaseBody ignora campos extras` | corpo válido + `"x": 1` | `ok`, `value` só com os dois campos |
| `toPartnerEvent devolve exatamente id, name, startsAt, priceCents, availableSeats` | `EventWithSeats` com `organizerId`, `capacity`, `occupiedSeats` | chaves exatas; `startsAt` `…-03:00`; inteiros |
| `toPartnerTicket devolve exatamente ticketId, code, eventId, status, checkedIn` | `TicketRecord` completo | chaves exatas; `checkedIn` booleano; sem `buyerEmail` nem `priceCents` |
| `toPurchaseAccepted devolve exatamente ticketId, code e status pending` | `PurchasedTicket` | `{ ticketId, code, status: 'pending' }` |
| `purchaseRefusal mapeia as recusas do serviço` | `not_available`, `sold_out`, `invalid_card` | `404`/`event_not_available`, `409`/`sold_out`, `422`/`invalid_request` |
| `toIsoWithOffset formata no horário de São Paulo com -03:00` | `2026-12-06T00:00:00Z` | `2026-12-05T21:00:00-03:00` |
| `toIsoWithOffset completa com zeros, vira o dia e o ano e descarta milissegundos` | `2027-01-01T02:59:59.999Z` | `2026-12-31T23:59:59-03:00` |
| `toIsoWithOffset volta ao mesmo instante` | `parseStartsAt('2027-01-05T21:00')` | `new Date(toIsoWithOffset(d)).getTime() === d.getTime()` |
| `as três rotas sem X-Api-Key respondem 401 unauthorized em JSON` | GET events, POST purchases (corpo válido), GET ticket existente | `401`, `application/json`, corpo exato; nenhum ingresso criado |
| `chave errada, vazia ou em outra caixa responde 401 nas três rotas` | `chave-errada`, `""`, `CATRACA-PARCEIRO-LOCAL` | `401` e corpo exato |
| `sessão sem chave recebe 401, nunca redirecionamento` | cookie de organizador e de participante | `401`; sem `location` |
| `chave conferida antes do corpo: 401 sem chave, 422 com chave` | JSON mal formado, `cardNumber` `123`, `text/plain` | sem chave `401`; com chave `422` |
| `a chave da seed autentica as três rotas e continua depois de rodar a seed de novo (XF-05)` | `seed(pool)` duas vezes | `200`, `202`, `200`; uma só linha com o hash |
| `listagem é um array com exatamente os cinco campos` | evento publicado `2030-05-20T21:00`, lotação 2, `100,00` | `200`; array; chaves exatas; `startsAt` `2030-05-20T21:00:00-03:00`; `priceCents` 10000; `availableSeats` 2 |
| `rascunho fica fora e, publicado, aparece com o mesmo id, priceCents 10000 e availableSeats 2 (XF-06)` | criado pelo formulário, depois publicado | ausente; depois presente com os valores |
| `evento cancelado fica fora da listagem` | `status = 'cancelled'` no banco | ausente |
| `availableSeats segue a R05: pendente ocupa, esgotado continua listado com 0, recusa libera` | lotação 2; `0003`, `0003`; outro evento com `0002` | 1, 0 (listado); 1 e depois 2 |
| `priceCents acompanha o preço atual` | edição para `150,00` | `15000` |
| `compra válida responde 202 com exatamente ticketId, code e status pending, sem esperar o gateway` | `0003` | `202`; chaves exatas; banco `pending`, `api`, `user_id` nulo, `buyer_email`, `price_cents` |
| `corpo inválido responde 422 invalid_request e não cria ingresso` | cada corpo da lista do contrato, formulário e `text/plain` | `422`, corpo exato; contagem do evento igual |
| `corpo inválido em evento inexistente responde 422, não 404` | `evt_aaaaaaaaaaaaaaaa`, `cardNumber` `123` | `422` |
| `evento inexistente, id mal formado, rascunho ou cancelado responde 404 event_not_available` | quatro casos, corpo válido | `404`, corpo exato; nenhum ingresso |
| `sem vaga responde 409 sold_out sem criar ingresso; o evento continua listado com 0` | lotação 1 ocupada | `409`, corpo exato; 1 ingresso; `availableSeats` 0 |
| `o mesmo buyerEmail compra duas vezes e a compra não aparece em Meus ingressos (AC-F04-09)` | conta de participante com o mesmo e-mail | dois `202` distintos; "Você ainda não tem ingressos." para a conta |
| `vitrine e API dividem as vagas (XF-07)` | lotação 2; vitrine `0001`; API `0004`; API `0001` | `202` pending; `availableSeats` 0; `409` sold_out; vitrine e página com "Ingressos esgotados"; o `0004` ainda `pending` |
| `consulta devolve exatamente os cinco campos para ingresso da API e da vitrine` | um de cada canal | `200`; chaves exatas; valores iguais aos do banco |
| `status e checkedIn refletem o ingresso` | banco: `refunded`/`true`, `cancelled`/`false`; worker: `declined` | valores iguais |
| `ticketId inexistente ou mal formado responde 404 ticket_not_found` | `tkt_aaaaaaaaaaaaaaaa`, `qualquer` | `404`, corpo exato |
| `0004 da API fica pending e depois declined, a vaga volta, e um 0001 seguinte fica confirmed (XF-08)` | continuação do cenário XF-07 | `pending` passado o prazo rápido; `declined`; `availableSeats` 1; `confirmed` |
| `rodada N: 30 compras simultâneas pela API num evento novo de lotação 5 → exatamente 5 202 e 25 409 sold_out` | 5 rodadas, eventos novos | 5 × `202` pending, 25 × `409` corpo exato, nenhum outro status (nem `5xx` nem `429`); 5 ingressos `api` ocupando vaga; `availableSeats` 0 |

**Cross-feature:** `XF-05` (F01 → F04), `XF-06` (F02 → F04), `XF-07` e `XF-08` (F03 → F04) são
cobertos aqui, de ponta a ponta. Os que partem da F04 ficam nos contratos consumidores: `XF-13` (F06) e
`XF-17` (F07).
