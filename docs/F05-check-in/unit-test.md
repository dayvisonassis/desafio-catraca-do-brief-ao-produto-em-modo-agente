# Checklist de testes unitários — F05

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvo: `src/checkin/rules.ts` (regras puras do check-in). O resto de `src/checkin/`
(repositório, serviço, páginas e rotas) usa o banco ou o HTTP e é da suíte `integration`.

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes unitários
  da F03 (`test/unit/ticketCodes.test.ts`, `test/unit/card.test.ts`) — títulos e comentários em pt-BR,
  identificadores em inglês.
- Nome do arquivo e títulos: os da spec da F05, seção 7 (`test/unit/checkinRules.test.ts`), mais um
  caso de `normalizeTicketCode` (espaços do meio) que a spec define na seção 3 ("Normalização").
- A unidade não tem dependência de fronteira (sem banco, relógio, rede nem aleatoriedade): nenhum
  dublê. `decideCheckin` recebe o ingresso e o estado do evento como argumentos.
- Valores esperados escritos à mão a partir da lista da R10 (brief, `AGENTS.md` 5.3) e da spec
  (seções 3 e 5), nunca pelo próprio código: a tabela de `decideCheckin` traz o resultado literal de
  cada uma das 33 combinações.
- Seleções dos lotes rodadas no host com o mesmo runner (`node --experimental-strip-types --test
  --test-reporter=spec test/unit/checkinRules.test.ts`, Node 22.15, que precisa da flag para tirar os
  tipos); a suíte inteira rodou pelo gate, no container (Node 24).
- Lotes: lote 1 = `CHECKIN_MESSAGES` (1) + `normalizeTicketCode` (3), grupos menores que 5 juntos; lote
  2 = `decideCheckin` (5).

---

## `src/checkin/rules.ts` — `test/unit/checkinRules.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `CHECKIN_MESSAGES` | constante, as seis chaves | nenhum | "Ingresso inválido para este evento", "Evento cancelado", "Ingresso não confirmado", "Ingresso já utilizado", "Entrada liberada", "Informe o código do ingresso" (spec, seção 5) | CHECKIN_MESSAGES traz os textos exatos da R10 e o do código vazio |
| `normalizeTicketCode` | `'  k7q2m9xa  '`, `'\tK7Q2m9xa\n'` | nenhum | `'K7Q2M9XA'` | normalizeTicketCode tira os espaços das pontas e passa para maiúsculas |
| `normalizeTicketCode` | `''`, `'   '`, `'\t\n'`, `undefined`, `null`, `['A']`, campo repetido (lista de dois), `123` | nenhum | `''` | normalizeTicketCode devolve vazio para só espaços e para valor que não é texto |
| `normalizeTicketCode` | `' k7q2 m9xa '` | nenhum | `'K7Q2 M9XA'` (só as pontas saem; spec, seção 3) | normalizeTicketCode mantém os espaços do meio (só as pontas são tiradas) |
| `decideCheckin` | ingresso ∈ {`null`, `pending`, `confirmed`, `declined`, `cancelled`, `refunded`} × `checkedIn` ∈ {`false`, `true`} × evento ∈ {`draft`, `published`, `cancelled`} (33 linhas) | nenhum | `null` → `invalid`; senão evento `cancelled` → `cancelled`; senão não `confirmed` → `not_confirmed`; senão `checkedIn` → `already_used`; senão `admitted` | decideCheckin segue a ordem da R10 em todas as combinações |
| `decideCheckin` | `null`, evento `cancelled` | nenhum | `invalid` | código inexistente vem antes de evento cancelado |
| `decideCheckin` | `pending`/`cancelled`; `confirmed`+`checkedIn`/`cancelled`; `refunded`/`cancelled` | nenhum | `cancelled` nos três | evento cancelado vem antes de ingresso não confirmado e de ingresso já utilizado |
| `decideCheckin` | `refunded` com `checkedIn`, evento publicado | nenhum | `not_confirmed` | não confirmado vem antes de já utilizado |
| `decideCheckin` | `confirmed`, sem check-in, evento publicado | nenhum | `admitted` | confirmado sem check-in em evento publicado libera a entrada |

### Notes
- Comportamento que a spec não menciona e o código decide: confirmado sem check-in em evento em
  **rascunho** → `admitted` (a tabela o fixa assim). Na prática não acontece: rascunho não vende, então
  não tem ingressos, e o serviço responde `invalid` antes (spec, A7).
- O formato do código (`TICKET_CODE_PATTERN`) não é desta unidade: o serviço o aplica antes de consultar
  o banco, e o comportamento ("fora do formato → inválido, sem 500") é coberto pela suíte `integration`.

### Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Tempo | Execução vermelha (E4) |
|---|---|---|---|---|
| 1 (`CHECKIN_MESSAGES`, `normalizeTicketCode`) | `node --experimental-strip-types --test --test-reporter=spec test/unit/checkinRules.test.ts` | 9 / 9 / 0 | 0,2–1,5 ms por teste | expectativas invertidas (mensagem do vazio, maiúsculas esperadas em minúsculas, `notEqual` no vazio, espaço do meio removido): 9 rodaram, exatamente os 4 do lote vermelhos na asserção; restaurado da cópia fora do repositório |
| 2 (`decideCheckin`) | idem | 9 / 9 / 0 | 0,2–1,2 ms por teste | `notEqual` na tabela, e o valor esperado trocado nos outros quatro (`invalid`→`cancelled`, `cancelled`→`not_confirmed`, `not_confirmed`→`already_used`, `admitted`→`already_used`): 9 rodaram, exatamente os 5 do lote vermelhos na asserção; restaurado e rodado de novo: 9 / 9 / 0 |
| Suíte inteira | `npm run gates -- lint typecheck test-unit` | 154 / 154 / 0 | `duration_ms` 1143 (suíte) | — |
