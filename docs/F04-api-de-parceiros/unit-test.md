# Checklist de testes unitários — F04

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvos: `src/partner/validation.ts`, `src/partner/responses.ts` e `src/lib/datetime.ts`
(só a função nova `toIsoWithOffset`; os testes das outras funções do módulo são da F02 e ficaram como
estavam).

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo…>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes unitários
  da F01 a F03 (`test/unit/card.test.ts`, `test/unit/datetime.test.ts`) — títulos e comentários em
  pt-BR, identificadores em inglês, como no `AGENTS.md`.
- Nomes dos arquivos: os da spec da F04, seção 7.
- As três unidades são funções puras: nenhum dublê. `isValidEmail` (F01), `isValidCardNumber` (F03) e
  `toIsoWithOffset` rodam reais dentro de `parsePurchaseBody` e de `toPartnerEvent` (regra I7).
- Valores esperados escritos à mão a partir do brief e da spec (exemplo `2026-12-05T21:00:00-03:00`,
  deslocamento fixo UTC−03:00, corpos de erro do contrato fixo, limite de 254 caracteres do e-mail),
  nunca pelo próprio código.
- "Chaves exatas" conferidas pelo texto do `JSON.stringify` (a ordem e os nomes dos campos aparecem
  como o parceiro os recebe) ou por `deepEqual` estrito, que reprova campo a mais.
- Lotes (`batch_size` 8): lote 1 = `partnerValidation` (7); lote 2 = `partnerResponses` (9) +
  `toIsoWithOffset` (3, menor que 5, junto ao anterior).
- Tempo: lido da saída do runner (duração de cada teste e `duration_ms`, que inclui carregar o processo).

---

## `src/partner/validation.ts` — `test/unit/partnerValidation.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `parsePurchaseBody` | `{" Ana@Example.com ", " 4000000000000001 "}` | nenhum | `ok`; `ana@example.com`; `4000000000000001` | aceita e-mail e cartão válidos e normaliza o e-mail (trim e minúsculas) |
| `parsePurchaseBody` | corpo válido + `x: 1`, `status: 'confirmed'` | nenhum | `ok`; `value` só com os dois campos | ignora campos extras e devolve só buyerEmail e cardNumber |
| `parsePurchaseBody` | sem `buyerEmail`, sem `cardNumber`, `null` em cada um, `{}` | nenhum | `{ ok: false }` | recusa campo faltando ou nulo |
| `parsePurchaseBody` | `ana`, `ana@`, `ana@example`, `a b@c.d`, `""`, `"   "`, byte NUL, quebra de linha, `42`, `true` | nenhum | `{ ok: false }` | recusa e-mail mal formado, com caractere de controle ou que não é texto |
| `parsePurchaseBody` | e-mail de 254 e de 255 caracteres | nenhum | `ok` / `{ ok: false }` | aceita e-mail de 254 caracteres e recusa o de 255 |
| `parsePurchaseBody` | `"123"`, 15, 17, letras, espaço e hífen no meio, `""`, número `4000000000000001`, array | nenhum | `{ ok: false }` | recusa cartão que não é texto de exatamente 16 dígitos |
| `parsePurchaseBody` | `undefined`, `null`, `[]`, array com objeto válido, `"texto"`, `42`, `true` | nenhum | `{ ok: false }` | recusa corpo que não é objeto JSON |

### Notes
- Nenhuma.

