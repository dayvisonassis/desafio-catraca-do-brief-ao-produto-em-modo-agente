# Checklist de testes unitários — F03

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvos: `src/tickets/card.ts`, `src/tickets/codes.ts`, `src/tickets/gateway.ts`,
`src/tickets/seats.ts` (só a função pura `availableSeats`; o resto do arquivo consulta o banco e é da
suíte `integration`) e `src/config.ts` (`readGatewayDelayFactor` e `loadConfig`).

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo…>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes da F01 e da
  F02 (`test/unit/ids.test.ts`, `test/unit/money.test.ts`) — títulos e comentários em pt-BR,
  identificadores em inglês, como no `AGENTS.md`.
- Nomes dos arquivos: os da spec da F03, seção 7.
- A aleatoriedade entra como argumento (`newTicketCode(random)`, `decidePayment(card, random, factor)`):
  fontes fixas nos testes. O único teste que usa o padrão de `decidePayment` troca `Math.random` com
  `mock.method` do `node:test` e o restaura no `afterEach` (C1). O padrão de `newTicketCode`
  (`randomBytes`) não tem teste: seria aleatoriedade real (V3), e o formato vale para qualquer byte.
- Valores esperados calculados à mão a partir da spec (alfabeto da seção 3; faixas de 2000–4000 ms e
  30000–40000 ms; fator 0,05 → 100–200 ms e 1500–2000 ms; varredura de 100 ms com mínimo de 20 ms;
  mensagens da seção 5), nunca pelo próprio código. As faixas rápidas e a varredura são as da revisão
  da spec de 2026-12-05 (seção 3, "Decisão registrada depois da avaliação da F03"); antes, 2000–4500 ms,
  100–225 ms com o fator 0,05 e varredura de 200 ms (ver "Despacho de correção" abaixo).
- **Despacho de correção (2026-12-05, depois da avaliação CLEAN):** o código de `src/tickets/gateway.ts`
  mudou de propósito (atraso rápido de 2 a 4 s, `spanMs` 2000; varredura de 100 ms) e quatro testes de
  `test/unit/gateway.test.ts` ficaram vermelhos por fixarem os valores antigos. Reescritos à spec nova,
  como um lote: atraso rápido (sorteio 0 / 0,5 / ~1 → 2000 / 3000 / 4000 ms), fator 0,05 (rápido ~1 →
  200 ms), `Math.random` → 0,5 (3000 ms) e varredura (fator 1 e sem fator → 100; 0,5 → 50; 0,4 → 40, no
  lugar de 0,2, que agora daria exatamente o mínimo de 20 e não mostraria a escala). Os outros quatro
  testes do arquivo e os demais arquivos ficaram como estavam.
- Lotes (`batch_size` 8, uma seleção pode ter mais de um arquivo): lote 1 = `card` (6) + `ticketCodes`
  (4, menor que 5, junto ao anterior); lote 2 = `gateway` (8) + `seats` (4, junto ao anterior); lote 3 =
  `config` (10); lote 4 = 2 testes de `config` escritos depois de o implementador apertar a leitura do
  fator (ver Notes de `src/config.ts`).
- Tempo: lido da saída do runner (duração de cada teste e `duration_ms`, que inclui carregar o processo).

---

## `src/tickets/card.ts` — `test/unit/card.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `isValidCardNumber` | `4000000000000001`; com espaços, tabulação e quebra de linha nas pontas | nenhum | `true` | aceita exatamente 16 dígitos, inclusive com espaços nas pontas |
| `isValidCardNumber` | `123`, 15 e 17 dígitos, `4000abcd00000001`, `4000 0000 0000 0001`, `4000-0000-0000-0001`, `""`, `"   "` | nenhum | `false` | recusa 15 e 17 dígitos, número curto, letras, espaços ou hífens no meio e vazio |
| `isValidCardNumber` | 16 dígitos árabe-índicos; 16 dígitos de largura total | nenhum | `false` | recusa dígitos fora de 0-9 (árabe-índicos e de largura total) |
| `isValidCardNumber` | `undefined`, `null`, número, array, objeto | nenhum | `false` | recusa valor que não é texto |
| `cardLast4` | `4000000000000003`; ` 4000000000000004  ` | nenhum | `0003`, `0004` | devolve os 4 últimos dígitos, depois de tirar os espaços das pontas |
| `CARD_MESSAGE` | constante | nenhum | "O número do cartão precisa ter 16 dígitos" (spec, seção 5) | é a mensagem da spec para cartão sem 16 dígitos |

