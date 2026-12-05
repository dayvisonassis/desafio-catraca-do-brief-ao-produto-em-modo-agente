# Checklist de testes de integração — F03 Compra de ingressos e gateway simulado

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`),
contra `spec.md` e `contract.md` desta pasta.

**Despacho 1 (estágio 2, 2026-12-05):** o serviço único de compra sob concorrência
(`src/tickets/purchase.ts`, exercitado por HTTP pela rota `POST /eventos/:id/comprar` de
`src/tickets/routes.ts`) — critério `r07-concurrency-test` (`CONCURRENCY-01`, AC-F03-08) — e o worker de
pagamentos (`src/tickets/worker.ts`, com `settlePaymentRow`/`duePaymentIds` de
`src/tickets/repository.ts`), que sobe com o app — critérios `gateway-transitions`,
`gateway-independent`, `gateway-pending-only` e `gateway-restart` (`GATEWAY-01`, AC-F03-02/03/09/12, a
parte que o fator 0,05 permite provar). Arquivos: `test/integration/purchaseConcurrency.test.ts` e
`test/integration/gateway.test.ts`. A página pública, a vitrine, "Meus ingressos" e a edição com
ingressos são do estágio 3 (outro despacho).

**Despacho 2 (estágio 3, 2026-12-05):** a compra na vitrine e a área de compra — `POST
/eventos/:id/comprar` (`src/tickets/routes.ts`), a página pública `GET /eventos/:id` e a vitrine `GET /`
(`src/showcase/routes.ts`, com `src/tickets/pages.ts` e `src/tickets/seats.ts`) — superfície
`PURCHASE-01` inteira (`purchase-pending`, `purchase-card-invalid`, `purchase-not-available`/XF-03,
`purchase-sold-out`, `purchase-visitor-login`/AC-F03-13, `purchase-organizer`, `seats-occupancy`/AC-F03-06);
"Meus ingressos" — `GET /meus-ingressos` (`listTicketsByUser`) — superfície `MYTICKETS-01`
(`mytickets-list`, `mytickets-xf02`/XF-02); e a edição da F02 com ingressos — superfície `CAPACITY-01`
(`capacity-below-occupied`/AC-F03-10, `price-per-purchase`/AC-F03-11, XF-04). Arquivos:
`test/integration/purchase.test.ts`, `test/integration/myTickets.test.ts` e
`test/integration/capacityEdit.test.ts`. `test/integration/access.test.ts` (F01) continua sem mudança. As
linhas do despacho 1 ficaram como estavam.

## 1. Tests

### `purchaseConcurrency.test.ts` — `POST /eventos/:id/comprar` sob concorrência (R07)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| rodada 1: 30 compras simultâneas num evento novo de lotação 5 aceitam exatamente 5 e recusam 25 com "Ingressos esgotados" | `r07-concurrency-test` / AC-F03-08 | evento novo publicado de lotação 5; 30 `POST` em paralelo (`Promise.all`) com `cartao=4000000000000001` e a sessão de um participante | exatamente 5 × `303` `Location: /meus-ingressos?aviso=compra`, 25 × `409` com `<p class="sold-out">Ingressos esgotados</p>`, nenhuma outra resposta; no banco, 5 ingressos do evento, todos `pending`/`confirmed` |
| rodada 2 … rodada 5 (mesmo título) | o mesmo, repetido em eventos novos (≥ 3 exigidos; 5 rodadas) | idem, um evento novo por rodada | idem |

### `gateway.test.ts` — worker de pagamentos com o app no ar

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| final 0001 fica confirmado (R08) | `gateway-transitions` / AC-F03-02 | compra com `4000000000000001` | pagamento processado e ingresso `confirmed` |
| finais 0002 e 0009 ficam recusados (R08) | `gateway-transitions` / AC-F03-03 | compras com `…0002` e `…0009` | os dois `declined` |
| finais 0003 e 0004 continuam pendentes quando um pagamento rápido já foi processado, e depois ficam confirmado e recusado | `gateway-transitions` (lento) / AC-F03-03 | `…0003`, `…0004` e depois `…0002` | quando o `0002` está processado (`declined`), `0003` e `0004` ainda `pending`; depois `confirmed` e `declined` |
| cartão lento não atrasa outro: 0001 comprado depois de um 0003 confirma enquanto o 0003 segue pendente (AC-F03-09) | `gateway-independent` / AC-F03-09 | `…0003` e logo `…0001` | `0001` `confirmed` com o `0003` ainda `pending` |
| pendente ocupa vaga até o gateway responder e a recusa libera a vaga para outra compra (R05, R08) | vaga liberada na recusa (GATEWAY-01) | lotação 1; `…0004`; outra compra logo; outra depois da recusa | `409` com o `0004` pendente; `303` depois do `declined` |
| dez pagamentos vencidos ao mesmo tempo se resolvem todos | independência e paralelismo (seção 5.4 do `AGENTS.md`) | lotação 10; 10 compras simultâneas com `…0001` | os 10 ingressos `confirmed` |
| resposta do gateway só muda ingresso pendente: cancelado e estornado continuam como estão (R11) | `gateway-pending-only` | `…0003` posto `cancelled` e `…0004` posto `refunded` no banco antes do prazo | depois do processamento: `cancelled` e `refunded`; os dois pagamentos com `processed_at` preenchido |
| evento cancelado não recebe a resposta do gateway: o ingresso continua pendente e o pagamento é marcado processado | spec, seção 6 (transação da resposta) | `…0003`; evento posto `cancelled` no banco antes do prazo | pagamento processado; ingresso continua `pending` (a F07 o converte) |

### `gateway.test.ts` — pagamento pendente quando o app para (AC-F03-12)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| pagamento pendente com o app parado é resolvido pelo worker do app que sobe depois | `gateway-restart` / AC-F03-12 | app 1 (`buildApp`, worker ligado) recebe `…0003` e fecha antes do prazo; espera o `due_at` vencer; app 2 sobe | com o app parado e o prazo vencido: `pending`, pagamento não processado; com o app 2 no ar: `confirmed` |

### `purchase.test.ts` — `POST /eventos/:id/comprar` (despacho 2, lote 1)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| compra na vitrine nasce pendente e vai a Meus ingressos com o aviso | `purchase-pending` / AC-F03-01 | participante; evento de lotação 2 e preço `100,00`; `cartao=4000000000000003` | `303` `Location: /meus-ingressos?aviso=compra`; a página com "Compra registrada. Aguardando o pagamento.", o nome do evento, "pendente" e o código; código de 8 caracteres do alfabeto; banco: `pending`, `web`, 10000, `user_id` e `buyer_email` do participante, pagamento `0003`/`approved` |
| compra responde antes do gateway: o ingresso está pendente logo depois da resposta | `purchase-pending` (R06) | `…0001` | `303`; o ingresso lido logo depois está `pending` |
| cartão sem 16 dígitos (123, 15 e 17 dígitos, letras) responde 422 com a mensagem junto do campo, sem criar ingresso | `purchase-card-invalid` / AC-F03-04 | `123`, `400000000000000`, `40000000000000011`, `4000abcd00000001` | `422` e `<span class="field-error">O número do cartão precisa ter 16 dígitos</span>` nos quatro, com o formulário; 0 ingressos do evento |
| cartão ausente, vazio ou repetido no corpo responde 422 com a mensagem, sem criar ingresso | validação (campo faltando, vazio, tipo errado) | corpo sem `cartao`; `cartao=`; `cartao` repetido (chega como lista) | `422` e a mensagem nos três; 0 ingressos |
| cartão com espaços ou hífens no meio é recusado e com espaços nas pontas é aceito | limites do formato (spec, seção 3) | `4000 0000 0000 0001`, `4000-0000-0000-0001`, `  4000000000000003  ` | `422`, `422`, `303`; 1 ingresso |
| rascunho não tem página nem vende, e depois de publicado vende (XF-03) | `purchase-not-available` / XF-03 | rascunho; compra; publicar; compra | rascunho: página `404` "Evento não encontrado" sem formulário, compra `404` "Evento não disponível para compra", 0 ingressos; publicado: página `200` com o formulário, compra `303`, 1 ingresso |
| evento cancelado, inexistente, com id mal formado ou com byte NUL responde 404 "Evento não disponível para compra" | `purchase-not-available` (não encontrado) | `cancelled` (banco), `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | `404` e a mensagem nos quatro; 0 ingressos no cancelado |
| cartão inválido em evento que não está à venda responde 404 "Evento não disponível para compra" | ordem das recusas na vitrine (spec, seção 5: "se o evento já não está à venda: 404") | rascunho; `cartao=123` | `404` e a mensagem; 0 ingressos |

