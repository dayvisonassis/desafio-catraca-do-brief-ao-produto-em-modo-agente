# Roteiro de implementação — Catraca

Checklist único, na ordem em que o trabalho acontece, para acompanhar fase a fase. Cada fase só
começa quando a anterior está concluída. O estado oficial de cada feature fica em
[`docs/progress.json`](progress.json); este roteiro é a visão de acompanhamento.

Legenda: `[x]` concluído · `[ ]` pendente · (commit) quando houver.

---

## Fase 0 — Preparação ✅

- [x] Desafio reconstruído em `REGRAS_DESAFIO.md` (fonte da verdade)
- [x] Workflow `sdd-skills` analisado; skills do fluxo instaladas em `.claude/skills/` com adaptações locais (repositório de origem intocado)
- [x] `AGENTS.md` escrito e revisado por subagente independente; `CLAUDE.md` aponta para ele
- [x] Commit inicial e push para o repositório público (`c0e6d94`)

## Fase 1 — PRD ✅

- [x] `docs/PRD.md` com `prd-writer`: 7 features, Provides/Consumes, 17 dependências, 6 waves (wave 4 paralela), 63 critérios por feature + 19 cross-feature, R01–R13 citadas, fora de escopo
- [x] `docs/progress.json` com as 7 features como "não iniciada"
- [x] Commit e push (`c29aa01`)

## Fase 2 — Wave 1: F01 Fundação (plataforma, harness e contas)

- [x] Spec, plano e contrato com `spec-writer` — stack: Node 24 + TypeScript, Fastify, Postgres; gates no Docker; sem e2e (`0edf7b1`)
- [x] Estágio 1 — projeto e harness: Dockerfile, compose, `npm run up` / `down` / `seed`, servidor mínimo (`af71aa3`)
- [x] Estágio 2 — banco e seed: migrações, 3 contas fixas, chave de parceiro (`f4b5c21`)
- [x] Estágio 3 — contas e acesso: cadastro, login, logout, guarda de `/organizador` (`a39e351`)
- [x] Estágio 4a — gates com `gate-builder`: `npm run gates`, `GATES.md`, harness de testes (`43c7afb`)
- [x] Estágio 4b — testes unitários (67) e de integração (85) com as test-writers, mais as correções que eles revelaram (`43c7afb`)
- [x] Estágio 4c — README inicial e `AGENTS.md` atualizado (comandos, endereços, credenciais) (`43c7afb`)
- [x] Estágio 4d — conferência do harness: clone limpo + `up`, `down` sem sobras, nova subida, gates com a stack no ar e parada, porta configurável
- [x] Verificação final do `implement-feature` e `progress.json` → "aguardando avaliação"
- [x] Avaliação por agente de contexto novo (`evaluator`) → relatório `avaliacoes/2026-12-05T0144Z-5bc7dbc.md`: **CLEAN, 64 de 64 itens** (`8a38433`)
- [x] Correção e nova avaliação até o relatório mais recente aprovar tudo (CLEAN) — não foi preciso: aprovada na primeira avaliação
- [x] Push

## Fase 3 — Wave 2: F02 Eventos e vitrine

- [x] Spec, plano e contrato (`spec-writer`) e commit na `main` — 23 critérios em 3 superfícies; cancelado travado já na F02, data no futuro em toda edição, evento passado continua na vitrine (`58a258f`)
- [x] Implementação (`implement-feature`): criar/editar/publicar (R01–R04), área do organizador com isolamento (R13), vitrine
  - [x] Estágio 1 — modelo e regras: migração `events`, datas e dinheiro, validação, repositório e serviço; 44 testes unitários (`b34fda0`)
  - [x] Estágio 2 — área do organizador: "Meus eventos", "Novo evento", página de gestão, editar e publicar; 36 testes de integração (`2e4c85b`)
  - [x] Estágio 3 — vitrine e página pública; 9 testes de integração (`3e803cf`); cobertura do contrato fechada (`77eaa2e`)
  - [x] Verificação final: gates verdes (111 unitários, 130 de integração), smoke no navegador, `progress.json` → "aguardando avaliação" (`1c50070`)