### Notes
- Nenhuma.

## `src/tickets/codes.ts` — `test/unit/ticketCodes.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `newTicketCode` | bytes 0..31 em quatro códigos | fonte fixa de bytes | `ABCDEFGH`, `JKLMNPQR`, `STUVWXYZ`, `23456789` | usa 8 caracteres do alfabeto sem 0, O, 1 e I |
| `newTicketCode` | qualquer | fonte fixa que anota o pedido | pede `[8]` | pede 8 bytes à fonte |
| `newTicketCode` | bytes 255, 32, 63, 64, 200, 45, 159, 128 | fonte fixa | `9A9AJP9A` | usa os 5 bits baixos de cada byte |
| `TICKET_CODE_PATTERN` | `K7Q2M9XA`, `ABCDEFGH`; com `0`, `O`, `1`, `I`, minúsculas, 7 e 9 caracteres, vazio | nenhum | aceita os dois; recusa os demais | aceita 8 caracteres do alfabeto e recusa 0, O, 1, I, minúscula, 7 e 9 caracteres |

### Notes
- A unicidade do código não é desta unidade: é o índice único `ux_tickets_code` e a nova tentativa do
  repositório (suíte `integration`).

## `src/tickets/gateway.ts` — `test/unit/gateway.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `decidePayment` | finais 0001, 0002, 0003, 0004, 0009 e `…1001` | sorteio fixo 0,5 | approved, declined, approved, declined, declined, declined | segue o final do cartão: 0001 e 0003 aprovam, 0002, 0004 e qualquer outro recusam |
| `decidePayment` | finais 0001, 0002, 0009; sorteio 0, 0,5 e 0,999999 | sorteio fixo | 2000, 3000, 4000 ms | sorteia o atraso rápido (finais 0001, 0002 e outro) entre 2000 e 4000 ms |
| `decidePayment` | finais 0003, 0004; sorteio 0, 0,5 e 0,999999 | sorteio fixo | 30000, 35000, 40000 ms | sorteia o atraso lento (finais 0003 e 0004) entre 30000 e 40000 ms |
| `decidePayment` | fator 0,05; sorteio 0 e 0,999999 | sorteio fixo | rápido 100 e 200 ms; lento 1500 e 2000 ms | multiplica o atraso pelo fator: com 0.05, rápido de 100 a 200 ms e lento de 1500 a 2000 ms |
| `decidePayment` | sem sorteio nem fator | `Math.random` → 0,5 (`mock.method`) | `{ approved, 3000 }` | sem sorteio nem fator, usa Math.random e o fator 1 |
| `decidePayment` | `  4000000000000003 ` | sorteio fixo 0 | `{ approved, 30000 }` | ignora espaços nas pontas do cartão ao ler o final |
| `sweepIntervalMs` | fator 1, sem fator, 0,5, 0,4 | nenhum | 100, 100, 50, 40 | é 100 ms no fator 1 (e sem fator) e escala com o fator |
| `sweepIntervalMs` | fator 0,05, 0,01, 0,001 | nenhum | 20 nos três | nunca fica abaixo de 20 ms |

### Notes
- O arredondamento do atraso (`Math.round`) é decisão do código, não da spec: com o sorteio 0,999999 o
  rápido dá 4000 ms (3999,998 arredondado) e o lento 40000 ms, os extremos das faixas da spec; com o
  fator 0,05, o rápido dá 200 ms (199,9999 arredondado).

