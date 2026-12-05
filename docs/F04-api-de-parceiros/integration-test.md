# Checklist de testes de integração — F04 API de parceiros

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`),
contra `spec.md` e `contract.md` desta pasta.

**Despacho 1 (estágio 2, 2026-12-05):** as três rotas de `src/partner/routes.ts` — `GET
/api/partner/events`, `POST /api/partner/events/:eventId/purchases` e `GET /api/partner/tickets/:ticketId`
— com o hook `onRequest` da chave (F01), o serviço único de compra e o worker de pagamentos (F03).
Superfícies `API-AUTH-01` (`api-auth-missing-or-wrong-key`, `api-auth-before-body`, a parte de
`api-auth-seed-key` que a suíte alcança; XF-05), `API-EVENTS-01` (`api-events-shape`,
`api-events-visibility`, `api-events-seats`; XF-06), `API-PURCHASE-01` (`api-purchase-accepted`,
`api-purchase-invalid-body`, `api-purchase-not-available`, `api-purchase-sold-out`,
`api-purchase-same-buyer`, `api-purchase-xf07`; XF-07) e `API-TICKETS-01` (`api-ticket-shape`,
`api-ticket-reflects-db`, `api-ticket-not-found`, `api-ticket-xf08`; XF-08). Arquivos:
`test/integration/partnerAuth.test.ts`, `partnerEvents.test.ts`, `partnerPurchase.test.ts` e
`partnerTickets.test.ts`. A prova da R07 pela API (`partnerConcurrency.test.ts`) é do estágio 3.

**Despacho 2 (estágio 3, 2026-12-05):** a compra pela API sob concorrência — superfície
`API-CONCURRENCY-01`, critério `api-r07-concurrency-test` (AC-F04-08, R07). Arquivo:
`test/integration/partnerConcurrency.test.ts`. As linhas do despacho 1 ficaram como estavam.

**Despacho 3 (correção, 2026-12-05):** escrita dirigida pela entrada `kind: test` de
`avaliacoes/2026-12-05T2059Z-caa337d.json` (sem `testFile`, `targetFile` `src/partner/routes.ts`):
cobertura que faltava no critério `api-purchase-not-available` — o `Content-Type: application/json;
charset=utf-8` que o "corpo exato" do contrato inclui, nas quatro respostas `404`
`{"error":"event_not_available"}`. Só o teste desse critério em `partnerPurchase.test.ts` ganhou a
asserção do tipo; os outros ficaram como estavam.

## 1. Tests

### `partnerAuth.test.ts` — `X-Api-Key` nas três rotas (lote 1)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| as três rotas sem X-Api-Key respondem 401 {"error":"unauthorized"} em JSON e não criam ingresso | `api-auth-missing-or-wrong-key` (a) / AC-F04-01 | `GET /api/partner/events`, `POST …/purchases` com corpo válido, `GET /api/partner/tickets/<id existente>`, sem o cabeçalho | `401`, `application/json; charset=utf-8`, corpo `{"error":"unauthorized"}`, sem `Location`, nas três; ingressos do evento iguais aos de antes |
| chave errada, vazia, em outra caixa ou com SQL responde 401 nas três rotas | `api-auth-missing-or-wrong-key` (b, c, d) + entrada hostil | `chave-errada`, `""`, `CATRACA-PARCEIRO-LOCAL`, `' OR '1'='1` | `401` e o mesmo corpo nos 12 casos; nenhum ingresso novo |
| sessão de organizador ou de participante sem chave recebe 401, nunca redirecionamento ao login | `api-auth-missing-or-wrong-key` (e, f) | cookie de sessão de organizador e de participante, sem chave | `401`, corpo exato, sem `Location`, nos 6 casos; nenhum ingresso novo |
| a chave é conferida antes do corpo: corpo ilegível sem chave dá 401 e, com a chave, 422 | `api-auth-before-body` / AC-F04-04 | JSON mal formado `{"buyerEmail":`, `{"cardNumber":"123"}`, `text/plain` `x` | sem chave: `401` `{"error":"unauthorized"}`; com a chave: `422` `{"error":"invalid_request"}` |
| a chave da seed autentica as três rotas e continua valendo depois de rodar a seed de novo (XF-05) | `api-auth-seed-key` (parte da suíte) / XF-05 | `seed(pool)` duas vezes; as três rotas com `catraca-parceiro-local`; `outra-chave` | `200`, `202`, `200`; uma linha em `partner_keys` com o SHA-256 da chave; `outra-chave` → `401` `{"error":"unauthorized"}` |

### `partnerEvents.test.ts` — `GET /api/partner/events` (lote 2)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| responde 200 em JSON com um array de objetos com exatamente id, name, startsAt, priceCents e availableSeats | `api-events-shape` / AC-F04-02 | evento publicado, início `2030-05-20T21:00`, lotação 2, preço `100,00` | `200`, `application/json; charset=utf-8`, array no topo; todo item com as chaves `availableSeats,id,name,priceCents,startsAt`; o do teste `{"id","name":<nome criado>,"startsAt":"2030-05-20T21:00:00-03:00","priceCents":10000,"availableSeats":2}` |
| rascunho criado na interface fica fora e, publicado, aparece com o mesmo id, priceCents 10000 e availableSeats 2 (XF-06) | `api-events-visibility` / XF-06 | evento criado pelo formulário sem publicar; depois "Publicar" | ausente; publicação `303`; presente com o mesmo id, `10000` e `2` |
| evento cancelado sai da listagem | `api-events-visibility` (cancelado) / R02 | evento publicado; `status = 'cancelled'` no banco | presente antes, ausente depois |
| availableSeats segue a R05: o pendente ocupa vaga e o esgotado continua listado com 0 | `api-events-seats` / R05, R07 | lotação 2; duas compras pela API com `…0003` | `availableSeats` 1 e depois 0, com o evento ainda listado |
| a recusa do gateway libera a vaga: availableSeats vai de 1 a 2 | `api-events-seats` (recusa) / R08 | lotação 2; compra pela API com `…0002` | `1` logo depois; `2` depois que o worker recusa |
| priceCents acompanha o preço atual depois da edição para 150,00 | `api-events-seats` (preço) / R03 | evento a `100,00`; edição na gestão para `150,00` | edição `303`; `priceCents` `15000` |

### `partnerPurchase.test.ts` — `POST /api/partner/events/:eventId/purchases` (lote 3)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| compra válida responde 202 com exatamente ticketId, code e status pending, sem esperar o gateway | `api-purchase-accepted` / AC-F04-03 | evento a `100,00`; e-mail único; `…0003` | `202`, `application/json; charset=utf-8`, chaves `code,status,ticketId`, `status` `pending`, `ticketId` `tkt_…`, `code` de 8 caracteres do alfabeto; no banco: o mesmo código e evento, `pending`, `api`, `user_id` nulo, o e-mail enviado, `price_cents` 10000 |
| buyerEmail com espaços e maiúsculas é guardado aparado e em minúsculas, e do cartão com espaços nas pontas só o final fica guardado | premissas 2 e 3 da spec | `  Comprador.<hex>@Example.COM `, ` 4000000000000003  ` | `202`; `buyer_email` `comprador.<hex>@example.com`, `card_last4` `0003` |
| corpo inválido responde 422 {"error":"invalid_request"} e não cria ingresso | `api-purchase-invalid-body` / AC-F04-04 | os corpos da lista do contrato (sem cada campo, e-mail `ana`, cartão `123`, cartão número, `buyerEmail` nulo, `{}`, `[]`, mal formado, sem corpo), e-mail de 255 caracteres, `__proto__`, formulário e `text/plain` | `422`, `application/json; charset=utf-8`, `{"error":"invalid_request"}` nos 14; nenhum ingresso no evento |
| corpo inválido para evento inexistente responde 422, não 404 | `api-purchase-invalid-body` (ordem) | `evt_aaaaaaaaaaaaaaaa`, cartão `123` | `422` `{"error":"invalid_request"}` |
| evento inexistente, id mal formado, rascunho ou cancelado responde 404 {"error":"event_not_available"} sem criar ingresso | `api-purchase-not-available` / AC-F04-05 | `evt_aaaaaaaaaaaaaaaa`, `qualquer`, rascunho, publicado posto `cancelled`; corpo válido | `404`, `application/json; charset=utf-8`, `{"error":"event_not_available"}` nos quatro (o tipo desde o despacho 3); 0 ingressos no rascunho e no cancelado |
| sem vaga responde 409 {"error":"sold_out"} sem criar ingresso, o evento continua listado com 0 e corpo inválido ainda dá 422 | `api-purchase-sold-out` / AC-F04-06 | lotação 1 ocupada por `…0003`; `…0001`; depois cartão `123` | `409`, `application/json; charset=utf-8`, `{"error":"sold_out"}`; 1 ingresso; `availableSeats` 0; `422` `{"error":"invalid_request"}` |
| o mesmo buyerEmail compra duas vezes e a compra pela API não aparece em Meus ingressos de nenhuma conta (AC-F04-09) | `api-purchase-same-buyer` / AC-F04-09 | conta criada em `/cadastro` com o e-mail X; duas compras com X | dois `202` com `ticketId` e `code` diferentes; "Meus ingressos" da conta X `200` com "Você ainda não tem ingressos." e sem os códigos; outro participante sem os códigos; 2 ingressos `api`, `user_id` nulo, com X |
| vitrine e API dividem as vagas: com 1 vaga ocupada pela vitrine, 0004 pela API fica pendente, esgota o evento e o 0001 seguinte recebe 409 (XF-07) | `api-purchase-xf07` / XF-07 | lotação 2; vitrine `…0001`; API `…0004`; API `…0001` | `202` `pending`; `availableSeats` 0; `409` `{"error":"sold_out"}`; item da vitrine com `<span class="sold-out">Ingressos esgotados</span>`; página do evento `200` com `<p class="sold-out">Ingressos esgotados</p>` e sem o formulário de compra; a consulta do `…0004` ainda `pending` |
| e-mail com SQL e marcação é guardado como texto, sem executar nada | entrada hostil | `x');delete-from-tickets;--<b><hex></b>@example.com` | `202`; `buyer_email` igual ao texto enviado; 1 ingresso no evento |

### `partnerTickets.test.ts` — `GET /api/partner/tickets/:ticketId` (lote 4)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| responde 200 em JSON com exatamente ticketId, code, eventId, status e checkedIn para ingresso da API | `api-ticket-shape` / AC-F04-07 | compra pela API com `…0003` | `200`, `application/json; charset=utf-8`, corpo `{"ticketId":<da compra>,"code":<da compra>,"eventId":<do evento>,"status":<o do banco>,"checkedIn":false}` |
| responde com os mesmos cinco campos para ingresso comprado na vitrine | `api-ticket-shape` (vitrine) / AC-F04-07 | compra na vitrine com `…0003`; id e código lidos do banco | `200`, o mesmo formato, com o status do banco |
| status e checkedIn refletem o ingresso: refunded com check-in e cancelled sem check-in | `api-ticket-reflects-db` / R09 | `refunded`/`true` e depois `cancelled`/`false` postos no banco | `200` com `refunded`/`true`; `200` com `cancelled`/`false` |
| a recusa do gateway aparece na consulta como declined | `api-ticket-reflects-db` (recusa) / R08 | compra pela API com `…0002` | `declined` depois que o worker responde |
| ticketId inexistente, mal formado ou com SQL responde 404 {"error":"ticket_not_found"} | `api-ticket-not-found` / AC-F04-07 + entrada hostil | `tkt_aaaaaaaaaaaaaaaa`, `qualquer`, `tkt_' OR '1'='1` | `404`, `application/json; charset=utf-8`, `{"error":"ticket_not_found"}` nos três |
| 0004 da API fica pendente depois do prazo rápido e vira declined, a vaga volta e um 0001 seguinte fica confirmed (XF-08) | `api-ticket-xf08` / XF-08 | lotação 2; vitrine `…0001`; API `…0004`; depois API `…0001` | vitrine `confirmed` com o `…0004` ainda `pending`; `…0004` `declined`; `availableSeats` 1; o `…0001` seguinte `confirmed` |

### `partnerConcurrency.test.ts` — `POST /api/partner/events/:eventId/purchases` sob concorrência (despacho 2, lote 5)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| rodada 1: 30 compras simultâneas pela API num evento novo de lotação 5 → exatamente 5 202 pending e 25 409 sold_out | `api-r07-concurrency-test` / AC-F04-08, R07 | evento novo publicado de lotação 5 e preço `10,00`; 30 `POST` em paralelo (`Promise.all`) com `X-Api-Key`, `carga<n>@example.com` e `4000000000000001` | exatamente 5 × `202` com `"status":"pending"`, 25 × `409` com `{"error":"sold_out"}`, nenhuma outra resposta (nem `5xx` nem `429`); no banco, 5 ingressos do evento, todos `api` e ocupando vaga (`pending`/`confirmed`); na listagem, `availableSeats` 0 |
| rodada 2 … rodada 5 (mesmo título) | o mesmo, repetido em eventos novos (≥ 3 exigidos; 5 rodadas) | idem, um evento novo por rodada | idem |

## 2. Query growth

O perfil do projeto não declara contador de consultas (`GATES.md`, "Contador de consultas"):
nenhum teste de crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript executado direto pelo
  Node 24, `node:test` + `node:assert/strict`).
