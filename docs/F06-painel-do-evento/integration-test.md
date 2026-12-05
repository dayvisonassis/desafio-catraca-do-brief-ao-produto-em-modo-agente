# Checklist de testes de integração — F06 Painel do evento

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`,
estágio 2, 2026-12-05), contra `spec.md` e `contract.md` desta pasta.

**Alvo:** a seção "Painel" da página de gestão `GET /organizador/eventos/:id` e das respostas de
`POST …/checkin`, `POST …/editar` e `POST …/publicar` que mostram a gestão (`src/events/management.ts`,
com `src/dashboard/repository.ts`, `src/dashboard/rules.ts` e `src/dashboard/pages.ts`). Superfícies do
contrato: `DASHBOARD-01`, `DASHBOARD-ISOLATION-01` (XF-11) e `DASHBOARD-XF-01` (XF-11 a XF-14). Arquivos:
`test/integration/dashboard.test.ts`, `test/integration/dashboardIsolation.test.ts` e
`test/integration/dashboardCrossFeature.test.ts`. O painel é lido pelo helper `readDashboard` de
`test/support/dashboard.ts` (criado pelo implementador e registrado no `GATES.md`, spec A9).

Notação: ⟨C; P; K; V; R; E⟩ = Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados,
nesta ordem — os seis pares rótulo/valor que `readDashboard` lê da página, comparados com os rótulos e
valores literais do brief.

## 1. Tests

### `dashboard.test.ts` — painel na gestão (DASHBOARD-01)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| a gestão do dono mostra a seção Painel depois do Check-in, com os seis rótulos na ordem, em rascunho, publicado e cancelado (AC-F06-01) | `dashboard-labels` | evento rascunho e publicado (lotação 10, R$ 80,00); o publicado depois `cancelled` no banco; `GET` da gestão | `200` nos três; `<h2>Painel</h2>`; `id="check-in"` antes de `id="painel"`, e a seção do painel logo depois do fim da de check-in; rótulos "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados" nesta ordem; `data-metric` `confirmed`, `pending`, `check_ins`, `available_seats`, `revenue`, `refunded`; "Estado: Cancelado" no terceiro; vagas `10`, `10`, `0`; painéis completos ⟨0; 0; 0; 10; R$ 0,00; 0⟩, ⟨0; 0; 0; 10; R$ 0,00; 0⟩, ⟨0; 0; 0; 0; R$ 0,00; 0⟩ |
| o painel aparece na resposta do check-in e nas recusas da edição (AC-F06-01) | `dashboard-labels` | publicado (lotação 10, R$ 80,00): `POST …/checkin` `ZZZZZZZZ`; `POST …/editar` com lotação `abc` | `200` ("Ingresso inválido para este evento") e `422`; nos dois ⟨0; 0; 0; 10; R$ 0,00; 0⟩ |
| o painel aparece nas recusas da edição e da publicação de evento cancelado (409) | spec, seção 5, "Respostas afetadas" | publicado (lotação 4, R$ 50,00) com um confirmado; `cancelled` no banco; `POST …/editar` (lotação 8) e `POST …/publicar` | `409` nos dois; nos dois ⟨1; 0; 0; 0; R$ 50,00; 0⟩ |
| evento sem vendas mostra zeros, Vagas disponíveis igual à lotação e Receita R$ 0,00 (AC-F06-05) | `dashboard-empty` | rascunho (lotação 7, R$ 25,00); depois publicado | `200`, `303`, `200`; "Rascunho" e "Publicado"; ⟨0; 0; 0; 7; R$ 0,00; 0⟩ nos dois; Receita exatamente `R$` + U+0020 + `0,00`; nenhum U+00A0 na página |
| Confirmados inclui os que têm check-in, Check-ins só confirmados com check-in, Pendentes os pendentes e Vagas disponíveis segue a R05 (AC-F06-02) | `dashboard-counts` | lotação 10, R$ 80,00: K1–K3 `0001` e K4 `0002` pela vitrine; espera; check-in de K1; K5 `0003` por `purchaseTicket` (fator 1, A8); depois K1 → `refunded` no banco | check-in `200` "Entrada liberada"; ⟨3; 1; 1; 6; R$ 240,00; 0⟩; banco `confirmed/f/2`, `confirmed/t/1`, `declined/f/1`, `pending/f/1`; depois ⟨2; 1; 0; 7; R$ 160,00; 1⟩ |
| Receita soma só os confirmados pelo preço pago, com espaço comum; pendente, recusado, cancelado e estornado não entram (AC-F06-03) | `dashboard-revenue` | lotação 10, R$ 100,00: R3, R4 `0001` e R2 `0002` pela vitrine; espera; R1 `0003` por `purchaseTicket` (A8); depois R3 → `refunded`, R1 → `cancelled`, R4 → `refunded` no banco | ⟨2; 1; 0; 7; R$ 200,00; 0⟩ → ⟨1; 1; 0; 8; R$ 100,00; 1⟩ → ⟨1; 0; 0; 9; R$ 100,00; 1⟩ → ⟨0; 0; 0; 10; R$ 0,00; 2⟩; Receita `R$` + U+0020 + valor e nenhum U+00A0 na página, no primeiro e no último |
| com dois confirmados a R$ 100,00 e um depois da mudança para R$ 150,00, a Receita é R$ 350,00 (AC-F06-04) | `dashboard-price-history` | lotação 3, R$ 100,00: P1, P2 `0001`; espera; edição preço `150,00`; P3 `0001`; espera | ⟨2; 0; 0; 1; R$ 200,00; 0⟩; edição `303` `…?aviso=salvo`; ⟨2; 0; 0; 1; R$ 200,00; 0⟩; ⟨3; 0; 0; 0; R$ 350,00; 0⟩ com U+0020 e nenhum U+00A0 na página; banco `price_cents` 10000, 10000, 15000 |
| em evento cancelado Vagas disponíveis é 0 e, com a conversão dos ingressos, a Receita volta a R$ 0,00 (AC-F06-02, AC-F06-03) | `dashboard-cancelled-event` | lotação 5, R$ 40,00: X1, X2 `0001`; espera; X3 `0003` por `purchaseTicket` (A8); evento → `cancelled`; depois pendentes → `cancelled` e confirmados → `refunded` no banco | `200`; "Estado: Cancelado" e `<h2>Painel</h2>`; ⟨2; 1; 0; 0; R$ 80,00; 0⟩; depois ⟨0; 0; 0; 0; R$ 0,00; 2⟩ |
| o painel vem de uma só consulta agregada, qualquer que seja o número de ingressos | `dashboard-single-query` | `Queryable` que guarda o texto de cada instrução, sobre o pool; evento sem ingressos e evento com 12 ingressos (2 pendentes, 3 confirmados sem e 2 com check-in, 2 recusados, 1 cancelado, 2 estornados — um deles com check-in), lotação 20, R$ 15,00 | `loadDashboardCounts`: exatamente 1 instrução nos dois; contagens literais `{20, published, 0, 0, 0, 0, 0}` e `{20, published, 5, 2, 2, 2, 7500}`; `renderManagementPage`: o mesmo número de instruções nos dois; painéis ⟨0; 0; 0; 20; R$ 0,00; 0⟩ e ⟨5; 2; 2; 13; R$ 75,00; 2⟩ |
| loadDashboardCounts devolve null para id mal formado sem consultar e para evento de outro organizador, e a gestão não é montada sem o dono (A4) | spec, seções 3 ("Dono no painel") e 5 (módulo) | id `qualquer`; evento do dono lido com o id de outro organizador; `renderManagementPage` com a sessão do outro organizador | `null` e 0 instruções; `null` e 1 instrução; `renderManagementPage` rejeita com "Painel sem o evento do organizador da sessão (dono não conferido)" |

### `dashboardIsolation.test.ts` — isolamento (DASHBOARD-ISOLATION-01, XF-11)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| outro organizador não vê o painel nem números do evento alheio pelo endereço direto (XF-11) | `dashboard-isolation` | evento de A (lotação 4, R$ 30,00) com um confirmado; B abre a gestão | `404` "Evento não encontrado"; sem `id="painel"`, `data-metric`, "Confirmados", "Vagas disponíveis", "Receita", "Estornados" nem o nome; `readDashboard` → `[]`; o painel de A ⟨1; 0; 0; 3; R$ 30,00; 0⟩ |
| as ações de outro organizador sobre o evento alheio respondem 404 sem painel (XF-11) | `dashboard-isolation` | B: `POST …/checkin` (`ZZZZZZZZ`), `POST …/editar` (formulário válido, lotação 9), `POST …/publicar` | `404` nos três, "Evento não encontrado", sem painel, rótulos nem nome; o painel de A continua ⟨1; 0; 0; 3; R$ 30,00; 0⟩; lotação no banco continua 4 |
| a lista e a gestão do outro organizador mostram só os eventos e os números dele (XF-11) | `dashboard-isolation` | B lista os eventos; B cria e publica o próprio evento de lotação 2 | lista `200` sem o nome do evento de A; gestão do evento de B `200` com ⟨0; 0; 0; 2; R$ 0,00; 0⟩ |
| participante recebe 403 e visitante vai ao login, sem painel (XF-11) | `dashboard-isolation` (autorização: papel errado; autenticação: sem credencial e credencial inválida) | `GET` da gestão como participante, sem cookie e com cookie de sessão inexistente | `403` "Acesso restrito a organizadores", sem painel, rótulos nem nome; `303` para `/entrar?next=%2Forganizador%2Feventos%2F<id>` nos outros dois, sem painel |

### `dashboardCrossFeature.test.ts` — cadeias até o painel (DASHBOARD-XF-01)

Helper do arquivo `runE1ThroughStep9()`: passos 4 a 9 do Fluxo do avaliador em E1 (lotação 2,
R$ 100,00) — conta nova compra C1 pela vitrine (`0001`); T2 pela API (`0004`), lida pendente e depois
recusada; T3 pela API (`0001`); edição recusada (lotação 1) e aceita (preço `150,00`, lotação 3); T4 pela
API (`0001`). Devolve o evento, os códigos, os painéis lidos em cada passo e as respostas das edições.

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| XF-11 (F02 → F06): Vagas disponíveis acompanha a lotação editada e a recusa não muda o painel | `xf11-capacity-edit` | lotação 3, R$ 60,00; Q1, Q2 `0001` pela vitrine; edições lotação 6, 1 (recusada), 2 | ⟨2; 0; 0; 1; R$ 120,00; 0⟩ e API `1`; `303`, ⟨2; 0; 0; 4; R$ 120,00; 0⟩ e API `4`; `422` com "A lotação não pode ficar menor que as vagas ocupadas (2)" e ⟨2; 0; 0; 4; R$ 120,00; 0⟩ na resposta, lotação 6 no banco, API `4`; `303`, ⟨2; 0; 0; 0; R$ 120,00; 0⟩ e API `0` |
| XF-12 (F03 → F06): Fluxo do avaliador, passos 4 a 9 — Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0 | `xf12-edit-purchase-dashboard` | `runE1ThroughStep9()` | painéis ⟨0; 0; 0; 2; R$ 0,00; 0⟩, ⟨1; 0; 0; 1; R$ 100,00; 0⟩, ⟨1; 1; 0; 0; R$ 100,00; 0⟩ (T2 ainda `pending` no banco depois da leitura), ⟨1; 0; 0; 1; R$ 100,00; 0⟩, ⟨2; 0; 0; 0; R$ 200,00; 0⟩, ⟨2; 0; 0; 0; R$ 200,00; 0⟩ (resposta `422` com a mensagem), ⟨2; 0; 0; 1; R$ 200,00; 0⟩ (`303 …?aviso=salvo`), ⟨3; 0; 0; 0; R$ 350,00; 0⟩, com a Receita `R# Checklist de testes de integração — F06 Painel do evento

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`,
estágio 2, 2026-12-05), contra `spec.md` e `contract.md` desta pasta.

**Alvo:** a seção "Painel" da página de gestão `GET /organizador/eventos/:id` e das respostas de
`POST …/checkin`, `POST …/editar` e `POST …/publicar` que mostram a gestão (`src/events/management.ts`,
com `src/dashboard/repository.ts`, `src/dashboard/rules.ts` e `src/dashboard/pages.ts`). Superfícies do
contrato: `DASHBOARD-01`, `DASHBOARD-ISOLATION-01` (XF-11) e `DASHBOARD-XF-01` (XF-11 a XF-14). Arquivos:
`test/integration/dashboard.test.ts`, `test/integration/dashboardIsolation.test.ts` e
`test/integration/dashboardCrossFeature.test.ts`. O painel é lido pelo helper `readDashboard` de
`test/support/dashboard.ts` (criado pelo implementador e registrado no `GATES.md`, spec A9).

Notação: ⟨C; P; K; V; R; E⟩ = Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados,
nesta ordem — os seis pares rótulo/valor que `readDashboard` lê da página, comparados com os rótulos e
valores literais do brief.

## 1. Tests

### `dashboard.test.ts` — painel na gestão (DASHBOARD-01)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| a gestão do dono mostra a seção Painel depois do Check-in, com os seis rótulos na ordem, em rascunho, publicado e cancelado (AC-F06-01) | `dashboard-labels` | evento rascunho e publicado (lotação 10, R$ 80,00); o publicado depois `cancelled` no banco; `GET` da gestão | `200` nos três; `<h2>Painel</h2>`; `id="check-in"` antes de `id="painel"`, e a seção do painel logo depois do fim da de check-in; rótulos "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita", "Estornados" nesta ordem; `data-metric` `confirmed`, `pending`, `check_ins`, `available_seats`, `revenue`, `refunded`; "Estado: Cancelado" no terceiro; vagas `10`, `10`, `0`; painéis completos ⟨0; 0; 0; 10; R$ 0,00; 0⟩, ⟨0; 0; 0; 10; R$ 0,00; 0⟩, ⟨0; 0; 0; 0; R$ 0,00; 0⟩ |
| o painel aparece na resposta do check-in e nas recusas da edição (AC-F06-01) | `dashboard-labels` | publicado (lotação 10, R$ 80,00): `POST …/checkin` `ZZZZZZZZ`; `POST …/editar` com lotação `abc` | `200` ("Ingresso inválido para este evento") e `422`; nos dois ⟨0; 0; 0; 10; R$ 0,00; 0⟩ |
| o painel aparece nas recusas da edição e da publicação de evento cancelado (409) | spec, seção 5, "Respostas afetadas" | publicado (lotação 4, R$ 50,00) com um confirmado; `cancelled` no banco; `POST …/editar` (lotação 8) e `POST …/publicar` | `409` nos dois; nos dois ⟨1; 0; 0; 0; R$ 50,00; 0⟩ |
| evento sem vendas mostra zeros, Vagas disponíveis igual à lotação e Receita R$ 0,00 (AC-F06-05) | `dashboard-empty` | rascunho (lotação 7, R$ 25,00); depois publicado | `200`, `303`, `200`; "Rascunho" e "Publicado"; ⟨0; 0; 0; 7; R$ 0,00; 0⟩ nos dois; Receita exatamente `R$` + U+0020 + `0,00`; nenhum U+00A0 na página |
| Confirmados inclui os que têm check-in, Check-ins só confirmados com check-in, Pendentes os pendentes e Vagas disponíveis segue a R05 (AC-F06-02) | `dashboard-counts` | lotação 10, R$ 80,00: K1–K3 `0001` e K4 `0002` pela vitrine; espera; check-in de K1; K5 `0003` por `purchaseTicket` (fator 1, A8); depois K1 → `refunded` no banco | check-in `200` "Entrada liberada"; ⟨3; 1; 1; 6; R$ 240,00; 0⟩; banco `confirmed/f/2`, `confirmed/t/1`, `declined/f/1`, `pending/f/1`; depois ⟨2; 1; 0; 7; R$ 160,00; 1⟩ |
| Receita soma só os confirmados pelo preço pago, com espaço comum; pendente, recusado, cancelado e estornado não entram (AC-F06-03) | `dashboard-revenue` | lotação 10, R$ 100,00: R3, R4 `0001` e R2 `0002` pela vitrine; espera; R1 `0003` por `purchaseTicket` (A8); depois R3 → `refunded`, R1 → `cancelled`, R4 → `refunded` no banco | ⟨2; 1; 0; 7; R$ 200,00; 0⟩ → ⟨1; 1; 0; 8; R$ 100,00; 1⟩ → ⟨1; 0; 0; 9; R$ 100,00; 1⟩ → ⟨0; 0; 0; 10; R$ 0,00; 2⟩; Receita `R$` + U+0020 + valor e nenhum U+00A0 na página, no primeiro e no último |
| com dois confirmados a R$ 100,00 e um depois da mudança para R$ 150,00, a Receita é R$ 350,00 (AC-F06-04) | `dashboard-price-history` | lotação 3, R$ 100,00: P1, P2 `0001`; espera; edição preço `150,00`; P3 `0001`; espera | ⟨2; 0; 0; 1; R$ 200,00; 0⟩; edição `303` `…?aviso=salvo`; ⟨2; 0; 0; 1; R$ 200,00; 0⟩; ⟨3; 0; 0; 0; R$ 350,00; 0⟩ com U+0020 e nenhum U+00A0 na página; banco `price_cents` 10000, 10000, 15000 |
| em evento cancelado Vagas disponíveis é 0 e, com a conversão dos ingressos, a Receita volta a R$ 0,00 (AC-F06-02, AC-F06-03) | `dashboard-cancelled-event` | lotação 5, R$ 40,00: X1, X2 `0001`; espera; X3 `0003` por `purchaseTicket` (A8); evento → `cancelled`; depois pendentes → `cancelled` e confirmados → `refunded` no banco | `200`; "Estado: Cancelado" e `<h2>Painel</h2>`; ⟨2; 1; 0; 0; R$ 80,00; 0⟩; depois ⟨0; 0; 0; 0; R$ 0,00; 2⟩ |
| o painel vem de uma só consulta agregada, qualquer que seja o número de ingressos | `dashboard-single-query` | `Queryable` que guarda o texto de cada instrução, sobre o pool; evento sem ingressos e evento com 12 ingressos (2 pendentes, 3 confirmados sem e 2 com check-in, 2 recusados, 1 cancelado, 2 estornados — um deles com check-in), lotação 20, R$ 15,00 | `loadDashboardCounts`: exatamente 1 instrução nos dois; contagens literais `{20, published, 0, 0, 0, 0, 0}` e `{20, published, 5, 2, 2, 2, 7500}`; `renderManagementPage`: o mesmo número de instruções nos dois; painéis ⟨0; 0; 0; 20; R$ 0,00; 0⟩ e ⟨5; 2; 2; 13; R$ 75,00; 2⟩ |
| loadDashboardCounts devolve null para id mal formado sem consultar e para evento de outro organizador, e a gestão não é montada sem o dono (A4) | spec, seções 3 ("Dono no painel") e 5 (módulo) | id `qualquer`; evento do dono lido com o id de outro organizador; `renderManagementPage` com a sessão do outro organizador | `null` e 0 instruções; `null` e 1 instrução; `renderManagementPage` rejeita com "Painel sem o evento do organizador da sessão (dono não conferido)" |

### `dashboardIsolation.test.ts` — isolamento (DASHBOARD-ISOLATION-01, XF-11)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| outro organizador não vê o painel nem números do evento alheio pelo endereço direto (XF-11) | `dashboard-isolation` | evento de A (lotação 4, R$ 30,00) com um confirmado; B abre a gestão | `404` "Evento não encontrado"; sem `id="painel"`, `data-metric`, "Confirmados", "Vagas disponíveis", "Receita", "Estornados" nem o nome; `readDashboard` → `[]`; o painel de A ⟨1; 0; 0; 3; R$ 30,00; 0⟩ |
| as ações de outro organizador sobre o evento alheio respondem 404 sem painel (XF-11) | `dashboard-isolation` | B: `POST …/checkin` (`ZZZZZZZZ`), `POST …/editar` (formulário válido, lotação 9), `POST …/publicar` | `404` nos três, "Evento não encontrado", sem painel, rótulos nem nome; o painel de A continua ⟨1; 0; 0; 3; R$ 30,00; 0⟩; lotação no banco continua 4 |
| a lista e a gestão do outro organizador mostram só os eventos e os números dele (XF-11) | `dashboard-isolation` | B lista os eventos; B cria e publica o próprio evento de lotação 2 | lista `200` sem o nome do evento de A; gestão do evento de B `200` com ⟨0; 0; 0; 2; R$ 0,00; 0⟩ |
| participante recebe 403 e visitante vai ao login, sem painel (XF-11) | `dashboard-isolation` (autorização: papel errado; autenticação: sem credencial e credencial inválida) | `GET` da gestão como participante, sem cookie e com cookie de sessão inexistente | `403` "Acesso restrito a organizadores", sem painel, rótulos nem nome; `303` para `/entrar?next=%2Forganizador%2Feventos%2F<id>` nos outros dois, sem painel |

### `dashboardCrossFeature.test.ts` — cadeias até o painel (DASHBOARD-XF-01)

Helper do arquivo `runE1ThroughStep9()`: passos 4 a 9 do Fluxo do avaliador em E1 (lotação 2,
R$ 100,00) — conta nova compra C1 pela vitrine (`0001`); T2 pela API (`0004`), lida pendente e depois
recusada; T3 pela API (`0001`); edição recusada (lotação 1) e aceita (preço `150,00`, lotação 3); T4 pela
API (`0001`). Devolve o evento, os códigos, os painéis lidos em cada passo e as respostas das edições.

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| XF-11 (F02 → F06): Vagas disponíveis acompanha a lotação editada e a recusa não muda o painel | `xf11-capacity-edit` | lotação 3, R$ 60,00; Q1, Q2 `0001` pela vitrine; edições lotação 6, 1 (recusada), 2 | ⟨2; 0; 0; 1; R$ 120,00; 0⟩ e API `1`; `303`, ⟨2; 0; 0; 4; R$ 120,00; 0⟩ e API `4`; `422` com "A lotação não pode ficar menor que as vagas ocupadas (2)" e ⟨2; 0; 0; 4; R$ 120,00; 0⟩ na resposta, lotação 6 no banco, API `4`; `303`, ⟨2; 0; 0; 0; R$ 120,00; 0⟩ e API `0` |
| XF-12 (F03 → F06): Fluxo do avaliador, passos 4 a 9 — Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0 | `xf12-edit-purchase-dashboard` | `runE1ThroughStep9()` | painéis ⟨0; 0; 0; 2; R$ 0,00; 0⟩, ⟨1; 0; 0; 1; R$ 100,00; 0⟩, ⟨1; 1; 0; 0; R$ 100,00; 0⟩ (T2 ainda `pending` no banco depois da leitura), ⟨1; 0; 0; 1; R$ 100,00; 0⟩, ⟨2; 0; 0; 0; R$ 200,00; 0⟩, ⟨2; 0; 0; 0; R$ 200,00; 0⟩ (resposta `422` com a mensagem), ⟨2; 0; 0; 1; R$ 200,00; 0⟩ (`303 …?aviso=salvo`),  + U+0020 + `350,00` e nenhum U+00A0 na página final; `GET /api/partner/tickets/{T2}` `200` com `{ticketId, code: C2, eventId: E1, status: declined, checkedIn: false}`; API `0` com T2 pendente e `1` depois; banco `web/confirmed/10000`, `api/declined/10000`, `api/confirmed/10000`, `api/confirmed/15000` |
| XF-14 (F05 → F06): Fluxo do avaliador, passo 10 — o check-in de C1 leva Check-ins a 1 e Confirmados continua 3 | `xf14-checkin-dashboard` | `runE1ThroughStep9()`; check-in de C1, recarga, C1 de novo, C2 (T2, recusado), `ZZZZZZZZ` | `200` com "Entrada liberada", "Ingresso já utilizado", "Ingresso não confirmado", "Ingresso inválido para este evento"; ⟨3; 0; 1; 0; R$ 350,00; 0⟩ em cada resposta e no `GET` seguinte; banco: só C1 com `checked_in` no evento |
| XF-13 (F04 → F06): rodada 1 — 30 compras simultâneas pela API num evento de lotação 5 → em até 10 s, Confirmados 5 e Vagas disponíveis 0 | `xf13-api-burst-dashboard` | evento novo (lotação 5, R$ 10,00), 30 `POST` simultâneos com `0001` | 5 `202` e 25 `409` `{"error":"sold_out"}`, nenhuma outra resposta; painel lido a cada 100 ms até ⟨5; 0; 0; 0; R$ 50,00; 0⟩, limite 10 s |
| XF-13 (F04 → F06): rodada 2 — … | idem | outro evento novo | idem |
| XF-13 (F04 → F06): rodada 3 — … | idem | outro evento novo | idem |
| XF-13 (F04 → F06): ingresso da API confirmado → Entrada liberada e conta em Check-ins; recusado → Ingresso não confirmado e fora do painel | `xf13-api-burst-dashboard` | rajada própria num evento novo; check-in de um código aceito; outro evento (lotação 2, R$ 20,00) com uma compra `0002` pela API | "Entrada liberada" e ⟨5; 0; 1; 0; R$ 50,00; 0⟩; `GET /api/partner/tickets/{id}` `200` com `{ticketId, code, eventId, status: confirmed, checkedIn: true}`; o recusado: `GET /api/partner/tickets/{TD}` `200` com `{ticketId, code, eventId, status: declined, checkedIn: false}`, check-in → "Ingresso não confirmado" e ⟨0; 0; 0; 2; R$ 0,00; 0⟩ |

## 2. Query growth

O projeto não tem contador de consultas (`GATES.md`, "Contador de consultas"): nenhum teste de
crescimento e nenhum resultado registrado. A consulta única do painel tem o teste próprio que a spec
pede ("o painel vem de uma só consulta agregada…"), com um `Queryable` do próprio arquivo que guarda as
instruções — não é o contador do perfil.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes de
  integração da F03 a F05 (`checkin.test.ts`, `capacityEdit.test.ts`, `partnerConcurrency.test.ts`) —
  títulos e comentários em pt-BR, identificadores em inglês, helpers do próprio arquivo para comprar e
  esperar o worker.
- Limpeza (D7): o banco dos gates é descartável (`tmpfs`, apagado no fim de cada `npm run gates`) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste". Nenhuma remoção por teste; cada
  teste cria as próprias contas (`createUser`), os próprios eventos (`createPublishedEvent`, nome com
  marcador único) e lê só os próprios ingressos. Por isso a leitura da limpeza no E5 não se aplica.
- Estados que a F06 não alcança (spec, A7): `events.status = 'cancelled'` e `tickets.status =
  'refunded'`/`'cancelled'` são postos no banco pelo teste.
- Pendente que dura (spec, A8): com o fator 0,05 do gate, o final `0003` fica pendente só 1,5–2 s; os
  testes de AC-F06-02, AC-F06-03, do evento cancelado e da consulta única compram pelo serviço
  `purchaseTicket` com `delayFactor: 1` (pendente por 30–40 s). No XF-12, T2 (`0004`, pela API) é lido
  logo depois da compra e o teste confere no banco que ele continuava `pending` depois da leitura.
- O helper `readDashboard` não decodifica entidades; nenhum rótulo nem valor do painel tem caractere
  escapado. Os rótulos esperados são literais do brief em cada arquivo (não vêm de `DASHBOARD_LABELS`).
- Independência (S5): o segundo teste do XF-13 faz a própria rajada, em vez de reusar o evento de uma
  rodada anterior; o XF-14 roda o próprio `runE1ThroughStep9()`.
- Além da spec: um teste das recusas `409` de evento cancelado (edição e publicação), da tabela
  "Respostas afetadas" (spec, seção 5); e um teste do módulo `loadDashboardCounts` com id mal formado e
  dono errado, mais a recusa de `renderManagementPage` sem o dono (A4).
- Categorias de V2: sucesso (gestão do dono em três estados e nas respostas das ações); autenticação
  (sem cookie e sessão inexistente → `303` para o login); autorização (participante `403`, outro
  organizador `404` no `GET` e nas três ações); validação (lotação `abc` e lotação abaixo das ocupadas →
  `422` com o painel); não encontrado (evento alheio → `404`; id mal formado e dono errado no módulo →
  `null`); limites (evento sem vendas; lotação igual às ocupadas → 0 vagas; evento cancelado → 0 vagas com
  lugares livres); integridade (receita pelo preço pago antes e depois da mudança; recusa da edição não
  grava; 30 compras simultâneas). Entrada hostil: não se aplica — o painel não recebe texto livre (o
  código do check-in e os campos do evento são cobertos nos testes da F05 e da F02).
- Escrita dirigida (2026-12-05, despachada pelo `implement-feature` na verificação final, passo 6.3):
  os `focus_areas` foram os valores do contrato que nenhum teste ainda asseverava — os painéis
  completos do GET em `dashboard-labels`, a ausência de U+00A0 na página final de
  `dashboard-price-history` e do XF-12, e a consulta de T2 e de TD pela API com `"status":"declined"`
  (XF-12 e XF-13). Os quatro testes foram estendidos nos arquivos existentes. Na mesma rodada, os
  caracteres invisíveis dos testes (U+00A0 e U+0020 literais nas strings) foram reescritos como
  escapes ` `/` `, sem mudar o que asseveram.
- Nenhuma entrada sem tratamento encontrada: toda requisição testada responde `200`, `303`, `403`,
  `404`, `409` ou `422` com a página do produto, nunca o `500` genérico. O único `500` possível é o da
  A4 (chamador que pule a conferência do dono), coberto no nível do módulo.

## 4. Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Execução vermelha (E5) |
|---|---|---|---|
| 1 (`dashboard.test.ts`, 10) | `npm run gates -- test-integration test/integration/dashboard.test.ts` | 10 / 10 / 0 (`duration_ms` 2766) | expectativa invertida em cada teste (vagas `0`→`10`, `422`→`200`, `409`→`200`, vagas `7`→`6`, receita `240,00`→`320,00`, `200,00`→`300,00`, `350,00`→`450,00`, vagas do cancelado `0`→`2`, 1 instrução→13, 0 instrução→1): 10 rodaram, os 10 vermelhos na asserção invertida (linhas 178, 196, 217, 235, 256, 284, 320, 345, 383, 426); restaurado da cópia fora do repositório |
| 2 (`dashboardIsolation.test.ts` 4, `dashboardCrossFeature.test.ts` 7) | `npm run gates -- test-integration test/integration/dashboard.test.ts test/integration/dashboardIsolation.test.ts test/integration/dashboardCrossFeature.test.ts` (verde do lote 2 e execução restaurada do lote 1) | 21 / 21 / 0 (`duration_ms` 11498) | `npm run gates -- test-integration test/integration/dashboardIsolation.test.ts test/integration/dashboardCrossFeature.test.ts` com `404`→`200`, `[404, 404, 404]`→`[…, 200]`, "sem o nome"→"com o nome", `403`→`200`, API `1`→`2`, ⟨1; 1; 0; 0⟩→⟨1; 1; 0; 1⟩, "Ingresso já utilizado"→"Entrada liberada", `5/25`→`6/24` (as três rodadas) e Check-ins `1`→`0`: 11 rodaram, os 11 vermelhos na asserção invertida; restaurado da cópia |
| Suíte inteira (restaurada) | `npm run gates` (lint, typecheck, test-unit, test-integration) | unit 179 / 179 / 0; integração 243 / 243 / 0 (`duration_ms` 54746) | — |
| 3 (escrita dirigida, passo 6.3: 4 testes estendidos — `dashboard-labels`, `dashboard-price-history`, XF-12, XF-13 com o recusado) | `npm run gates -- test-integration test/integration/dashboard.test.ts test/integration/dashboardCrossFeature.test.ts` | 17 / 17 / 0 (`duration_ms` 11279) | asserções novas invertidas (cancelado `0`→`10` vagas, "nenhum U+00A0" negado, T2 `declined`→`confirmed`, TD `declined`→`pending`): 17 rodaram, exatamente os 4 estendidos vermelhos na asserção nova (linhas 182, 326, 255, 360), 13 passaram; restaurado da cópia fora do repositório |
| Suíte inteira (depois da escrita dirigida) | `npm run gates` | unit 179 / 179 / 0; integração 243 / 243 / 0 (`duration_ms` 66601) | — |