## `src/tickets/seats.ts` (`availableSeats`) — `test/unit/seats.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `availableSeats` | publicado 2/1, 2/0; rascunho 5/3 | nenhum | 1, 2, 2 | é a lotação menos as vagas ocupadas, em evento publicado ou rascunho |
| `availableSeats` | publicado 2/2 | nenhum | 0 | é zero quando as ocupadas igualam a lotação |
| `availableSeats` | publicado 5/7 | nenhum | 0 | nunca é negativo: ocupadas acima da lotação dão zero |
| `availableSeats` | cancelado 5/0 e 5/2 | nenhum | 0 e 0 | é zero em evento cancelado, com ou sem vagas ocupadas |

### Notes
- `occupiedSeats`, `listOnSaleEventsWithSeats` e `findOnSaleEventWithSeats` consultam o banco: sem
  linhas aqui; cobertos pela suíte `integration` (vagas na página pública, na vitrine e na edição).

## `src/config.ts` — `test/unit/config.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `readGatewayDelayFactor` | ambiente sem a variável | nenhum (ambiente como argumento) | 1 | usa 1 quando a variável não existe |
| `readGatewayDelayFactor` | `""`, `"   "` | nenhum | 1 | usa 1 quando a variável está vazia ou só com espaços |
| `readGatewayDelayFactor` | `0.05`, ` 0.5 `, `1` | nenhum | 0.05, 0.5, 1 | aceita valores em (0, 1], como 0.05, 0.5 com espaços e 1 |
| `readGatewayDelayFactor` | `0`, `-0.5`, `1.0001`, `2` | nenhum | erro "CATRACA_GATEWAY_DELAY_FACTOR inválida" | recusa 0, negativo e acima de 1 com erro que nomeia a variável |
| `readGatewayDelayFactor` | `abc`, `0,05`, `NaN`, `Infinity` | nenhum | o mesmo erro | recusa valor não numérico com erro que nomeia a variável |
| `readGatewayDelayFactor` | `0x1`, `1e-2`, `+0.5`, `.5.5` | nenhum | o mesmo erro | recusa hexadecimal, expoente e sinal, que não são decimal simples |
| `readGatewayDelayFactor` | `.5`, `1.` | nenhum | 0.5, 1 | aceita a forma decimal com ponto no início ou no fim (".5" e "1.") |
| `loadConfig` | só `DATABASE_URL` | nenhum | `{ databaseUrl, port: 3000, gatewayDelayFactor: 1 }` | lê o banco, a porta 3000 por padrão e o fator 1 sem a variável |
| `loadConfig` | `PORT=8080`, fator `0.05` | nenhum | `{ …, port: 8080, gatewayDelayFactor: 0.05 }` | lê a porta e o fator de atraso do ambiente |
| `loadConfig` | fator `2` | nenhum | erro "CATRACA_GATEWAY_DELAY_FACTOR inválida: 2" | falha ao subir com fator de atraso inválido, nomeando a variável |
| `loadConfig` | sem `DATABASE_URL` | nenhum | erro "DATABASE_URL não está definida" | falha sem DATABASE_URL |
| `loadConfig` | `PORT` `0`, `-1`, `3000.5`, `abc` | nenhum | erro "PORT inválida" | falha com porta que não é inteiro positivo |

### Notes
- Variável vazia (ou só com espaços) vale como ausente (fator 1): decisão do código, que a spec não
  menciona (ela fala em "ausente"); fixada como o código se comporta.
- A primeira versão de `readGatewayDelayFactor` passava o texto ao `Number`, que aceita hexadecimal
  (`0x1` → 1), expoente (`1e-2`) e sinal. O implementador (mesmo contexto do despacho) restringiu a
  leitura a decimal simples, recusando esses valores com o mesmo erro dos demais inválidos; os dois
  testes do lote 4 cobrem a mudança. Nenhuma linha de `unhandled input` fica aberta.
- `loadConfig` não tinha teste da F01; os testes de `DATABASE_URL` e `PORT` cobrem os caminhos de erro
  já existentes (V2).