- Perfil tirado do `GATES.md` (suíte `integration`, `npm run gates -- test-integration <arquivo>`,
  helpers `startTestApp`, `createUser`, `loginCookie`, `uniqueEmail`, `request`, `sessionCookieFrom` e,
  da F04, `partnerRequest`/`createPublishedEvent` de `test/support/partner.ts`, criado pelo implementador
  como a spec manda — seção 7 — e declarado na tabela do harness do `GATES.md`; o gate define
  `CATRACA_GATEWAY_DELAY_FACTOR=0.05`). Sem regras de teste escritas; segui as convenções dos testes da
  F01 a F03 (títulos e comentários em pt-BR, identificadores em inglês).
- **Chave da seed:** cada arquivo roda `seed(pool)` no `before`, como o `partnerKey.test.ts` da F01 (a
  política de dados permite quando o próprio teste a roda; a seed é idempotente e nenhum teste muda a
  chave nem as contas).
- **Limpeza (regra D7):** o banco dos gates é descartável (`tmpfs`, `down -v` ao fim de cada execução) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste": nenhum teste remove o que criou.
  Cada teste cria os próprios eventos (nome `Parceiro <hex>`) e lê só os ingressos deles; na listagem,
  que mostra eventos de outros testes, procura só os seus (V4). Nas rodadas vermelhas, a prova de
  limpeza é que nenhum container do projeto compose daquela execução (`catraca-f04-gates-<pid>`) ficou
  em `docker ps -a`.