### `purchase.test.ts` — sem vaga, papéis, entrada hostil, página pública e vitrine (despacho 2, lote 2)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| tentativa enviada de uma página carregada antes do esgotamento recebe 409 "Ingressos esgotados" sem criar ingresso | `purchase-sold-out` / AC-F03-07 | lotação 1; página carregada com o formulário; outra compra esgota; envio da compra | `409`, `<p class="sold-out">Ingressos esgotados</p>`, sem formulário; 1 ingresso no evento |
| organizador não compra: 403 "Acesso restrito a participantes", sem criar ingresso | `purchase-organizer` (autorização) | sessão de organizador | `403` e a mensagem; 0 ingressos |
| visitante que envia a compra vai ao login e volta à página do evento depois de entrar (AC-F03-13) | `purchase-visitor-login` / AC-F03-13 (autenticação) | sem cookie; depois `POST /entrar` com `next` | `303` `/entrar?next=%2Feventos%2F<id>`; login com o `next` escondido `/eventos/<id>`; `303` `/eventos/<id>`; a página com o formulário; 0 ingressos |
| entrada hostil no cartão (HTML e SQL) responde 422 sem repetir o texto na página | entrada hostil | `<script>alert(1)</script>`; `4000000000000001' OR '1'='1` | `422` com a mensagem, sem o texto enviado na página; 0 ingressos |
| visitante vê "Vagas disponíveis: 2" e o botão "Entrar para comprar" que leva ao login com next | `purchase-visitor-login`, R05 | lotação 2, sem cookie | `200`; `<p class="seats">Vagas disponíveis: 2</p>`; formulário GET `/entrar` com `next=/eventos/<id>` e o botão; sem formulário de compra |
| participante vê "Vagas disponíveis: 2", o campo "Número do cartão" e o botão "Comprar ingresso" | `purchase-pending` (página) | participante | `200`; vagas; formulário `POST /eventos/<id>/comprar`, rótulo e campo `cartao`, botão; sem "Entrar para comprar" |
| organizador vê "Vagas disponíveis: 2" e o aviso de que compras são de participante, sem formulário | `purchase-organizer` (página) | organizador | `200`; vagas; "Compras são feitas com uma conta de participante."; sem formulário nem botão de login |
| com vaga, o item da vitrine não tem a marca "Ingressos esgotados" | `purchase-sold-out` (limite) | lotação 1, sem compras | item listado, sem a marca |
| sem vaga, a vitrine marca o item e a página mostra "Vagas disponíveis: 0" e "Ingressos esgotados" no lugar da compra, para qualquer sessão | `purchase-sold-out` / AC-F03-07 | lotação 1 esgotada; participante, visitante e organizador | vitrine `200` com `<span class="sold-out">Ingressos esgotados</span>` no item; as três páginas `200` com "Vagas disponíveis: 0" e "Ingressos esgotados", sem formulário, botão de login ou aviso de organizador |
| pendente ocupa vaga e recusado a libera: "Vagas disponíveis" vai de 2 a 1 e volta a 2 (AC-F03-06) | `seats-occupancy` / AC-F03-06 | lotação 2; `…0002` | logo depois: "Vagas disponíveis: 1"; processado: "Vagas disponíveis: 2" e "recusado" em "Meus ingressos" |

