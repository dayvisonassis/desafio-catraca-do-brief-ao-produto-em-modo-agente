# Spec — F05. Check-in

## 1. Technical Overview

**What.** O check-in na página de gestão do evento (R04, R10): a seção "Check-in" (campo "Código do
ingresso" e botão "Registrar entrada"), a ação `POST /organizador/eventos/{id}/checkin`, que aplica a
ordem da R10 ao código digitado e, só em "Entrada liberada", grava `checked_in = true` no ingresso, e
um ponto único de montagem da página de gestão (`renderManagementPage`), por onde as seções das
features seguintes (painel da F06, cancelamento da F07) também entram.

**Why.** O check-in é onde as features se encontram: o dono do evento (F02), o status que o gateway
deu ao ingresso (F03) e, depois, o evento cancelado (F07) e o painel que conta os check-ins (F06). A
primeira tentativa do produto quebrou nesses encontros. Por isso esta feature fixa quatro garantias:
- a ordem da R10 numa função pura (`decideCheckin`), testada em todas as combinações; a F07 a herda
  sem mudar (código de evento cancelado responde "Evento cancelado");
- a busca do código restrita ao evento da página: código de outro evento é "Ingresso inválido para
  este evento", mesmo que seja válido lá;
- o registro atômico: o check-in trava a linha do evento (a mesma trava da compra, do gateway e do
  cancelamento) e a do ingresso, e grava com `UPDATE` condicional; duas leituras simultâneas do mesmo
  código liberam no máximo uma entrada;
- o dono conferido no backend, na mesma transação: evento alheio responde "Evento não encontrado" e
  nada é registrado.

**Scope.**

*Included:*
- Regras puras (`src/checkin/rules.ts`): mensagens exatas, normalização do código (`trim` + maiúsculas)
  e a decisão pela ordem da R10.
- Repositório e serviço do check-in, numa transação com a trava do evento do dono.
- Seção "Check-in" na página de gestão, em qualquer estado do evento (rascunho, publicado, cancelado),
  com o resultado em destaque logo abaixo do campo e o campo limpo para o próximo código.
- Rotas `POST /organizador/eventos/{id}/checkin` (registrar) e `GET /organizador/eventos/{id}/checkin`
  (volta à gestão).
- `src/events/management.ts`: montagem única da página de gestão com as seções, usada por toda
  resposta que mostra a gestão.
- Ajuste de um teste da F02 que exige "nenhum formulário" na gestão de evento cancelado: passa a
  exigir nenhum formulário de edição ou de publicação (o de check-in continua, como manda o PRD).
- Teste de concorrência do check-in (leituras simultâneas do mesmo código) na suíte `integration`, que
  roda em `npm run gates`.

*Excluded (outras features):*
- A ação de cancelar e a conversão dos ingressos em cancelados e estornados (F07). Aqui o estado
  `cancelled` do evento (e o `refunded` de um ingresso) é posto direto no banco pelos testes e pela
  avaliação; a F07 verifica a cadeia real (XF-18).
- O painel e o número "Check-ins" (F06, XF-14).
- Rotas e erros da API de parceiros (`src/partner/`, o handler de erro de `/api` em `src/app.ts`) — F04,
  implementada em paralelo. A API não registra check-in; a consulta de ingresso da F04 lê o mesmo
  campo `checked_in` como `checkedIn`.
- Migração: nenhuma (o campo `checked_in` existe desde a F03).
- Janela de horário para o check-in: o brief não cria regra de data; o check-in vale a qualquer hora.

**Input contracts (Consumes):**
- F01: guarda global de `/organizador` (`organizerAreaGuard`: visitante → `303` para `/entrar?next=…`;
  participante → `403` "Acesso restrito a organizadores", sem dados) e `request.user`.
- F02: `lockOwnedEvent(client, id, organizerId)` e `findOwnedEvent(db, id, organizerId)` (dono no SQL;
  id mal formado → `null` sem consultar o banco), `EventRecord.status` (inclusive `cancelled`),
  `managementPage({ …, sections })` com o ponto de extensão `sections`, `EVENT_MESSAGES.notFound`
  ("Evento não encontrado"), `sendPage`, `notFoundPage`, `withTransaction`.
- F03: tabela `tickets` (`code` único e sempre em maiúsculas, `event_id`, `status`, `checked_in`),
  `TICKET_CODE_PATTERN`, `TicketStatus`; nos testes, a rota de compra da vitrine e `purchaseTicket`
  com `channel: 'api'` (o mesmo serviço que a F04 chama).

**Output contracts (Provides):**
- Registro de check-in nos ingressos: `tickets.checked_in = true`, gravado só em "Entrada liberada" e
  nunca desfeito (F06 conta "Check-ins" = confirmados com `checked_in`; a F04 devolve `checkedIn`).
- Verificação de check-in com as mensagens e a ordem da R10, inclusive "Evento cancelado":
  `checkInTicket` (serviço), `decideCheckin` e `CHECKIN_MESSAGES` (F07).
- `renderManagementPage(db, options)`: ponto único de montagem da página de gestão, com as seções na
  ordem check-in (F05) → painel (F06) → cancelamento (F07).

## 2. Architecture Impact

```mermaid
graph TD
    O["Organizador dono"] -->|"POST /organizador/eventos/{id}/checkin"| G["organizerAreaGuard (F01)"]
    G --> CR["src/checkin/routes.ts"]
    CR --> CS["src/checkin/service.ts"]
    CS --> RULES["src/checkin/rules.ts (ordem da R10)"]
    CS -->|"lockOwnedEvent (FOR UPDATE, dono)"| EREPO["src/events/repository.ts (F02)"]
    CS --> CREPO["src/checkin/repository.ts"]
    CREPO -->|"ingresso FOR UPDATE; UPDATE checked_in"| DB[("Postgres: events, tickets")]
    EREPO --> DB
    CR --> MG["src/events/management.ts (renderManagementPage)"]
    ER["src/events/routes.ts (gestão, erros de edição)"] --> MG
    MG --> CP["src/checkin/pages.ts (seção Check-in)"]
    MG --> EP["src/events/pages.ts (managementPage com sections)"]
    NEXT["F06 painel, F07 cancelamento"] -.->|"seções seguintes"| MG
    APP["src/app.ts"] -->|"register"| CR
```

**Componentes afetados:** novos em `src/checkin/` e `src/events/management.ts`; modificados
`src/events/routes.ts` (as respostas que mostram a gestão passam pela montagem única), `src/app.ts` (um
`import` e um `register`) e `test/integration/events.test.ts` (uma asserção). Caminhos completos na
seção 4.

## 3. Technical Decisions

| Decision | Chosen Approach | Alternative Considered | Trade-off |
|---|---|---|---|
| Ordem da R10 | Função pura `decideCheckin(ticket \| null, eventStatus)`: devolve a primeira situação verdadeira — sem ingresso no evento → `invalid`; evento `cancelled` → `cancelled`; `status <> 'confirmed'` → `not_confirmed`; `checkedIn` → `already_used`; senão `admitted`. O serviço só busca o ingresso e grava | Ramificar na rota ou num `CASE` em SQL | Uma função a mais; em troca, a ordem fica num só lugar, testável em todas as combinações sem banco, e a F07 não a reescreve |
| Escopo do código | Busca `WHERE event_id = $1 AND code = $2` (índice único `ux_tickets_code` da F03); código de outro evento não é encontrado e cai em `invalid` | Buscar só pelo código e comparar o evento depois | Nenhum dado do ingresso de outro evento é lido nem travado; "inválido" não distingue "não existe" de "é de outro evento" (a R10 os junta) |
| Normalização | `trim` e `toUpperCase`; valor que não é texto (ex.: campo repetido) vira vazio; código normalizado fora de `TICKET_CODE_PATTERN` (8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) é `invalid` sem consultar o banco | Aceitar espaços no meio; trocar `O` por `0` | Quem digita "K7Q2 M9XA" recebe "inválido"; em troca, byte NUL ou texto enorme nunca chegam ao Postgres (sem `500`) e a regra é a do brief (só `trim` e maiúsculas) |
| Atomicidade do registro | Uma transação: `lockOwnedEvent` (`FOR UPDATE`, filtra o dono) → ingresso `FOR UPDATE` → `decideCheckin` → em `admitted`, `UPDATE tickets SET checked_in = true WHERE id = $1 AND status = 'confirmed' AND NOT checked_in`; 0 linhas → `already_used` | Só o `UPDATE` condicional, sem travas | Check-ins e compras do mesmo evento esperam em fila na trava (milissegundos); em troca, a mesma ordem de travas da compra, do gateway e do cancelamento (evento → ingresso, sem deadlock), um check-in nunca lê um evento que o cancelamento está mudando, e a segunda leitura simultânea vê `checked_in = true` |
| Forma da resposta | O `POST` responde a própria página de gestão (`200`), com o resultado na seção de check-in e o campo vazio; `GET …/checkin` leva de volta à gestão (`303`) | Redirecionar com o resultado na query (`?checkin=…`) | Recarregar a página do resultado reenvia a leitura (o navegador pede confirmação; o efeito seria "Ingresso já utilizado", sem gravar nada); em troca, a mensagem é sempre a resposta de uma leitura real (nenhum endereço a forja), a verificação por `curl` é uma requisição só e o painel da F06 na mesma resposta já conta o check-in |
| Status HTTP | `200` para as cinco mensagens da R10 (a leitura foi processada); `422` para código vazio; `404` "Evento não encontrado" para evento alheio, inexistente ou id mal formado | Um status por mensagem (`409`…) | O resultado se lê no texto, como o organizador o lê; o `404` repete a regra da F02 (a resposta não revela se o id existe) |
| Montagem da gestão | `src/events/management.ts` com `renderManagementPage(db, options)`: monta as seções e chama `managementPage`. Toda resposta que mostra a gestão (GET, erros de campo da edição, recusa de lotação, recusa de evento cancelado e o check-in) passa por ela | Cada rota montar as suas seções | Um arquivo novo e um `import` de `src/checkin/` em `src/events/`; em troca, a seção de check-in nunca some de uma resposta, e F06 e F07 acrescentam a sua seção num só lugar. Recebe `db` porque o painel da F06 lê o banco; na F05 não o usa |
| Evento cancelado | A seção continua com o campo; vale a lista da R10 ("Evento cancelado" para código do evento; "Ingresso inválido para este evento" para os demais) | "Evento cancelado" no lugar do campo (o brief permite) | O PRD escolheu o campo disponível; a ordem da lista fica observável também no evento cancelado |
| Migração | Nenhuma: `checked_in` (F03) basta; `updated_at` do ingresso não muda (ele marca transições de status, e check-in não é status) | `checked_in_at` em `005_checkin.sql` | Sem o instante do check-in; em troca, nenhuma migração disputando número com a F04 (que pode usar a `004`) |

### Assumptions

Decisões tomadas pela **Auto-Accept Policy** (modo batch, sem usuário disponível). Cada uma cita a
linha da política que a produziu; todas ficam para revisão do usuário.

- **A1 — Resposta direta, sem redirecionamento** (linha "Technical decisions with a clear
  recommendation"): o `POST` devolve a página de gestão com o resultado; `GET
  /organizador/eventos/{id}/checkin` existe só para quem chega ao endereço da ação (endereço copiado
  depois de uma leitura, ou o `next` do login): dono → `303` para a gestão; os outros → `404` "Evento
  não encontrado".
- **A2 — Status HTTP** (mesma linha): `200` nas cinco mensagens da R10, `422` no código vazio, `404` no
  evento alheio/inexistente/id mal formado; participante `403` e visitante `303` vêm da guarda da F01.
- **A3 — Formato antes do banco** ("Partial PRD specifications"): código normalizado fora de
  `TICKET_CODE_PATTERN` é "Ingresso inválido para este evento" sem consulta. Um código que não tem o
  formato não existe, então a resposta é a do item 1 da R10, também em evento cancelado.
- **A4 — Valor do campo que não é texto** ("Partial PRD specifications"): `codigo` ausente, repetido
  (lista) ou só com espaços é tratado como vazio → "Informe o código do ingresso".
- **A5 — Sem migração** ("Technical decisions with a clear recommendation"): `005_checkin.sql` fica
  reservado e não é criado; o registro é só `checked_in = true`.
- **A6 — Trava do evento + `FOR UPDATE` do ingresso + `UPDATE` condicional** (mesma linha), na ordem
  evento → ingresso, a mesma da compra, do worker e do cancelamento.
- **A7 — Seção em todos os estados** ("Partial PRD specifications"): rascunho (sem ingressos, todo
  código é inválido), publicado e cancelado (campo disponível, lista da R10).
- **A8 — Montagem única em `src/events/management.ts`** (linha "Multiple conflicting patterns"/extensão
  `sections` da F02): `renderManagementPage(db, options)` recebe as opções de `managementPage` sem
  `sections`, mais `checkin?: CheckinReply` (o resultado a mostrar); F06 e F07 acrescentam as suas
  opções e seções ali, depois da de check-in.
- **A9 — Apresentação do resultado** ("Partial PRD specifications"): `<p class="checkin-result"
  data-outcome="<chave>" role="status"><strong>…</strong></p>` logo depois do campo, antes do botão
  ("em destaque" pelo `<strong>`; sem CSS novo, `src/web/layout.ts` não muda). O campo volta sem
  `value` e, só na resposta de uma leitura, com `autofocus`; o `action` do formulário termina em
  `#check-in`, para o navegador voltar à seção. Classes `notice` e `error` não são usadas, para não
  confundir as verificações da F02 que as procuram.
- **A10 — "Evento cancelado" lido no elemento do resultado** (contrato): a página pode conter outros
  textos que começam com "Evento cancelado" (ex.: "Evento cancelado não pode ser editado" numa recusa
  de edição); testes e verificações leem o texto de `.checkin-result`, não a página inteira.
- **A11 — Estados que a interface da F05 não alcança** ("Contract environment/criteria not
  derivable"): evento `cancelled` e ingresso `refunded` postos direto no banco; ingresso do canal API,
  nos testes, por `purchaseTicket` com `channel: 'api'`, e na avaliação em tempo de execução por `psql`
  (a rota da F04 não existe nesta branch). A cadeia real fica em XF-13 (F06) e XF-18 (F07).
- **A12 — `GATES.md` sem mudança** ("Technical decisions with a clear recommendation"): a linha da
  suíte `unit` já cobre "as regras de domínio sem I/O" das features seguintes (`src/checkin/rules.ts`)
  e o gate `test-integration` roda todo `test/integration/**/*.test.ts`, inclusive o teste de
  concorrência do check-in. Deixar o arquivo como está evita conflito com a F04 na wave paralela; o
  README do fechamento cita o teste.
- **A13 — Teste da F02 ajustado** ("Technical decisions with a clear recommendation"):
  `test/integration/events.test.ts` ("em evento cancelado … sem formulário") troca "nenhum `<form`"
  por "nenhum formulário de edição (`…/editar`) nem de publicação (`…/publicar`)"; as outras asserções
  do teste ficam. O critério `cancelled-locked` do contrato da F02 ("sem 'Salvar alterações' e sem
  'Publicar'") continua valendo.

### Coordenação com a F04 (wave 4, em paralelo, outra branch)

- A F05 não toca `src/partner/`, o handler de erro de `/api` nem o `GATES.md`.
- Em `src/app.ts`, só duas linhas: o `import { checkinRoutes } from './checkin/routes.ts';` (em ordem
  alfabética, logo depois de `./auth/types.ts`) e `await app.register(checkinRoutes);` logo depois de
  `await app.register(eventRoutes);`. A F04 registra as suas rotas noutra linha; um conflito, se
  houver, se resolve mantendo as duas.
- Migração: nenhuma (se um dia precisar, `005_checkin.sql`; a F04 usa `004`).

## 4. Component Overview

**Backend (`src/`):**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `src/checkin/rules.ts` | New | Regras puras do check-in (R10) | `CheckinOutcome` (`'invalid' \| 'cancelled' \| 'not_confirmed' \| 'already_used' \| 'admitted'`), `CheckinReply` (`CheckinOutcome \| 'empty'`), `CHECKIN_MESSAGES` (textos da seção 5), `normalizeTicketCode(raw: unknown)` → texto em maiúsculas sem espaços nas pontas (não texto → `''`), `decideCheckin(ticket: { status, checkedIn } \| null, eventStatus)` → `CheckinOutcome` |
| `src/checkin/repository.ts` | New | SQL do check-in | `lockEventTicketByCode(client, eventId, code)` → `{ id, status, checkedIn }` ou `null` (`FOR UPDATE`); `markCheckedIn(client, ticketId)` → `true` se gravou (`UPDATE` condicional da seção 6) |
| `src/checkin/service.ts` | New | Serviço do check-in | `checkInTicket(pool, { organizerId, eventId, code })` → `{ ok: false, reason: 'not_found' }` ou `{ ok: true, event, reply: CheckinReply }`; transação da seção 6 |
| `src/checkin/pages.ts` | New | HTML da seção | `CHECKIN_LABELS` ("Check-in", "Código do ingresso", "Registrar entrada"); `checkinSection(event, reply?)` → `SafeHtml` (seção 5) |
| `src/checkin/routes.ts` | New | Rotas | `checkinRoutes(app)`: `POST /organizador/eventos/:id/checkin` e `GET /organizador/eventos/:id/checkin` (seção 5); usa `renderManagementPage` e a página "Evento não encontrado" da F02 |
| `src/events/management.ts` | New | Montagem única da gestão | `renderManagementPage(db, options)` → `Promise<string>`: `options` = as de `managementPage` sem `sections`, mais `checkin?: CheckinReply`; monta `sections = [checkinSection(event, checkin)]` e chama `managementPage`. F06 e F07 acrescentam as suas seções aqui, nessa ordem |
| `src/events/routes.ts` | Modified | Gestão | as quatro respostas que hoje chamam `managementPage` direto (GET da gestão, erros de campo da edição, recusa de lotação, recusa de evento cancelado) passam a chamar `renderManagementPage(app.db, …)`; nenhuma regra muda |
| `src/app.ts` | Modified | Montagem | `import { checkinRoutes }` e `await app.register(checkinRoutes)` depois de `eventRoutes` (a guarda global de `/organizador` já cobre as rotas novas) |

**Testes existentes:**

| File Path | New/Modified | Purpose | Key Responsibilities |
|---|---|---|---|
| `test/integration/events.test.ts` | Modified | Teste da F02 | no teste "em evento cancelado mostra … sem formulário", trocar a asserção "nenhum formulário" por "nenhum formulário de edição nem de publicação" (A13) |

**Database:**

| Migration File | Tables Affected | Operation | Notes |
|---|---|---|---|
| — | `tickets` (só `UPDATE` de `checked_in`) | Nenhuma | Sem migração (A5) |

## 5. API Contracts

Rotas HTML da área de organizador, no padrão das features anteriores (formulário
`application/x-www-form-urlencoded`). A guarda global da F01 roda antes do roteamento; o dono é
conferido no serviço, dentro da transação.

**Textos fixos da interface:**

| Onde | Texto |
|---|---|
| Seção da página de gestão | título "Check-in", rótulo "Código do ingresso", botão "Registrar entrada" |
| R10, item 1 (`invalid`) | "Ingresso inválido para este evento" |
| R10, item 2 (`cancelled`) | "Evento cancelado" |
| R10, item 3 (`not_confirmed`) | "Ingresso não confirmado" |
| R10, item 4 (`already_used`) | "Ingresso já utilizado" |
| R10, item 5 (`admitted`) | "Entrada liberada" |
| Código vazio (`empty`) | "Informe o código do ingresso" |
| Evento alheio, inexistente, id mal formado | "Evento não encontrado" (F02) |

### Endpoint: Registrar entrada
- **Method:** POST · **Path:** `/organizador/eventos/{id}/checkin` · **Authentication:** sessão de
  organizador (guarda da F01) e dono do evento (serviço)

**Request:**

| Field | Type | Required | Validation | Description |
|---|---|---|---|---|
| `codigo` | string | Yes | `trim` + maiúsculas; vazio → `empty`; fora de `^[A-HJ-NP-Z2-9]{8}$` → `invalid` sem consultar o banco | Código do ingresso |

**Request Example:** `codigo=%20%20k7q2m9xa%20` (reconhecido como `K7Q2M9XA`)

**Response (200 nas cinco mensagens da R10; 422 no código vazio):** a página de gestão completa
(`renderManagementPage`), com a seção de check-in assim:

```html
<section class="checkin" id="check-in">
<h2>Check-in</h2>
<form method="post" action="/organizador/eventos/evt_k3m9q2x7ab4cd5ef/checkin#check-in" class="stack" novalidate>
<label>Código do ingresso <input name="codigo" autocomplete="off" autocapitalize="characters" spellcheck="false" autofocus></label>
<p class="checkin-result" data-outcome="admitted" role="status"><strong>Entrada liberada</strong></p>
<button type="submit">Registrar entrada</button>
</form>
</section>
```

No `GET` da gestão a seção é a mesma, sem o parágrafo do resultado e sem `autofocus`. O campo nunca
traz `value` (fica limpo depois de cada leitura).

| Situação (primeira verdadeira, nesta ordem) | `data-outcome` | Mensagem | HTTP | Efeito |
|---|---|---|---|---|
| código vazio depois do `trim` (ou campo que não é texto) | `empty` | "Informe o código do ingresso" | 422 | nada |
| sem ingresso com esse código **neste** evento (inexistente, de outro evento ou fora do formato) | `invalid` | "Ingresso inválido para este evento" | 200 | nada |
| evento `cancelled` | `cancelled` | "Evento cancelado" | 200 | nada |
| ingresso não `confirmed` (`pending`, `declined`, `cancelled`, `refunded`) | `not_confirmed` | "Ingresso não confirmado" | 200 | nada |
| ingresso com `checked_in = true` | `already_used` | "Ingresso já utilizado" | 200 | nada |
| nenhuma das anteriores | `admitted` | "Entrada liberada" | 200 | `checked_in = true` |

Vale para ingressos de qualquer canal (`web` ou `api`): a busca não filtra o canal.

**Errors:**

| Caso | HTTP Status | Response |
|---|---|---|
| visitante | 303 | `Location: /entrar?next=%2Forganizador%2Feventos%2F<id>%2Fcheckin` (guarda da F01; depois do login, o `GET` abaixo leva à gestão) |
| participante | 403 | "Acesso restrito a organizadores", sem dados do evento (guarda da F01) |
| evento de outro organizador, inexistente ou id mal formado | 404 | "Evento não encontrado" (`notFoundPage`, como na F02), sem nome, números nem mensagem de check-in; nada é registrado, qualquer que seja o código |
| falha inesperada do banco | 500 | página de erro genérica (handler global); a transação é desfeita e nada é registrado |

### Endpoint: Voltar à gestão
- **Method:** GET · **Path:** `/organizador/eventos/{id}/checkin` · **Authentication:** sessão de
  organizador (guarda da F01)

**Response:** dono → `303` `Location: /organizador/eventos/{id}`; evento alheio, inexistente ou id mal
formado → `404` "Evento não encontrado" (`findOwnedEvent`). Participante `403` e visitante `303` para o
login, pela guarda.

### Serviço: `checkInTicket` (Provides para F06 e F07)

| Entrada | Tipo | Observação |
|---|---|---|
| `organizerId` | string | `request.user.id` (guarda já garantiu o papel) |
| `eventId` | string | id da URL (`lockOwnedEvent` confere o formato e o dono) |
| `code` | unknown | como veio do formulário; normalizado aqui |

**Resultado:** `{ ok: false, reason: 'not_found' }` ou `{ ok: true, event: EventRecord, reply:
CheckinReply }`. Só `reply = 'admitted'` grava algo.

### Montagem: `renderManagementPage(db, options)`

`options` = `{ user, event, values?, errors?, notice?, error?, checkin? }`. Devolve o HTML da gestão com
`sections = [checkinSection(event, checkin)]`. A F06 acrescenta o painel (que lê o banco por `db`) e a
F07 a seção de cancelamento, nesta ordem, sem mudar os chamadores.

## 6. Data Model

**Sem mudança de esquema** (A5). Colunas e índices usados, todos da F03:

**Table: `tickets` (F03)**

| Column | Type | Uso na F05 |
|---|---|---|
| `id` | `text` | alvo do `UPDATE` |
| `code` | `char(8)` | busca (sempre em maiúsculas; `ck_tickets_code`) |
| `event_id` | `text` | restringe a busca ao evento da página |
| `status` | `varchar(20)` | itens 3 e 5 da R10 (`confirmed` libera) |
| `checked_in` | `boolean` | item 4 da R10; gravado `true` em "Entrada liberada" |

**Indexes:**

| Index Name | Columns | Type | Purpose |
|---|---|---|---|
| `ux_tickets_code` (F03) | `code` | unique btree | busca do código; o filtro `event_id` vem depois, na mesma linha |

**Transação do check-in (descrita, sem código):**
1. `BEGIN`.
2. `lockOwnedEvent(client, eventId, organizerId)` — `SELECT … FROM events WHERE id = $1 AND
   organizer_id = $2 FOR UPDATE` (id mal formado → `null` sem consulta). `null` → `not_found`
   (`ROLLBACK`/fim, nada gravado).
3. `normalizeTicketCode(code)`; vazio → `empty`.
4. Fora de `TICKET_CODE_PATTERN` → ingresso `null`; senão `SELECT id, status, checked_in FROM tickets
   WHERE event_id = $1 AND code = $2 FOR UPDATE`.
5. `decideCheckin(ingresso, event.status)`.
6. Só em `admitted`: `UPDATE tickets SET checked_in = true WHERE id = $1 AND status = 'confirmed' AND
   checked_in = false`; 0 linhas → `already_used` (defesa: sob as travas não acontece).
7. `COMMIT`.

**Ordem de travas:** evento → ingresso, a mesma da compra (evento), do worker do gateway (evento →
pagamento → ingresso) e do cancelamento da F07 (evento → ingressos). Duas leituras simultâneas do
mesmo código entram na trava do evento uma de cada vez; a segunda lê `checked_in = true` e responde
"Ingresso já utilizado". Uma leitura que chega durante o cancelamento espera o `COMMIT` dele e responde
"Evento cancelado".

## 7. Testing Strategy

Suítes do `GATES.md`: **unit** (regras puras de `src/checkin/rules.ts`) e **integration** (app real por
HTTP, Postgres dos gates, worker de pagamentos ligado, `CATRACA_GATEWAY_DELAY_FACTOR=0.05` definido
pelo comando do gate). Sem suíte e2e: o navegador é verificação em tempo de execução (contrato).

Política de dados: cada teste cria as próprias contas (`createUser`, organizador e participante), os
próprios eventos pelos formulários da F02 e as compras pela rota da vitrine (ou `purchaseTicket` com
`channel: 'api'`); lê só os próprios ingressos (por código ou id). Estados que a F05 não alcança
(`events.status = 'cancelled'`, `tickets.status = 'refunded'`/`'cancelled'`) são postos no banco.
Esperas pelo worker (confirmado, recusado) por consulta repetida com limite de tempo, nunca pausa fixa.
As asserções de mensagem leem o texto de `.checkin-result` (A10).

| Test File | Test Type | Target | Coverage Goal |
|---|---|---|---|
| `test/unit/checkinRules.test.ts` | Unit | `src/checkin/rules.ts` | todas as combinações da R10, normalização, textos exatos |
| `test/integration/checkin.test.ts` | Integration | `POST`/`GET /organizador/eventos/:id/checkin`, seção na gestão | `CHECKIN-01` inteiro e XF-10 |
| `test/integration/checkinIsolation.test.ts` | Integration | rotas do check-in com outra sessão | `CHECKIN-ISOLATION-01` (XF-09) |
| `test/integration/checkinConcurrency.test.ts` | Integration | serviço do check-in sob leituras simultâneas | `CHECKIN-CONCURRENCY-01` |
| `test/integration/events.test.ts` | Integration (modificado) | gestão de evento cancelado (F02) | A13: sem formulário de edição nem de publicação |

**`test/unit/checkinRules.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `CHECKIN_MESSAGES traz os textos exatos da R10 e o do código vazio` | as seis chaves | igualdade exata com a tabela da seção 5 |
| `normalizeTicketCode tira os espaços das pontas e passa para maiúsculas` | `'  k7q2m9xa  '`, `'\tK7Q2m9xa\n'` | `'K7Q2M9XA'` |
| `normalizeTicketCode devolve vazio para só espaços e para valor que não é texto` | `'   '`, `undefined`, `['A']`, `123` | `''` |
| `decideCheckin segue a ordem da R10 em todas as combinações` | ingresso ∈ {`null`, `pending`, `confirmed`, `declined`, `cancelled`, `refunded`} × `checkedIn` ∈ {`false`, `true`} × evento ∈ {`draft`, `published`, `cancelled`} | `null` → `invalid`; senão evento `cancelled` → `cancelled`; senão não `confirmed` → `not_confirmed`; senão `checkedIn` → `already_used`; senão `admitted` |
| `código inexistente vem antes de evento cancelado` | `null`, `cancelled` | `invalid` |
| `evento cancelado vem antes de ingresso não confirmado e de ingresso já utilizado` | `pending`/`cancelled`; `confirmed`+`checkedIn`/`cancelled`; `refunded`/`cancelled` | `cancelled` nos três |
| `não confirmado vem antes de já utilizado` | `refunded` com `checkedIn`, evento publicado | `not_confirmed` |
| `confirmado sem check-in em evento publicado libera a entrada` | `confirmed`, `false`, `published` | `admitted` |

**`test/integration/checkin.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `a gestão do dono tem a seção Check-in com o campo e o botão, em rascunho, publicado e cancelado` | três eventos (cancelado pelo banco) | `200`; `<h2>Check-in</h2>`, `name="codigo"`, "Código do ingresso", "Registrar entrada", `action="/organizador/eventos/<id>/checkin` nos três; sem `.checkin-result` no GET; seção depois da seção do evento |
| `GET …/checkin leva o dono à gestão e responde 404 para evento alheio ou id mal formado` | dono; outro organizador; `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | `303` `Location: /organizador/eventos/<id>`; `404` "Evento não encontrado" |
| `ingresso confirmado sem check-in resulta em Entrada liberada e o campo volta limpo (AC-F05-01)` | compra `4000000000000001`, espera `confirmed` | `200`; `.checkin-result` = "Entrada liberada" com `data-outcome="admitted"`; `<input name="codigo"` sem `value`; banco `checked_in = true` |
| `o mesmo código de novo resulta em Ingresso já utilizado (AC-F05-02)` | segunda leitura | `200`; "Ingresso já utilizado"; banco continua `true` |
| `ingresso pendente e ingresso recusado resultam em Ingresso não confirmado (AC-F05-03)` | `4000000000000003` (pendente), `4000000000000002` (espera `declined`) | "Ingresso não confirmado" nos dois; `checked_in = false` nos dois; o pendente ainda `pending` no banco na hora da leitura |
| `ZZZZZZZZ e códigos fora do formato resultam em Ingresso inválido para este evento, nunca 500 (AC-F05-04)` | `ZZZZZZZZ`, `ABC`, 9 caracteres, `OOOOOOOO`, `IIIIIIII`, com byte NUL, 10.000 caracteres | `200` e "Ingresso inválido para este evento" em todos |
| `código confirmado de outro evento é inválido e não registra check-in em nenhum evento (AC-F05-05)` | outro evento do mesmo dono e evento de outro organizador, ingressos `confirmed` | "Ingresso inválido para este evento"; `checked_in = false` nos dois; depois, no evento certo, "Entrada liberada" |
| `código com espaços nas pontas e em minúsculas é reconhecido (AC-F05-07)` | `'  <código em minúsculas>  '` | "Entrada liberada"; `checked_in = true` |
| `código vazio ou só com espaços responde Informe o código do ingresso e nada é registrado` | `''`, `'   '`, campo ausente, campo repetido | `422`; `.checkin-result` = "Informe o código do ingresso"; nenhum `checked_in` do evento muda |
| `ingresso vendido pelo canal API e confirmado resulta em Entrada liberada` | `purchaseTicket(pool, { channel: 'api', userId: null, buyerEmail, cardNumber: '4000000000000001' })`, espera `confirmed` | "Entrada liberada"; `checked_in = true` |
| `em evento cancelado vale a ordem da R10: Evento cancelado antes de não confirmado e de já utilizado (AC-F05-06)` | evento com confirmado com check-in, confirmado sem check-in, pendente, recusado; depois `cancelled` no banco; um ingresso posto `refunded` | "Evento cancelado" para os cinco; `ZZZZZZZZ` e código de outro evento → "Ingresso inválido para este evento"; nenhum `checked_in` muda; a gestão ainda mostra o campo e "Registrar entrada" |
| `XF-10 (F03 → F05): ingressos comprados na vitrine chegam ao check-in com o status do pagamento` | participante compra pela rota da vitrine `0001`, `0003`, `0002` no evento E e `0001` no evento F; espera `0001` confirmado e `0002` recusado com `0003` ainda pendente | E: `0001` → "Entrada liberada"; `0003` → "Ingresso não confirmado"; `0002` → "Ingresso não confirmado"; código de F → "Ingresso inválido para este evento"; só o `0001` de E com `checked_in = true` |

**`test/integration/checkinIsolation.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `outro organizador não vê a seção nem dados na gestão do evento alheio (XF-09)` | B abre a gestão de A e `GET …/checkin` de A | `404` nos dois; "Evento não encontrado"; sem "Check-in", "Registrar entrada", nome nem id do evento |
| `outro organizador que envia o check-in de evento alheio recebe 404 e nada é registrado (XF-09)` | B envia o código confirmado de A, `ZZZZZZZZ` e vazio | `404` "Evento não encontrado" nos três; sem `.checkin-result` nem o nome; `checked_in = false`; depois A lê o mesmo código → "Entrada liberada" |
| `participante recebe 403 e visitante vai ao login no check-in, e nada é registrado (XF-09)` | `POST` e `GET` de `…/checkin` e `GET` da gestão com participante e sem cookie | participante `403` "Acesso restrito a organizadores" sem dados; visitante `303` para `/entrar?next=%2Forganizador%2Feventos%2F<id>%2Fcheckin` (ou da gestão); `checked_in = false` |

**`test/integration/checkinConcurrency.test.ts`:**

| Test Function | Description | Assertions |
|---|---|---|
| `duas leituras simultâneas do mesmo código liberam uma só entrada, em vários ingressos` | 5 ingressos confirmados (eventos novos), 2 `POST` em paralelo por ingresso | em cada um: todos `200`; exatamente 1 "Entrada liberada" e 1 "Ingresso já utilizado"; `checked_in = true` |
| `dez leituras simultâneas do mesmo código liberam uma só entrada` | 3 ingressos confirmados, 10 `POST` em paralelo cada | em cada um: 1 "Entrada liberada", 9 "Ingresso já utilizado", nenhuma outra resposta, nenhum `5xx` |

**Cross-feature:** `XF-09` (F02 → F05) e `XF-10` (F03 → F05) são cobertos aqui. Os que partem da F05
ficam nos contratos consumidores: `XF-14` (F06, painel com "Check-ins 1") e `XF-18` (F07, "Evento
cancelado" depois do cancelamento real).