- **Helpers no próprio arquivo** (`list`, `listed`, `mustBuy`, `mustBuyInShowcase`, `consult`,
  `waitUntil`, `ticketCount`, `availableSeatsOf`, `showcaseItem`, `callAllRoutes`, `summary`): sem
  `assert` (lançam `Error` no que é preparo), para que a inversão das rodadas vermelhas não os alcance.
- **Esperas pelo worker:** consulta repetida a cada 25 ms com limite de 10 s (`waitUntil`), nunca uma
  pausa fixa. Com o fator 0,05 (rápido 100–200 ms; lento 1,5–2 s), "o `…0004` ainda pendente" é lido
  depois que o `…0001` da vitrine do mesmo evento já confirmou (o prazo rápido passou) — a mesma ordem
  de XF-08, provada sem relógio fixo.
- **"Sem esperar o gateway":** a compra com `…0003` (lento, 1,5 s com o fator) é lida no banco logo
  depois da resposta, ainda `pending`; o `time_total` abaixo de 1 s com os tempos do brief é
  `runtime-only` (contrato, Test-suite hint).
- **Entrada hostil:** a chave com SQL (`' OR '1'='1`), o `ticketId` com SQL e o e-mail com SQL e marcação.
  O e-mail não é mostrado em nenhuma tela (o ingresso da API não tem conta), então o caso prova que o
  texto é guardado como veio, por parâmetro, sem efeito no banco.