### `myTickets.test.ts` — `GET /meus-ingressos` (despacho 2, lote 3)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| lista só os ingressos da conta, do mais recente ao mais antigo | `mytickets-list` / AC-F03-05 | P e Q compram, alternando, dois eventos (`…0003`) | `200` nas duas; P vê só `[p2, p1]`, Q só `[q2, q1]` (códigos lidos do banco por evento e conta) |
| cada item mostra o nome e a data do evento, o rótulo exato do status, o código e o valor pago | `mytickets-list` / R09 (rótulos) | `…0001` (01/07/2030 20:00, `100,00`), `…0002` (10/09/2030 19:15, `35,50`), depois `…0003` (02/08/2030 21:30, `150,00`) | `200`; os três `<li class="ticket">` exatos, com "confirmado", "recusado" e "pendente" e "Valor pago: R$ 100,00 / 35,50 / 150,00" |
| sem ingressos mostra "Você ainda não tem ingressos." e nenhuma lista | lista vazia | conta nova | `200`; o texto; sem `class="tickets"` |
| mostra "Compra registrada. Aguardando o pagamento." só com aviso=compra; outro aviso é ignorado | aviso; entrada hostil (`aviso`) | `?aviso=compra`, `?aviso=<b>xyz</b>`, sem aviso | `200` nos três; o aviso só no primeiro; `xyz` ausente |
| compra feita pela API com o e-mail do participante não aparece em Meus ingressos dele | spec, seção 5 ("compras da API não aparecem para ninguém") | `purchaseTicket` com `channel: 'api'`, `userId: null` e o e-mail do participante | `200`; nenhum código; "Você ainda não tem ingressos." |
| os códigos de dez compras têm 8 caracteres do alfabeto, são distintos e o banco tem índice único | `mytickets-list` / AC-F03-05 (código) | 10 compras num evento de lotação 10 | `200`; 10 códigos no formato, 10 distintos; `ux_tickets_code` é `UNIQUE … (code)` |
| conta criada pela interface compra e vê o ingresso pendente e depois confirmado; outra conta não o vê (XF-02) | `mytickets-xf02` / XF-02 | `POST /cadastro`; compra `…0001`; outra conta | `303` `?aviso=compra`; primeiro "pendente" com o evento e o código; depois "confirmado" com o mesmo código; a outra conta não vê o código nem o evento |