## `src/partner/responses.ts` — `test/unit/partnerResponses.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `toPartnerEvent` | `EventWithSeats` completo (com `organizerId`, `venue`, `capacity`, `occupiedSeats`…), início 00:00 UTC | nenhum | `{"id","name","startsAt":"2026-12-05T21:00:00-03:00","priceCents":10000,"availableSeats":2}`, nesta forma exata | devolve exatamente id, name, startsAt com fuso, priceCents e availableSeats |
| `toPartnerEvent` | lotação 2, ocupadas 2, vagas 0, preço 15000 | nenhum | `availableSeats: 0`, `priceCents: 15000` | evento esgotado sai com availableSeats 0 e o preço atual em centavos |
| `toPartnerTicket` | `TicketRecord` da API, confirmado, sem check-in | nenhum | `{"ticketId","code","eventId","status":"confirmed","checkedIn":false}`, sem `buyerEmail` nem `priceCents` | devolve exatamente ticketId, code, eventId, status e checkedIn, sem e-mail nem preço pago |
| `toPartnerTicket` | ingresso da vitrine, `refunded`, `checkedIn: true` | nenhum | `status: 'refunded'`, `checkedIn: true` | reflete status e checkedIn do ingresso de qualquer canal |
| `toPurchaseAccepted` | `PurchasedTicket` | nenhum | `{"ticketId","code","status":"pending"}` | devolve exatamente ticketId, code e status pending |
| `purchaseRefusal` | `not_available` | nenhum | `404`, `{"error":"event_not_available"}` | evento indisponível vira 404 {"error":"event_not_available"} |
| `purchaseRefusal` | `sold_out` | nenhum | `409`, `{"error":"sold_out"}` | sem vaga vira 409 {"error":"sold_out"} |
| `purchaseRefusal` | `invalid_card` | nenhum | `422`, `{"error":"invalid_request"}` | cartão inválido vira 422 {"error":"invalid_request"} |
| `PARTNER_ERRORS` | os seis corpos | nenhum | `{"error":"unauthorized"}` … `{"error":"internal_error"}` | cada corpo de erro é exatamente {"error":"<código do contrato>"} |

### Notes
- Nenhuma.

## `src/lib/datetime.ts` (`toIsoWithOffset`) — `test/unit/datetime.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `toIsoWithOffset` | `2026-12-06T00:00:00Z` | nenhum | `2026-12-05T21:00:00-03:00` (exemplo do brief) | formata em ISO 8601 no horário de São Paulo, com segundos e -03:00 |
| `toIsoWithOffset` | `2027-01-01T02:59:59.999Z`; `2027-03-01T03:05:09Z` | nenhum | `2026-12-31T23:59:59-03:00`; `2027-03-01T00:05:09-03:00` | completa com zeros, vira o dia e o ano e descarta os milissegundos |
| `toIsoWithOffset` | `parseStartsAt('2027-01-05T21:00')` | nenhum | relido, o instante `2027-01-06T00:00:00Z` | volta ao mesmo instante quando lido de novo |

### Notes
- Os testes de `parseStartsAt`, `formatDateTime` e `toDateTimeLocalValue` (F02) ficaram como estavam;
  os de `toIsoWithOffset` foram acrescentados no fim do arquivo, como a spec da F04 pede (premissa 12).

---

## Execution

- Lote 1 (7 testes, `partnerValidation`): `npm run gates -- test-unit test/unit/partnerValidation.test.ts`
  → 7 executados, 7 passaram, 0 falharam; testes de 0,26 a 6,3 ms, `duration_ms` 763. Vermelho
  (`deepEqual` → `notDeepEqual` em todas as asserções): 7 executados, 7 falharam, 7 `ERR_ASSERTION`,
  `duration_ms` 481. Restaurado da cópia fora do repositório e rodado junto com o lote 2 verde: os 7
  passaram.
- Lote 2 (12 testes, `partnerResponses` + `toIsoWithOffset`): `npm run gates -- test-unit test/unit/partnerValidation.test.ts test/unit/partnerResponses.test.ts test/unit/datetime.test.ts`
  → 32 executados (lote 1 restaurado, os 13 testes da F02 em `datetime` e o lote 2), 32 passaram, 0
  falharam; testes de 0,11 a 7 ms, `duration_ms` 697. Vermelho (`npm run gates -- test-unit test/unit/partnerResponses.test.ts test/unit/datetime.test.ts`;
  `equal`/`deepEqual` → `notEqual`/`notDeepEqual` em `partnerResponses` e no bloco `toIsoWithOffset`):
  25 executados, 13 passaram (os da F02), 12 falharam — exatamente os do lote, `ERR_ASSERTION`,
  `duration_ms` 282. Restaurado da cópia fora do repositório e rodado na suíte inteira abaixo: os 12
  passaram.
- Suíte inteira: `npm run gates -- lint typecheck test-unit` → lint ✓, typecheck ✓; 164 executados,
  164 passaram, 0 falharam, 36 suítes, `duration_ms` 874.