- Estados que a F04 não alcança (`cancelled` no evento; `refunded`/`cancelled` e `checked_in` no
  ingresso) são postos direto no banco, como o contrato manda; a F05 e a F07 cobrem o check-in e o
  cancelamento de ponta a ponta.
- O que a suíte não prova (contrato, Test-suite hint, `runtime-only`): a chave depois de `npm run down`
  e `npm run up`; as leituras de XF-07 antes de t0 + 30 s em tempo real; os prazos reais de XF-08 (29 s,
  45 s, 5 s); a rajada pela API na stack do `up` (`api-r07-burst-stack`).
- Categorias que não se aplicam: **autorização** — a API tem uma só chave e nenhum papel (premissa 10 da
  spec); a chave errada é o caso de autenticação; **validação** e **limites** em `GET /api/partner/events`
  — a rota não tem entrada; **não encontrado** da listagem — sem eventos à venda ela responde `[]`, mas o
  banco dos gates é compartilhado pelos arquivos e outros testes deixam eventos publicados, então uma
  lista vazia não pode ser provada sem apagar dados alheios (V4, D1); **segmento vazio** do
  `ticketId`/`eventId` — `/api/partner/tickets/` é outra rota (404 `not_found` do handler global).
- **Ramo não coberto:** a resposta `500` `{"error":"internal_error"}` do handler de erro do escopo
  (falha inesperada, como banco fora do ar) não é alcançada por nenhuma requisição no ambiente de teste
  sem trocar a camada de dados (F6). Os `413` (corpo acima de 1 MiB) e `415` do framework caem no mesmo
  ramo `4xx → 422` que o JSON mal formado e o `text/plain` cobrem.