- [x] Avaliação em contexto novo → relatório `avaliacoes/2026-12-05T1754Z-ffa4dde.md`: **CLEAN, 47 de 47 itens**, na primeira avaliação (`32c2c95`); o achado (texto em Latin-1 gravado como veio) fica como está, por decisão do usuário
- [x] `npm run gates` verde na `main` (rodado pelo avaliador no commit `ffa4dde`: 111 unitários, 130 de integração) e push

## Fase 4 — Wave 3: F03 Compra de ingressos e gateway simulado

- [x] Spec, plano e contrato e commit na `main` — 20 critérios em 5 superfícies; worker no processo do app; `CATRACA_GATEWAY_DELAY_FACTOR` só no comando do gate de integração
- [x] Implementação (agente implementador novo, `implement-feature`): serviço único de compra, vaga atômica (R05–R07), gateway assíncrono por prazo (R08), código e "Meus ingressos" (R09), lotação × ocupadas e preço por compra (R03) — estágios `ea93957`, `960c79e`, `4c6e2b6`; "aguardando avaliação" (`4996c0c`); gates com 145 unitários e 174 de integração
- [x] Teste de concorrência da R07 nos gates (`purchaseConcurrency.test.ts`: 5 rodadas de 30 compras / lotação 5 → 5 × 303 e 25 × 409; sem o `FOR UPDATE`, reprova)
- [x] Avaliação em contexto novo → `avaliacoes/2026-12-05T1907Z-9f7a27b.md`: **CLEAN, 51 de 51** (`50fb59e`); achado de folga apertada no "confirmado em até 5 s" (atraso rápido até 4,5 s + varredura de 200 ms)
- [x] Ajuste de folga (agente implementador novo): atraso rápido de 2 a 4 s e varredura de 100 ms (`5087146`, PRD e `AGENTS.md` em `8100e05`) → nova avaliação `avaliacoes/2026-12-05T1933Z-8100e05.md`: **CLEAN, 51 de 51**, 0001 confirmado em até 3,65 s (`29d0153`)
- [x] `npm run gates` verde na `main` (rodado pelo avaliador em `8100e05`: 145 unitários, 174 de integração) e push

## Fase 5 — Wave 4 (paralela): F04 API de parceiros + F05 Check-in

