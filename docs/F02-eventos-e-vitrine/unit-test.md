# Checklist de testes unitários — F02

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvos: `src/lib/datetime.ts`, `src/lib/money.ts`, `src/events/validation.ts` e
`src/lib/ids.ts` (só a função nova `isId`; os testes de `newId` são da F01 e ficaram como estavam).

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes da F01
  (`test/unit/ids.test.ts`, `test/unit/authValidation.test.ts`) — títulos e comentários em pt-BR,
  identificadores em inglês, como no `AGENTS.md`.
- Nomes dos arquivos: os da spec da F02, seção 7 (`eventValidation.test.ts` para `src/events/validation.ts`).
- As quatro unidades são puras: não há relógio, rede, banco nem aleatoriedade a trocar. O relógio da
  validação é o argumento `now` (fixo em `2026-12-05T12:00:00Z` = 09:00 em São Paulo). Os colaboradores
  `parseStartsAt`, `parsePriceToCents` e `hasControlChars` rodam de verdade dentro de `parseEventForm`
  (I7); os ramos deles são testados nos próprios arquivos.
- Valores esperados calculados à mão a partir da spec (UTC−03:00 fixo; centavos; mensagens da seção 5),
  nunca pelo próprio código.
- Lotes (`batch_size` 8): `datetime` num lote só (9 de `parseStartsAt` + 2 + 2, grupos menores que 5
  juntos ao anterior); `money` num lote só (8 + 3 + 1); `parseEventForm` em dois lotes (8 + 6); `isId`
  (5) num lote. O lote 2 da validação e o de `isId` foram invertidos só nas próprias linhas: no run
  vermelho, os testes anteriores do arquivo continuaram verdes e os do lote ficaram vermelhos.
- Observação (sem linha de `unhandled input`): `parsePriceToCents` com mais de 15 dígitos na parte
  inteira devolve um `Number` aproximado. O único consumidor, `parseEventForm`, recusa esse valor pelo
  limite máximo ("O preço pode ser de no máximo R$ 100.000,00"), como a spec define para preço acima do
  limite; a mesma cláusula já é testada com `100000,01` (V2: uma cláusula, um teste).
- Tempo: lido da saída do runner (duração de cada teste e `duration_ms`, que inclui carregar o processo).

---

## `src/lib/datetime.ts` — `test/unit/datetime.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `parseStartsAt` | `2026-12-05T21:00` | nenhum | `2026-12-06T00:00:00.000Z` | interpreta o valor do datetime-local (AAAA-MM-DDTHH:MM) no horário de São Paulo |
| `parseStartsAt` | `2026-12-05T21:00:30` | nenhum | `2026-12-06T00:00:30.000Z` | aceita segundos (AAAA-MM-DDTHH:MM:SS) |
| `parseStartsAt` | `05/12/2026 21:00` | nenhum | `2026-12-06T00:00:00.000Z` | aceita DD/MM/AAAA HH:MM |
| `parseStartsAt` | espaços nas pontas | nenhum | mesmo instante | ignora espaços nas pontas |
| `parseStartsAt` | `23:59:59`, `00:00`, 29/02/2028 | nenhum | `02:59:59Z` do dia seguinte, `03:00Z`, `2028-02-29T13:00Z` | aceita os limites do relógio e o 29/02 de ano bissexto |
| `parseStartsAt` | `""`, `amanhã`, só data, com espaço no lugar do `T`, dia com 1 dígito, `21h00` | nenhum | `null` | devolve null para formato desconhecido |
| `parseStartsAt` | 31/02, 29/02/2026, mês 13, mês 0, dia 0, `31/02/2026 10:00` | nenhum | `null` | devolve null para data que não existe no calendário |
| `parseStartsAt` | hora 24, minuto 60, segundo 60 | nenhum | `null` | devolve null para hora, minuto ou segundo fora da faixa |
| `parseStartsAt` | ano `0026` | nenhum | `null` | devolve null para ano de 0 a 99 (que o Date levaria para 1900+) |
| `formatDateTime` | `2026-12-06T00:00Z` | nenhum | `05/12/2026 21:00` | formata como DD/MM/AAAA HH:MM no horário de São Paulo |
| `formatDateTime` | `2027-01-01T03:05Z` | nenhum | `01/01/2027 00:05` | completa dia, mês, hora e minuto com zero à esquerda, inclusive na virada do ano |
| `toDateTimeLocalValue` | `2026-12-06T00:00Z` | nenhum | `2026-12-05T21:00` | devolve o valor do campo datetime-local no horário de São Paulo |
| `toDateTimeLocalValue` | `2027-01-01T03:05Z` | nenhum | `2027-01-01T00:05` | completa com zero à esquerda, inclusive na virada do ano |

