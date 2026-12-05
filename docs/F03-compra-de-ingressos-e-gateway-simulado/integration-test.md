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
  pausa fixa (spec, seção 7). Com o fator 0,05 (rápido 100–225 ms, lento 1,5–2 s), a ordem "rápido
  resolvido, lento ainda pendente" é uma diferença de pelo menos ~1,2 s.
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
- Suíte inteira (dentro de `npm run gates`, estágio 2): 144 executados (130 anteriores + 14 deste
  despacho), 144 passaram, 0 falharam, `duration_ms` 22601.