### `capacityEdit.test.ts` — `POST /organizador/eventos/:id/editar` com ingressos (despacho 2, lote 3)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| com 2 vagas ocupadas (uma pendente, uma confirmada), lotação 1 é recusada com "(2)" junto do campo e nada muda (AC-F03-10) | `capacity-below-occupied` / AC-F03-10 | lotação 2; `…0003` e `…0001`; Lotação `1` | `422`; `<span class="field-error">A lotação não pode ficar menor que as vagas ocupadas (2)</span>`; `value="1"`; banco igual (2, 10000, local) |
| lotação igual às vagas ocupadas é aceita | limite (R03) | 2 pendentes; Lotação `2` e local novo | `303` `?aviso=salvo`; banco com o local novo |
| aumentar a lotação para 3 com 2 ocupadas é aceito, com "Alterações salvas." e "Vagas disponíveis: 1" na página pública (AC-F03-10) | `capacity-below-occupied` / AC-F03-10 | Lotação `3` | `303`; banco 3; gestão com "Alterações salvas."; página pública "Vagas disponíveis: 1" |
| ingresso recusado não conta como vaga ocupada: com um recusado e um confirmado, lotação 1 é aceita (R05) | R05 na edição | `…0002` e `…0001`, processados; Lotação `1` | `303`; banco 1 |
| com 2 ocupadas, recusa lotação 1, aceita preço R$ 150,00 e lotação 3, e só a compra seguinte registra R$ 150,00 (AC-F03-11, XF-04) | `price-per-purchase` / AC-F03-11, XF-04 | `…0001`, `…0003`; Lotação `1`; Preço `150,00` e Lotação `3`; nova compra | `422`, `303`; banco 3 e 15000; pagos `[10000, 10000, 15000]`; "Meus ingressos" com "Valor pago: R$ 100,00", "R$ 100,00" e "R$ 150,00" nos códigos certos |

