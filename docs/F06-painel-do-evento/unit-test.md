# Checklist de testes unitários — F06

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvo: `src/dashboard/rules.ts` (regras puras do painel). O resto de `src/dashboard/`
(a consulta agregada e o HTML da seção, montado pela gestão) usa o banco ou o HTTP e é da suíte
`integration`.

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes unitários
  das features anteriores (`test/unit/seats.test.ts`, `test/unit/checkinRules.test.ts`) — títulos e
  comentários em pt-BR, identificadores em inglês.
- Nome do arquivo e títulos: os da spec da F06, seção 7 (`test/unit/dashboardRules.test.ts`).
- A unidade não tem dependência de fronteira (sem banco, relógio, rede nem aleatoriedade): nenhum
  dublê. `availableSeats` (F03) e `formatBRL` (F01) rodam reais (I7); os ramos deles têm testes nos
  próprios arquivos (`test/unit/seats.test.ts`, `test/unit/money.test.ts`).
- Valores esperados escritos à mão a partir da R05 e da R12 (brief, `AGENTS.md` 5.3) e da spec (seção 5,
  tabela "Definição de cada número"), nunca pelo próprio código.
- Seleção rodada no host com o mesmo runner (`node --experimental-strip-types --test
  --test-reporter=spec test/unit/dashboardRules.test.ts`, Node 22.15, que precisa da flag para tirar os
  tipos); a suíte inteira rodou pelo gate, no container (Node 24).
- Lote único: as constantes (1 teste, grupo menor que 5) e `dashboardItems` (5 testes), juntos.

---

## `src/dashboard/rules.ts` — `test/unit/dashboardRules.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `DASHBOARD_TITLE`, `DASHBOARD_METRICS`, `DASHBOARD_LABELS`, `dashboardItems` | constantes; rótulos dos itens de um evento sem vendas | nenhum | "Painel"; chaves `confirmed`, `pending`, `check_ins`, `available_seats`, `revenue`, `refunded`; rótulos "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados", nesta ordem | DASHBOARD_LABELS e DASHBOARD_METRICS trazem os seis rótulos exatos da R12, nesta ordem |
| `dashboardItems` | lotação 7, sem vendas, publicado e rascunho | nenhum | os seis itens `{ metric, label, value }` com `0`, `0`, `0`, `7`, `R$ 0,00`, `0` nos dois estados | evento sem vendas dá zeros, a lotação em Vagas disponíveis e R$ 0,00 |
| `dashboardItems` | lotação 10, 3 confirmados, 1 pendente, 2 estornados | nenhum | "Vagas disponíveis" `6` (os estornados não ocupam vaga; recusados e cancelados nem entram nas contagens) | Vagas disponíveis é lotação menos pendentes e confirmados (R05) |
| `dashboardItems` | cancelado, lotação 5, 2 confirmados; publicado, lotação 3, 3 confirmados e 2 pendentes | nenhum | `0` e `0` | Vagas disponíveis é 0 em evento cancelado e nunca negativo |
| `dashboardItems` | receita 35000, 0 e 150000 centavos | nenhum | `R$ 350,00`, `R$ 0,00`, `R$ 1.500,00`; U+0020 depois de "R$" e nenhum U+00A0 | Receita vem de formatBRL com espaço comum |
| `dashboardItems` | lotação 2000, 1000 confirmados, 3 pendentes, 2 check-ins, 4 estornados, receita 100000 | nenhum | `1000`, `3`, `2`, `997`, `R$ 1.000,00`, `4` (contagens sem separador de milhar, A2) | Check-ins, Pendentes e Estornados passam como vieram, sem separador de milhar |

### Notes
- Comportamento que o código decide e a spec só cita de passagem: "Check-ins" passa como veio, mesmo
  maior que "Confirmados" (a consulta nunca produz esse caso: conta check-in só entre os confirmados).
  Sem teste próprio; não é caso da unidade.
- A consulta (`src/dashboard/repository.ts`) e a seção HTML (`src/dashboard/pages.ts`) não são desta
  suíte: a contagem por status, o dono, a consulta única e a marcação são cobertos pela suíte
  `integration` (spec, seção 7).
- Verificação final do `implement-feature` (passo 6.3, 2026-12-05): as strings do teste da Receita
  tinham U+00A0 e U+0020 literais (invisíveis); foram reescritas como `\u00a0` e `\u0020`, sem mudar o
  que o teste assevera. Rodada de novo, verde.

### Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Tempo | Execução vermelha (E4) |
|---|---|---|---|---|
| 1 (constantes e `dashboardItems`) | `node --experimental-strip-types --test --test-reporter=spec test/unit/dashboardRules.test.ts` | 6 / 6 / 0 | 0,17–1,6 ms por teste | `notDeepEqual` nas chaves e na receita, e o valor esperado trocado nos outros quatro (`7`→`6`, `6`→`4`, `0`→`3` no cancelado, `1000`→`1.000`): 6 rodaram, exatamente os 6 do lote vermelhos na asserção invertida (linhas 33, 56, 65, 70, 78, 89); restaurado da cópia fora do repositório e rodado de novo: 6 / 6 / 0 |
| Suíte inteira | `npm run gates -- lint typecheck test-unit` | 179 / 179 / 0 | `duration_ms` 763 (suíte) | — |
| Reescrita dos escapes (passo 6.3) | `node --experimental-strip-types --test --test-reporter=spec test/unit/dashboardRules.test.ts`; depois `npm run gates` | 6 / 6 / 0; suíte 179 / 179 / 0 | — (asserção inalterada) |