---

## Execution

- Lote 1 (10 testes, `card` + `ticketCodes`): `npm run gates -- test-unit test/unit/card.test.ts test/unit/ticketCodes.test.ts`
  → 10 executados, 10 passaram, 0 falharam; testes de 0,25 a 7,5 ms, `duration_ms` 315. Vermelho
  (`equal`/`deepEqual` → `notEqual`/`notDeepEqual`): 10 executados, 10 falharam, 10 `ERR_ASSERTION`.
  Restaurado da cópia (rodado junto com o lote 2 verde, abaixo): os 10 passaram.
- Lote 2 (12 testes, `gateway` + `seats`): `npm run gates -- test-unit test/unit/card.test.ts test/unit/ticketCodes.test.ts test/unit/gateway.test.ts test/unit/seats.test.ts`
  → 22 executados (lote 1 restaurado + lote 2), 22 passaram; testes de 0,2 a 6,5 ms, `duration_ms` 278.
  Vermelho (`npm run gates -- test-unit test/unit/gateway.test.ts test/unit/seats.test.ts`, asserções
  invertidas): 12 executados, 12 falharam, 12 `ERR_ASSERTION`. Restaurado (rodado junto com o lote 3
  verde): os 12 passaram.
- Lote 3 (10 testes, `config`): `npm run gates -- test-unit test/unit/gateway.test.ts test/unit/seats.test.ts test/unit/config.test.ts`
  → 22 executados (lote 2 restaurado + lote 3), 22 passaram; testes de 0,17 a 3,7 ms, `duration_ms` 238.
  Vermelho (`npm run gates -- test-unit test/unit/config.test.ts`; `equal`/`deepEqual` invertidos e,
  nos erros esperados, a mensagem trocada por `/MENSAGEM INVERTIDA/`): 10 executados, 10 falharam, 10
  `ERR_ASSERTION`. Restaurado (rodado na suíte inteira abaixo): os 10 passaram.
- Suíte inteira depois do lote 3: `npm run gates -- test-unit` → 143 executados, 143 passaram,
  `duration_ms` 820.
- Lote 4 (2 testes de `config`, depois da mudança de `readGatewayDelayFactor`): vermelho primeiro
  (`npm run gates -- test-unit test/unit/config.test.ts`, mensagem trocada no teste de hexadecimal e
  `equal` → `notEqual` no de ".5"): 12 executados, 10 passaram, 2 falharam — exatamente os do lote,
  `ERR_ASSERTION` (`valor 0x1`; `strictly unequal to: 0.5`). Restaurado da cópia e rodado na suíte
  inteira abaixo: os 12 de `config` passaram.
- Suíte inteira final: `npm run gates -- lint test-unit` → lint ✓; 145 executados, 145 passaram, 0
  falharam, 29 suítes, `duration_ms` 677.
- Despacho de correção (2026-12-05; 4 testes de `gateway` reescritos à spec revista, um lote): como
  chegaram (`npm run gates`, código já com 2 a 4 s e 100 ms): `test-unit` 145 executados, 141 passaram,
  4 falharam — exatamente os quatro, `ERR_ASSERTION`. Verde (`npm run gates -- test-unit test/unit/gateway.test.ts`):
  8 executados, 8 passaram, testes de 0,3 a 3,3 ms, `duration_ms` 278. Vermelho (mesma seleção;
  `equal`/`deepEqual` → `notEqual`/`notDeepEqual` na asserção de 4000 ms, de 200 ms, de `delayMs: 3000`
  e de `sweepIntervalMs(1)` = 100): 8 executados, 4 passaram, 4 falharam — exatamente os do lote,
  `ERR_ASSERTION` nas linhas 28, 42, 50 e 60. Restaurado da cópia fora do repositório: 8 executados, 8
  passaram, `duration_ms` 204. Suíte inteira: `npm run gates -- test-unit` → 145 executados, 145
  passaram, 0 falharam, 29 suítes, `duration_ms` 1000.