## 2. Query growth

O perfil do projeto não declara contador de consultas (`GATES.md`, "Contador de consultas"):
nenhum teste de crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript executado direto pelo
  Node 24, `node:test` + `node:assert/strict`).
- Perfil tirado do `GATES.md` (suíte `integration`, `npm run gates -- test-integration <arquivo>`,
  helpers `startTestApp`, `getTestPool`/`closeTestPool`, `createUser`, `loginCookie`, `request`; o gate
  define `CATRACA_GATEWAY_DELAY_FACTOR=0.05`). Sem regras de teste escritas; segui as convenções dos
  testes da F01 e da F02 (títulos e comentários em pt-BR, identificadores em inglês).
- **Limpeza (regra D7):** o banco dos gates é descartável (`tmpfs`, `down -v` ao fim de cada execução) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste": nenhum teste remove o que criou.
  Cada teste cria o próprio evento (nome `Rajada <hex>` / `Gateway <hex>`) e as contas vêm de
  `createUser`. Os ingressos são lidos pelo evento do teste (e o final do cartão, de `payments`), nunca
  pela tabela inteira (V4). Nas rodadas vermelhas, a prova de limpeza é que nenhum container do projeto
  compose daquela execução (`<pasta>-gates-<pid>`) ficou em `docker ps -a`.
- **Helpers no próprio arquivo** (a skill proíbe acrescentar ao suporte da suíte): `createPublishedEvent`,
  `buy`, `mustBuy`, `ticketsByCard`, `waitUntil`, `settledStatuses`, `openSession` e `listen` — sem
  `assert` (lançam `Error` no que é preparo), para que a inversão das rodadas vermelhas não os alcance.
- **Esperas pelo worker:** consulta repetida a cada 25 ms com limite de 10 s (`waitUntil`), nunca uma
  pausa fixa (spec, seção 7). Com o fator 0,05 (rápido 100–200 ms desde a revisão da spec de
  2026-12-05, antes 100–225 ms; lento 1,5–2 s), a ordem "rápido resolvido, lento ainda pendente" é uma
  diferença de pelo menos ~1,3 s. Depois da revisão, a suíte inteira passou sem mudança nos testes
  (`npm run gates -- test-integration`: 174 executados, 174 passaram); só o comentário de cabeçalho de
  `test/integration/gateway.test.ts` foi atualizado.
- **Reinício (AC-F03-12):** o `describe` do reinício roda depois do outro ter fechado o app e o pool
  (`ctx.close()`), então nenhum worker está no ar quando o app 1 fecha; o app 1 e o app 2 são montados
  com `buildApp({ pool })` (worker ligado pelo padrão `paymentWorker: true`), como o `server.ts` faz, e o
  "prazo vencido com o app parado" é lido do banco (`due_at <= now()`), não esperado por pausa.
- Estados que a interface da F03 não alcança (`cancelled` e `refunded` no ingresso, `cancelled` no
  evento) são postos direto no banco, como a spec manda; a F07 cobre o cancelamento de ponta a ponta.
- O que o fator 0,05 não prova (spec, seção 7; contrato, Test-suite hint): os prazos reais
  (`gateway-timing-fast`, `gateway-timing-slow`: 5 s, 30 s, 45 s) e a ausência da variável no `up`
  (`gateway-delay-env`) são `runtime-only`; as faixas de atraso têm teste unitário
  (`test/unit/gateway.test.ts`).
- Categorias que não se aplicam neste despacho: autenticação, autorização, validação do cartão, evento
  indisponível e entrada hostil da rota de compra são do `PURCHASE-01` (estágio 3, `purchase.test.ts`); o
  worker não tem entrada HTTP. A rajada usa um só participante de propósito: não há limite de ingressos
  por participante (`AGENTS.md`, seção 6, item 1).