### Notes
- Nenhuma.

### Execution
- Lote 1 (13 testes): `npm run gates -- test-unit test/unit/datetime.test.ts` → 13 executados, 13 passaram,
  0 falharam; testes de 0,08 a 10,9 ms (o primeiro inclui o carregamento), `duration_ms` 207. Vermelho
  (todos os `assert.equal` → `assert.notEqual`): 13 executados, 13 falharam, 13 `ERR_ASSERTION`
  (`notStrictEqual`). Restaurado da cópia: 13 passaram, `duration_ms` 355.

## `src/lib/money.ts` — `test/unit/money.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `parsePriceToCents` | `150` | nenhum | `15000` | converte "150" em 15000 centavos |
| `parsePriceToCents` | `150,00` | nenhum | `15000` | converte "150,00" (vírgula decimal) em 15000 centavos |
| `parsePriceToCents` | `150.00` | nenhum | `15000` | converte "150.00" (ponto decimal) em 15000 centavos |
| `parsePriceToCents` | `R$ 150,00`, `R$150` | nenhum | `15000` | aceita o prefixo "R$", com ou sem espaço |
| `parsePriceToCents` | `150,5`, `0,01` | nenhum | `15050`, `1` | completa uma casa decimal com zero ("150,5" → 15050) e lê o menor valor ("0,01" → 1) |
| `parsePriceToCents` | `  100,00  ` | nenhum | `10000` | ignora espaços nas pontas |
| `parsePriceToCents` | `""`, `abc`, `-10`, `10,555`, `1.500,00`, `150,`, `,50`, `R$`, `1 500` | nenhum | `null` | devolve null para letras, sinal, mais de duas casas, milhar e formato incompleto |
| `parsePriceToCents` | `0`, `0,00` | nenhum | `0` | devolve 0 para "0" e "0,00": o limite mínimo é da validação, não da conversão |
| `formatBRL` | 10000, 35000, 0, 5 | nenhum | `R$ 100,00`, `R$ 350,00`, `R$ 0,00`, `R$ 0,05` | formata centavos como "R$ 100,00", "R$ 350,00", "R$ 0,00" e "R$ 0,05" |
| `formatBRL` | 150000, 10000000, 123456789 | nenhum | `R$ 1.500,00`, `R$ 100.000,00`, `R$ 1.234.567,89` | separa o milhar com ponto |
| `formatBRL` | 35000 | nenhum | caractere 2 = U+0020; nenhum U+00A0 | usa espaço comum (U+0020) depois de "R$", nunca o espaço não separável |
| `formatPriceInput` | 15000, 150000, 15050, 5 | nenhum | `150,00`, `1500,00`, `150,50`, `0,05` | devolve o valor do campo de preço sem "R$" e sem milhar |

### Notes
- Nenhuma.

### Execution
- Lote 1 (12 testes): `npm run gates -- test-unit test/unit/money.test.ts` → 12 executados, 12 passaram;
  testes de 0,18 a 5,8 ms, `duration_ms` 321. Vermelho (equal → notEqual): 12 executados, 12 falharam,
  12 `ERR_ASSERTION`. Restaurado: 12 passaram, `duration_ms` 308.