- [x] Specs das duas features (`spec-writer` em modo batch, um sub-agente por feature, com auto-accept) e commit na `main` — F04: 18 critérios em 5 superfícies, teste de concorrência pela API; F05: 16 critérios em 3 superfícies, check-in atômico
- [x] Uma worktree e uma branch por feature: `../catraca-F04` (`feat/F04-api-de-parceiros`, porta 3104) e `../catraca-F05` (`feat/F05-check-in`, porta 3105), criadas de `92bc246`
- [x] Implementação **ao mesmo tempo** nas duas branches (dois agentes implementadores, um por worktree, lançados juntos); primeiro commit cedo e push comum, sem rebase, amend nem force-push — F04: `21d561b` → `caa337d`; F05: `4011ecd` → `e7e3c65`
- [x] Avaliação de cada feature na própria branch, em contexto novo — F05: **CLEAN, 35 de 35** (`fbb7a7c`); F04: FAIL 48 de 49 (teste sem o `Content-Type` dos 404, `7fed373`) → correção pela `integration-test-writer` + validador (`90b6774`) → **CLEAN, 40 de 40** (`3146336`)
- [x] Um PR por feature, mergeado com `gh pr merge --merge`: [#2 F04](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/2) (`56d3439`) e [#1 F05](https://github.com/dayvisonassis/desafio-catraca-do-brief-ao-produto-em-modo-agente/pull/1) (`07fe601`); `git merge main` na branch da F05 sem conflito (`33af803`)
- [x] Prova conferida: #1 primeiro `4011ecd` 20:40:02Z < #2 último `3146336` 21:31:16Z; #2 primeiro `21d561b` 20:41:28Z < #1 último `33af803` 21:32:13Z
- [x] `npm run gates` verde na `main` depois do último merge (173 unitários, 222 de integração; a árvore da `main` é a mesma testada na branch mesclada) e push
- [x] Links dos dois PRs anotados para o README (acima)

## Fase 6 — Wave 5: F06 Painel do evento

- [x] Spec, plano e contrato (`spec-writer`, auto-accept) e commit na `main` — 12 critérios em 3 superfícies; uma consulta agregada; seção "Painel" depois do check-in
- [x] Implementação (agente implementador novo, `implement-feature`): seis números com rótulos exatos, receita pelo preço de cada compra (R12), uma consulta agregada — `a876d55`, `d4d762c`, `f2c6c9a`; "aguardando avaliação" (`d21d46b`)
- [x] Avaliação em contexto novo → `avaliacoes/2026-12-05T2217Z-d21d46b.md`: **CLEAN, 34 de 34** (`10f35b5`); achado: o checklist `integration-test.md` tinha o documento colado no meio da linha do XF-12 (`replace` com "$`"), consertado sem mudar o conteúdo dos testes
- [x] `npm run gates` verde na `main` (rodado pelo avaliador em `d21d46b`: 179 unitários, 243 de integração) e push

## Fase 7 — Wave 6: F07 Cancelamento de evento

- [x] Spec, plano e contrato (`spec-writer`, auto-accept) e commit na `main` — 17 critérios; transação com a trava do evento; confirmação na própria página; cenário E3 dos passos 12 a 14 para os XF-15 a XF-19
- [x] Implementação (agente implementador novo): cancelamento numa transação com a trava do evento (pendentes → cancelados, depois confirmados → estornados), resposta tardia do gateway ignorada (R11), testes sem janela de tempo — `18d412d`, `2f5b21b`, `037f2e6`; "aguardando avaliação" (`ceb82e9`)
- [x] Avaliação em contexto novo → `avaliacoes/2026-12-05T2317Z-ceb82e9.md`: **CLEAN, 44 de 44** (`c55252c`); cenário E3 com tempos reais: T6 confirmado em 3,94 s, cancelado aos 9 s, T6 estornado e T5 cancelado, painel ⟨0; 0; 0; 0; R$ 0,00; 1⟩
- [x] `npm run gates` verde na `main` (rodado pelo implementador duas vezes e pelo avaliador em `ceb82e9`: 182 unitários, 264 de integração) e push

## Fase 8 — Fechamento e entrega

- [x] README completo: como rodar, endereços, credenciais, mapa dos artefatos, links dos PRs da wave paralela (#1, #2), decisões (stack, R07, gateway assíncrono, isolamento da avaliação), regras de entrega (`950b1ca`); script do Fluxo do avaliador `npm run fluxo` (passos 2 a 16 por HTTP, 100 verificações; `f024e33`)
- [x] `AGENTS.md` atualizado (pastas reais das features, endereços e credenciais) (`0c3304e`)
- [x] Commit e push
- [x] `git clone` do GitHub numa pasta vazia e Fluxo do avaliador inteiro (passos 1 a 18), seguindo só o README, contra `82236c7` — **18 de 18 PASS**, sem falhas (navegador real, `curl`, prazos medidos, gates com a stack no ar e parada, `down`/`up`); feita no Windows, porque o WSL desta máquina não tem Docker; `npm run fluxo` 100/100
- [x] Rajada do passo 15 repetida 5 vezes em eventos novos (E4 a E8): sempre 5 × 202 e 25 × 409, painel com Confirmados 5 e Vagas disponíveis 0 em ~7 s; mais 2 no `npm run fluxo`
- [x] Relatórios imutáveis: os 10 arquivos de avaliação (9 relatórios + 1 JSON de correção) aparecem cada um num único commit
- [x] `docs/progress.json`: as 7 features "concluída", com o caminho do relatório mais recente existente
- [x] Checklist de entrega da seção 11 do `AGENTS.md` inteiro marcado (37 itens, conferidos pela rodada final)
- [ ] Qualquer commit depois da rodada final → nova rodada a partir de clone limpo