- **Despacho 2 — categorias que não se aplicam:** `GET /eventos/:id` e `GET /` são rotas públicas, sem
  papel exigido (autenticação e autorização não se aplicam; a página responde por papel, coberta acima);
  `GET /meus-ingressos` para visitante (303 ao login) e para organizador (lista vazia) já está em
  `test/integration/access.test.ts` (F01), que continua valendo sem mudança. A edição com ingressos usa
  a rota da F02, cuja autenticação, autorização e validação de campos estão em `events.test.ts` e
  `eventsIsolation.test.ts`; aqui só o que a F03 acrescenta (lotação × ocupadas e preço por compra).
- **Despacho 2 — ramo não coberto:** a resposta `500` "Não foi possível registrar a compra. Tente de
  novo." (falha inesperada ao gravar) não é alcançada por nenhuma requisição no ambiente de teste sem
  trocar a camada de dados (F6).
- **Despacho 2 — compra pela API em `myTickets.test.ts`:** o preparo chama `purchaseTicket` direto, com
  `channel: 'api'`, porque a rota da API de parceiros é da F04; é o serviço real (nada trocado).
- **Despacho 2 — tempos:** "logo depois da resposta" (pendente com `…0001`, vagas com `…0002`) é lido na
  requisição seguinte, antes dos 100 ms mínimos do gateway com o fator 0,05; o resto espera o worker
  por consulta repetida com limite.
- Verificação extra feita pelo implementador (não é parte do teste): com o `FOR UPDATE` removido de
  `lockEventById` temporariamente, as rodadas 1 a 5 ficaram vermelhas (19 ou 20 compras aceitas em vez
  de 5); o código voltou ao original antes de qualquer commit.

## 4. Execution

- Lote 1 (5 testes, `purchaseConcurrency`) e lote 2 (9 testes, `gateway`: 8 + resto de 1 junto),
  verdes na mesma execução: `npm run gates -- test-integration test/integration/purchaseConcurrency.test.ts test/integration/gateway.test.ts`
  → 14 executados, 14 passaram, 0 falharam, `duration_ms` 13492 (rajadas de 108 a 342 ms; testes do
  gateway de 200 ms a 2 s).
- Vermelho dos dois lotes (todas as asserções `deepEqual` → `notDeepEqual`), mesma seleção: 14
  executados, 14 falharam, 14 `ERR_ASSERTION`; nenhum container de gates sobrou (`docker ps -a`).
- Restaurado da cópia, mesma seleção: 14 executados, 14 passaram, `duration_ms` 13119.
- Despacho 2 — verde (lotes 1 a 3: `purchase` 8 + 10, `myTickets` 7, `capacityEdit` 5), com o
  `access.test.ts` da F01 junto: `npm run gates -- test-integration test/integration/purchase.test.ts test/integration/myTickets.test.ts test/integration/capacityEdit.test.ts test/integration/access.test.ts`
  → 47 executados (17 + 18 + 7 + 5), 47 passaram, `duration_ms` 5757.
- Despacho 2 — vermelho A (lote 1 de `purchase` + `myTickets` + `capacityEdit`, `deepEqual` →
  `notDeepEqual`): `npm run gates -- test-integration test/integration/purchase.test.ts test/integration/myTickets.test.ts test/integration/capacityEdit.test.ts`
  → 30 executados, 10 passaram (lote 2 de `purchase`), 20 falharam — exatamente os 8 + 7 + 5 dos lotes,
  20 `ERR_ASSERTION`; nenhum container de gates sobrou.
- Despacho 2 — vermelho B (lote 2 de `purchase`, os outros restaurados da cópia):
  `npm run gates -- test-integration test/integration/purchase.test.ts` → 18 executados, 8 passaram (lote
  1), 10 falharam — exatamente os do lote 2, 10 `ERR_ASSERTION`; nenhum container sobrou. Restaurado da
  cópia e rodado na suíte inteira (linha abaixo).
- Suíte inteira (dentro de `npm run gates`, estágio 2): 144 executados (130 anteriores + 14 deste
  despacho), 144 passaram, 0 falharam, `duration_ms` 22601.
- Despacho 2 — suíte inteira (dentro de `npm run gates`, estágio 3, com os arquivos restaurados): 174
  executados (144 anteriores + 30 deste despacho), 174 passaram, 0 falharam, `duration_ms` 31749.
