# Checklist de testes de integração — F05 Check-in

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`,
estágio 2, 2026-12-05), contra `spec.md` e `contract.md` desta pasta.

**Alvo:** as rotas `POST` e `GET /organizador/eventos/:id/checkin` (`src/checkin/routes.ts`, com o
serviço `src/checkin/service.ts` e o repositório `src/checkin/repository.ts`) e a seção "Check-in" da
página de gestão (`src/checkin/pages.ts`, montada por `src/events/management.ts` em toda resposta de
`src/events/routes.ts` que mostra a gestão). Superfícies do contrato: `CHECKIN-01` (inclusive
`xf10-showcase-checkin`), `CHECKIN-ISOLATION-01` (XF-09) e `CHECKIN-CONCURRENCY-01`
(`checkin-concurrency-test`). Arquivos: `test/integration/checkin.test.ts`,
`test/integration/checkinIsolation.test.ts`, `test/integration/checkinConcurrency.test.ts` e o ajuste
A13 da spec em `test/integration/events.test.ts` (teste da F02).

## 1. Tests

### `checkin.test.ts` — seção e rotas do check-in (CHECKIN-01, XF-10)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| a gestão do dono tem a seção Check-in com o campo e o botão, em rascunho, publicado e cancelado | `checkin-section` (R04, A7) | três eventos do dono (o cancelado posto no banco); `GET /organizador/eventos/<id>` | `200` nos três; `<h2>Check-in</h2>`, "Código do ingresso" com `name="codigo"`, `<button type="submit">Registrar entrada</button>`, `action="/organizador/eventos/<id>/checkin`; sem `checkin-result` e sem `autofocus` no GET; seção `id="check-in"` depois da seção `id="evento"` |
| GET …/checkin leva o dono à gestão e responde 404 para evento alheio ou id mal formado | `checkin-section` (GET), A1 | dono no próprio evento; dono no evento de outro organizador, `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | `303` `Location: /organizador/eventos/<id>`; `404` com `<p class="error">Evento não encontrado</p>`, sem o nome do evento alheio |
| ingresso confirmado sem check-in resulta em Entrada liberada e o campo volta limpo (AC-F05-01) | `checkin-admitted` | compra `4000000000000001`, espera `confirmed`; `codigo=<código>` | `200`; `.checkin-result` `data-outcome="admitted"` = "Entrada liberada", entre o campo e o botão; `<input name="codigo" …>` sem `value=` e com `autofocus`; banco `confirmed`/`checked_in = true` |
| o mesmo código de novo resulta em Ingresso já utilizado (AC-F05-02) | `checkin-already-used` | segunda leitura do mesmo código | `200`; `already_used` = "Ingresso já utilizado"; banco continua `confirmed`/`true` |
| ingresso pendente e ingresso recusado resultam em Ingresso não confirmado (AC-F05-03) | `checkin-not-confirmed` | `4000000000000002` (espera `declined`) e `4000000000000003` (lido logo, pendente) | `200` e `not_confirmed` = "Ingresso não confirmado" nos dois; o pendente ainda `pending` depois da leitura; `checked_in = false` nos dois |
| ZZZZZZZZ e códigos fora do formato resultam em Ingresso inválido para este evento, nunca 500 (AC-F05-04) | `checkin-unknown-code` (A3) + entrada hostil | `ZZZZZZZZ`, `ABC`, `K7Q2M9XAB`, `OOOOOOOO`, `IIIIIIII`, byte NUL, código válido + NUL, 10.000 caracteres, `' OR '1'='1`, `<script>alert(1)</script>` | `200` e `invalid` = "Ingresso inválido para este evento" em todos; `<script>` nunca volta à página; nenhum `checked_in` do evento muda |
| código confirmado de outro evento é inválido e não registra check-in em nenhum evento (AC-F05-05) | `checkin-other-event` | confirmados de outro evento do mesmo dono e de evento de outro organizador, lidos no evento E | `200` e "Ingresso inválido para este evento" nos dois; `checked_in = false` nos dois; depois, no evento dele, o primeiro → "Entrada liberada" |
| código com espaços nas pontas e em minúsculas é reconhecido (AC-F05-07) | `checkin-normalize` | `"  <código em minúsculas>  "` | `200`; `admitted` = "Entrada liberada"; `checked_in = true` |
| código vazio ou só com espaços responde Informe o código do ingresso e nada é registrado | `checkin-empty` (A4) | `codigo=` (vazio), `codigo=   `, corpo sem o campo, campo repetido (`codigo=X&codigo=X`) | `422`; `empty` = "Informe o código do ingresso" nos quatro; o confirmado do evento continua `checked_in = false` |
| ingresso vendido pelo canal API e confirmado resulta em Entrada liberada | `checkin-any-channel` | `purchaseTicket` com `channel: 'api'`, `userId: null`, `4000000000000001`; espera `confirmed` | `200`; "Entrada liberada"; banco `channel = 'api'`, `checked_in = true` |
| em evento cancelado vale a ordem da R10: Evento cancelado antes de não confirmado e de já utilizado (AC-F05-06) | `checkin-cancelled-event`, `checkin-order-tests` (HTTP) | evento com confirmado já com check-in, confirmado sem check-in, recusado e pendente; `cancelled` posto no banco; depois um confirmado posto `refunded`; `ZZZZZZZZ` e código confirmado de outro evento | `200` e `cancelled` = "Evento cancelado" para os quatro e para o estornado; "Ingresso inválido para este evento" para `ZZZZZZZZ` e o de outro evento; `checked_in` só no que já tinha; a gestão mostra "Estado: Cancelado", o campo e "Registrar entrada" |
| XF-10 (F03 → F05): ingressos comprados na vitrine chegam ao check-in com o status do pagamento | `xf10-showcase-checkin` | participante compra pela vitrine `0001` e `0002` em E e `0001` em F; espera `confirmed`/`declined`; compra `0003` em E e lê logo | E: `0001` → "Entrada liberada"; `0003` (ainda `pending`) e `0002` → "Ingresso não confirmado"; código de F → "Ingresso inválido para este evento"; só o `0001` de E com `checked_in = true` |

### `checkinIsolation.test.ts` — isolamento (CHECKIN-ISOLATION-01, XF-09)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| outro organizador não vê a seção nem dados na gestão do evento alheio (XF-09) | `checkin-isolation-organizer` | B: `GET` da gestão e de `…/checkin` do evento de A | `404` nos dois com "Evento não encontrado"; sem "Check-in", "Registrar entrada", "Código do ingresso", nome nem id do evento |
| outro organizador que envia o check-in de evento alheio recebe 404 e nada é registrado (XF-09) | `checkin-isolation-organizer` | B: `POST …/checkin` de A com o código confirmado de A, `ZZZZZZZZ` e vazio | `404` "Evento não encontrado" nos três, sem `checkin-result`, "Entrada liberada" nem o nome; `checked_in = false`; depois A lê o código → `200` "Entrada liberada" |
| participante recebe 403 e visitante vai ao login no check-in, e nada é registrado (XF-09) | `checkin-isolation-participant-visitor` (autenticação: sem credencial e credencial inválida; autorização: papel errado) | `POST` e `GET` de `…/checkin` e `GET` da gestão como participante, sem cookie e com cookie de sessão inválido | participante `403` "Acesso restrito a organizadores", sem "Check-in", "Registrar entrada", nome nem `checkin-result`; sem cookie e com sessão inválida `303` para `/entrar?next=<endereço pedido>` (o `POST` → `next=%2Forganizador%2Feventos%2F<id>%2Fcheckin`); `checked_in = false` |

### `checkinConcurrency.test.ts` — leituras simultâneas (CHECKIN-CONCURRENCY-01)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| duas leituras simultâneas do mesmo código liberam uma só entrada, em vários ingressos | `checkin-concurrency-test` (AC-F05-02) | 5 ingressos confirmados, cada um de um evento novo; 2 `POST` em paralelo (`Promise.all`) por ingresso | em cada um: exatamente `200 Entrada liberada` × 1 e `200 Ingresso já utilizado` × 1, nenhuma outra resposta; `checked_in = true` |
| dez leituras simultâneas do mesmo código liberam uma só entrada | `checkin-concurrency-test` | 3 ingressos confirmados de eventos novos; 10 `POST` em paralelo por ingresso | em cada um: `200 Entrada liberada` × 1 e `200 Ingresso já utilizado` × 9, nenhuma outra resposta (nenhum `5xx`); `checked_in = true` |

### `events.test.ts` — ajuste A13 (teste da F02)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| em evento cancelado mostra "Estado: Cancelado" e os dados só para leitura, sem formulário de edição nem de publicação | `cancelled-locked` da F02 com a seção de check-in presente (A13) | evento cancelado no banco; `GET` da gestão | `200`; "Estado: Cancelado"; nenhum `action=".../editar"` nem `action=".../publicar"` (antes: nenhum `<form`); sem "Salvar alterações" nem "Publicar"; dados só para leitura — as demais asserções do teste não mudaram |

## 2. Query growth

O projeto não tem contador de consultas (`GATES.md`, "Contador de consultas"): nenhum teste de
crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes de
  integração da F02 e da F03 (`events.test.ts`, `eventsIsolation.test.ts`, `myTickets.test.ts`,
  `purchaseConcurrency.test.ts`) — títulos e comentários em pt-BR, identificadores em inglês, helpers do
  próprio arquivo para criar eventos, comprar e esperar o worker.
- Limpeza (D7): o banco dos gates é descartável (`tmpfs`, apagado no fim de cada `npm run gates`) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste". Nenhuma remoção por teste;
  cada teste cria as próprias contas (`createUser`), os próprios eventos (nome com marcador único) e lê só
  os próprios ingressos (por código ou pelo id do evento). Por isso a leitura da limpeza no E5 não se
  aplica.
- Estados que a F05 não alcança (spec, A11): `events.status = 'cancelled'` e `tickets.status =
  'refunded'` são postos no banco pelo teste. O ingresso do canal API vem do serviço de compra com
  `channel: 'api'` (`purchaseTicket`, o mesmo que a F04 chama), com `delayFactor: 0.05`.
- Mensagens lidas sempre no elemento `.checkin-result` (A10), nunca na página inteira.
- Tempo do gateway com o fator 0,05: rápido 100–200 ms, lento 1,5–2 s. Para o pendente (`0003`) ainda
  estar pendente na leitura, os testes compram o `0003` por último e o leem logo, e conferem no banco
  que continua `pending` depois da leitura. No evento cancelado, o pendente fica pendente de qualquer
  forma (o worker não aplica resposta a evento cancelado, F03).
- Ordem do XF-10 adaptada: a spec lista as compras `0001`, `0003`, `0002`; o teste compra `0003` por
  último, depois de os rápidos estarem resolvidos, para a janela do pendente não depender da ordem
  (o que se verifica é o mesmo).
- Categorias de V2: sucesso, autenticação (sem cookie e cookie inválido → `303` para o login),
  autorização (participante `403`, outro organizador `404`), validação (vazio, só espaços, campo ausente,
  campo repetido = tipo errado → `422`; formato errado → "inválido"), não encontrado (evento inexistente,
  alheio, id mal formado → `404`; código inexistente → "inválido"), limites (10.000 caracteres, NUL,
  9 caracteres, 3 caracteres), entrada hostil (`' OR '1'='1` e `<script>` → "inválido", nunca
  executados nem ecoados), integridade (concorrência; código de outro evento não grava em nenhum).
- Nenhuma entrada sem tratamento encontrada: todo corpo testado responde `200`, `404` ou `422` com a
  página do produto, nunca o `500` genérico.

## 4. Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Execução vermelha (E5) |
|---|---|---|---|
| 1 (`checkin.test.ts`, 12) | `npm run gates -- test-integration test/integration/checkin.test.ts` | 12 / 12 / 0 (`duration_ms` 4809) | expectativa invertida em cada teste (título ausente, `303`→`302`, mensagem/`data-outcome`/status trocados, `checked_in` `true`→`false`, `[200, Entrada liberada]`→`[200, Ingresso já utilizado]`): 12 rodaram, os 12 vermelhos na asserção invertida; restaurado da cópia fora do repositório |
| 2 (`checkinIsolation.test.ts` 3, `checkinConcurrency.test.ts` 2, `events.test.ts` 1 ajustado) | `npm run gates -- test-integration test/integration/checkin.test.ts test/integration/checkinIsolation.test.ts test/integration/checkinConcurrency.test.ts test/integration/events.test.ts` (verde do lote 2 e execução restaurada do lote 1) | 45 / 45 / 0 (12 + 3 + 2 + 28) | `npm run gates -- test-integration test/integration/checkinIsolation.test.ts test/integration/checkinConcurrency.test.ts test/integration/events.test.ts` com as contagens trocadas (`Entrada liberada` × 2), `404`/`403`→`200` e "nenhum formulário de edição" negado: 33 rodaram, exatamente os 6 do lote vermelhos na asserção (27 passaram); restaurado da cópia |
| 3 (extensão: entradas hostis em AC-F05-04; sessão inválida em XF-09) | `npm run gates -- test-integration test/integration/checkin.test.ts test/integration/checkinIsolation.test.ts` | 15 / 15 / 0 | asserção nova negada (`<script>` presente; sessão inválida `303`→`200`): 15 rodaram, exatamente os 2 testes estendidos vermelhos na asserção nova; restaurado da cópia |
| Suíte inteira | `npm run gates` (lint, typecheck, test-unit, test-integration) | integração 191 / 191 / 0 (`duration_ms` 43111), antes da extensão do lote 3 | — |
| Suíte inteira (final, commit `3efaa25`) | `npm run gates` | unit 154 / 154 / 0; integração 191 / 191 / 0 (`duration_ms` 40242) | — |