## `src/events/validation.ts` — `test/unit/eventValidation.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `parseEventForm` | formulário válido (relógio fixo) | nenhum (`now` como argumento) | `ok` com nome, `startsAt` `2027-01-06T00:00Z`, local, 2, 10000 | aceita um evento válido e devolve os campos convertidos |
| `parseEventForm` | espaços nas pontas de nome, local e lotação | nenhum | `Jazz`, `Bar`, 2 | tira os espaços das pontas de nome, local e lotação |
| `parseEventForm` | data de ontem | nenhum | só `inicio`: "A data de início precisa estar no futuro"; valores como digitados | recusa data de início no passado e devolve os valores como foram digitados |
| `parseEventForm` | data = `now`; `now` + 1 min | nenhum | mensagem de passado; aceito | recusa data de início igual ao instante atual e aceita um minuto depois |
| `parseEventForm` | data `""`, `"   "`, `amanhã`, `2026-02-31T10:00` | nenhum | "Informe a data e hora de início" | recusa data vazia ou em formato desconhecido com "Informe a data e hora de início" |
| `parseEventForm` | lotação `""`, `0`, `-1`, `2.5`, `2,5`, `abc` | nenhum | "A lotação precisa ser um número inteiro maior ou igual a 1" | recusa lotação vazia, zero, negativa ou não inteira |
| `parseEventForm` | lotação 1, 100000, 100001 | nenhum | 1, 100000; "A lotação pode ser de no máximo 100.000" | aceita lotação de 1 a 100.000 e recusa 100.001 com a mensagem de máximo |
| `parseEventForm` | preço `""`, `0`, `0,00`, `-10`, `abc`, `10,555`, `1.500,00` | nenhum | "O preço precisa ser maior que zero" | recusa preço vazio, zero, negativo ou mal formado |
| `parseEventForm` | preço `150`, `150,00`, `150.00` | nenhum | 15000 nos três | aceita o preço como "150", "150,00" e "150.00", gravando 15000 centavos nos três |
| `parseEventForm` | preço `0,01`, `100000,00`, `100000,01` | nenhum | 1, 10000000; "O preço pode ser de no máximo R$ 100.000,00" | aceita preço de R$ 0,01 a R$ 100.000,00 e recusa R$ 100.000,01 com a mensagem de máximo |
| `parseEventForm` | nome `""`, `"   "`, com U+0000, com U+001F | nenhum | "Informe o nome do evento" | recusa nome vazio, só com espaços ou com caractere de controle |
| `parseEventForm` | nome com 120 `a`, 120 emojis, 121 `a` | nenhum | aceitos; "O nome pode ter até 120 caracteres" | aceita nome de 120 caracteres (contados como o Postgres conta) e recusa 121 |
| `parseEventForm` | local `""`, `"   "`, com U+0000; 200 e 201 caracteres | nenhum | "Informe o local"; aceito; "O local pode ter até 200 caracteres" | recusa local vazio ou com caractere de controle, aceita 200 caracteres e recusa 201 |
| `parseEventForm` | campos ausentes, array, número, `null` | nenhum | as cinco mensagens; valores vazios | com todos os campos ausentes ou de outro tipo, devolve as cinco mensagens e valores vazios |

### Notes
- A contagem de 120 caracteres é por ponto de código (`[...valor].length`), como o `varchar(120)` do
  Postgres conta; o teste com 120 emojis (240 unidades UTF-16) fixa isso.

### Execution
- Lote 1 (8 testes): `npm run gates -- test-unit test/unit/eventValidation.test.ts` → 8 executados, 8
  passaram, `duration_ms` 543 (testes abaixo de 5 ms). Vermelho (equal/deepEqual invertidos): 8
  executados, 8 falharam, 8 `ERR_ASSERTION`. Restaurado: 8 passaram, `duration_ms` 546.
- Lote 2 (6 testes): mesma seleção → 14 executados, 14 passaram, `duration_ms` 494. Vermelho (só as
  linhas do lote invertidas): 14 executados, 8 passaram (os do lote 1), 6 falharam — exatamente os do
  lote, 6 `ERR_ASSERTION`. Restaurado: 14 passaram, `duration_ms` 593.

## `src/lib/ids.ts` (`isId`) — `test/unit/ids.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `isId` | `evt_abcdefghijklmnop`, `evt_7a2345677a7a7a7a` | nenhum | `true` | aceita o prefixo seguido de 16 caracteres do alfabeto de newId |
| `isId` | `usr_…` com prefixo `evt`; `evt` sem `_` | nenhum | `false` | recusa outro prefixo e o prefixo sem o sublinhado |
| `isId` | 15 e 17 caracteres; `evt_`; `""` | nenhum | `false` | recusa parte aleatória com 15 ou 17 caracteres, ou vazia |
| `isId` | último caractere `A`, `0`, `1`, `8`, `9`, `_`, U+0000 | nenhum | `false` | recusa caracteres fora de a-z e 2-7 (maiúscula, 0, 1, 8, 9, sublinhado, NUL) |
| `isId` | `undefined`, `null`, `123`, array | nenhum | `false` | recusa valor que não é string |

### Notes
- Os 4 testes de `newId` (F01) não foram tocados.

### Execution
- Lote 1 (5 testes): `npm run gates -- test-unit test/unit/ids.test.ts` → 9 executados (4 de `newId` + 5),
  9 passaram, `duration_ms` 495. Vermelho (só as linhas de `isId` invertidas): 9 executados, 4 passaram
  (`newId`), 5 falharam — exatamente os do lote, 5 `ERR_ASSERTION`. Restaurado: 9 passaram,
  `duration_ms` 476.

## Suíte inteira

- `npm run gates -- test-unit` → 111 executados (67 da F01 + 44 desta rodada), 111 passaram, 0
  falharam, 19 suítes, `duration_ms` 967.