- **Despacho 2 — rajada:** um só comprador por e-mail distinto (`carga<n>@example.com`), como a rajada
  do contrato; nada limita compras por e-mail. A contagem do banco agrupa por canal e por "ocupa vaga",
  só no evento da rodada (V4). Verificação extra feita pelo implementador (não é parte do teste): com o
  `FOR UPDATE` removido de `lockEventById` temporariamente, as 5 rodadas ficaram vermelhas (de 8 a 20
  compras aceitas por rodada em vez de 5, todas as outras `409`); o código voltou ao original antes de qualquer commit.

## 4. Execution

- Lote 1 (5 testes, `partnerAuth`): `npm run gates -- test-integration test/integration/partnerAuth.test.ts`
  → 5 executados, 5 passaram, 0 falharam (`duration_ms` 2365). Vermelho (`deepEqual` → `notDeepEqual` em
  todas as asserções de resposta): 5 executados, 5 falharam, 5 `ERR_ASSERTION` nas linhas da asserção
  invertida (72, 85, 101, 121, 141); nenhum container `catraca-f04-gates-*` em `docker ps -a` depois.
  Restaurado da cópia fora do repositório e rodado junto com o lote 2 verde: os 5 passaram.
- Lote 2 (6 testes, `partnerEvents`): `npm run gates -- test-integration test/integration/partnerAuth.test.ts test/integration/partnerEvents.test.ts`
  → 11 executados (lote 1 restaurado + lote 2), 11 passaram, 0 falharam (`duration_ms` 3595). Vermelho
  (`npm run gates -- test-integration test/integration/partnerEvents.test.ts`; `deepEqual` → `notDeepEqual`,
  e `equal` → `notEqual` em `afterCancel` e em `priceCents` 15000): 6 executados, 6 falharam, 6
  `ERR_ASSERTION` (linhas 86, 111, 125, 136, 152, 168); nenhum container de gates sobrando. Restaurado e
  rodado junto com o lote 3 verde: os 6 passaram.
