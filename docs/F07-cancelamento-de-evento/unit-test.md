# Checklist de testes unitários — F07

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`, estágio 1),
em 2026-12-05. Alvo: `src/cancellation/rules.ts` (regra de quem pode ser cancelado e os textos da
seção). O resto de `src/cancellation/` (escritas, transação, seção HTML e rotas) usa o banco ou o HTTP e
é da suíte `integration`.

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto,
imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo>`; suíte inteira =
`npm run gates -- test-unit` (no container de gates). Orçamento de velocidade: 1 s por teste (padrão).
Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes unitários
  das features anteriores (`test/unit/checkinRules.test.ts`, `test/unit/dashboardRules.test.ts`) —
  títulos e comentários em pt-BR, identificadores em inglês.
- Nome do arquivo e títulos: os da spec da F07, seção 7 (`test/unit/cancellationRules.test.ts`); um
  terceiro teste fixa os textos que a spec define (A4).
- A unidade não tem dependência de fronteira (sem banco, relógio, rede nem aleatoriedade): nenhum
  dublê.
- Valores esperados escritos à mão a partir da R11, do PRD (textos "Cancelamento", "Cancelar evento",
  "Confirmar cancelamento", "Evento cancelado", "Só eventos publicados podem ser cancelados") e da spec
  (seção 5, tabela "Textos fixos da interface", e A2/A4), nunca pelo próprio código.
- Seleção rodada no host com o mesmo runner (`node --experimental-strip-types --test
  --test-reporter=spec test/unit/cancellationRules.test.ts`, Node 22.15, que precisa da flag para tirar
  os tipos); a suíte inteira rodou pelo gate, no container (Node 24).
- Lote único: 3 testes (grupo menor que 5).

---

## `src/cancellation/rules.ts` — `test/unit/cancellationRules.test.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `canCancel` | `draft`, `published`, `cancelled` | nenhum | `false`, `true`, `false` | canCancel só aceita evento publicado |
| `CANCELLATION_LABELS`, `CANCELLATION_MESSAGES` | textos do PRD | nenhum | "Cancelamento", "Cancelar evento", "Confirmar cancelamento"; mensagens exatamente `{ notPublished: "Só eventos publicados podem ser cancelados", done: "Evento cancelado" }` | os textos do cancelamento são os do PRD |
| `CANCELLATION_LABELS` | textos da spec (A4) | nenhum | "Voltar sem cancelar", a explicação, a pergunta e a nota de cancelado exatas; a nota não contém "Evento cancelado" | os textos que a spec define (A4) são exatos, e a nota de cancelado não contém Evento cancelado |

### Notes
- As escritas (`src/cancellation/repository.ts`), a transação (`src/cancellation/service.ts`), a seção
  HTML (`src/cancellation/pages.ts`) e as rotas (`src/cancellation/routes.ts`) não são desta suíte: são
  cobertas pela suíte `integration` (spec, seção 7).

### Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Tempo | Execução vermelha (E4) |
|---|---|---|---|---|
| 1 (`canCancel` e os textos) | `node --experimental-strip-types --test --test-reporter=spec test/unit/cancellationRules.test.ts` | 3 / 3 / 0 | 0,2–0,9 ms por teste | `canCancel('published')` esperado `false`, e `notEqual` no título e em "Voltar sem cancelar": 3 rodaram, exatamente os 3 vermelhos na asserção invertida (linhas 9, 16, 26); restaurado da cópia fora do repositório e rodado de novo: 3 / 3 / 0 |
| Suíte inteira | `npm run gates -- lint typecheck test-unit` | 182 / 182 / 0 | `duration_ms` 759 (suíte) | — |