- Lote 3 (9 testes, `partnerPurchase`): `npm run gates -- test-integration test/integration/partnerEvents.test.ts test/integration/partnerPurchase.test.ts`
  → 15 executados (lote 2 restaurado + lote 3), 15 passaram, 0 falharam (`duration_ms` 3137). Vermelho
  (`npm run gates -- test-integration test/integration/partnerPurchase.test.ts`; `deepEqual` →
  `notDeepEqual`): 9 executados, 9 falharam, 9 `ERR_ASSERTION` (linhas 94, 127, 160, 167, 187, 203, 224,
  260, 278); nenhum container de gates sobrando. Restaurado e rodado junto com o lote 4 verde: os 9
  passaram.
- Lote 4 (6 testes, `partnerTickets`): `npm run gates -- test-integration test/integration/partnerPurchase.test.ts test/integration/partnerTickets.test.ts`
  → 15 executados (lote 3 restaurado + lote 4), 15 passaram, 0 falharam (`duration_ms` 4286). Vermelho
  (`npm run gates -- test-integration test/integration/partnerTickets.test.ts`; `equal` → `notEqual` no
  corpo exato e em `declined`, `deepEqual` → `notDeepEqual`): 6 executados, 6 falharam, 6 `ERR_ASSERTION`
  (linhas 113, 127, 143, 158, 169, 198); nenhum container de gates sobrando. Restaurado e rodado na suíte
  inteira abaixo: os 6 passaram.
- Suíte inteira: `npm run gates` → lint ✓, typecheck ✓, `test-unit` 164 executados, 164 passaram;
  `test-integration` 200 executados, 200 passaram, 0 falharam (`duration_ms` 39155).
- Despacho 2, lote 5 (5 testes, `partnerConcurrency`): `npm run gates -- test-integration test/integration/partnerConcurrency.test.ts`
  → 5 executados, 5 passaram, 0 falharam (rodadas de 107 a 598 ms, `duration_ms` 2923). Vermelho (a
  asserção da contagem `deepEqual` → `notDeepEqual`): 5 executados, 5 falharam, 5 `ERR_ASSERTION` na
  linha 52; nenhum container `catraca-f04-gates-*` sobrando. Restaurado da cópia fora do repositório e
  rodado na suíte inteira abaixo.
- Suíte inteira depois do despacho 2: `npm run gates` → lint ✓, typecheck ✓, `test-unit` 164 executados,
  164 passaram; `test-integration` 205 executados, 205 passaram, 0 falharam (`duration_ms` 39801).
- Despacho 3 (correção dirigida, o teste do 404 `event_not_available` como lote de um):
  `npm run gates -- test-integration test/integration/partnerPurchase.test.ts` → antes da mudança, 9
  executados, 9 passaram (o teste sem a asserção do tipo); com a asserção, 9 executados, 9 passaram, 0
  falharam (`duration_ms` 2172). Vermelho (o tipo esperado trocado por `application/json`, sem
  `charset`): 9 executados, 8 passaram, 1 falhou — só este teste, `ERR_ASSERTION` na linha 187, com a
  diferença só em `type` nos quatro casos; nenhum container `catraca-f04-gates-*` em `docker ps -a`
  depois. Restaurado da cópia fora do repositório: 9 executados, 9 passaram. Suíte inteira:
  `npm run gates -- test-integration` → 205 executados, 205 passaram, 0 falharam (`duration_ms` 45910).
