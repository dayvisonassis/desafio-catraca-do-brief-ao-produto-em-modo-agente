# Checklist de testes de integração — F07 Cancelamento de evento

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`,
estágio 2, 2026-12-05), contra `spec.md` e `contract.md` desta pasta.

**Alvo:** a seção "Cancelamento" da página de gestão, a confirmação `GET /organizador/eventos/:id/cancelar`
e a ação `POST /organizador/eventos/:id/cancelar` (`src/cancellation/routes.ts`, com `service.ts`,
`repository.ts`, `pages.ts` e `rules.ts`; `src/events/management.ts`; o aviso `cancelado` de
`src/events/pages.ts`). Superfícies do contrato: `CANCEL-01`, `CANCEL-ISOLATION-01` e `CANCEL-XF-01`
(XF-15 a XF-19). Arquivos: `test/integration/cancellation.test.ts`,
`test/integration/cancellationGateway.test.ts` e `test/integration/cancellationCrossFeature.test.ts`. O
painel é lido pelo helper `readDashboard` de `test/support/dashboard.ts`.

Notação: ⟨C; P; K; V; R; E⟩ = Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados,
nesta ordem — os seis pares rótulo/valor que `readDashboard` lê da página, comparados com os rótulos e
valores literais do brief.

**Pendentes sem janela de tempo (exigência do orquestrador).** Nenhum teste depende de cancelar dentro
do prazo curto do gateway com o fator 0,05 (1,5 a 2 s para os finais `0003`/`0004`):
- os pendentes comprados pelo serviço de compra usam o fator 1 (`purchaseTicket(..., { delayFactor: 1 })`,
  30 a 40 s; spec, A10);
- os pendentes comprados pela rota (API ou vitrine, com o fator 0,05 do app) têm o prazo do pagamento
  empurrado para daqui a uma hora logo depois da compra (`UPDATE payments SET due_at = now() + interval
  '1 hour' WHERE ticket_id = $1 AND processed_at IS NULL`, com a contagem conferida: se o worker já o
  tivesse processado, o helper falha dizendo isso);
- a resposta tardia do gateway é simulada trazendo o prazo para `now()` e esperando `processed_at` por
  consulta repetida (limite de 10 s).

## 1. Tests

### `cancellation.test.ts` — seção, confirmação, ação e efeitos (CANCEL-01) e isolamento (CANCEL-ISOLATION-01)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| a seção Cancelamento vem depois do Painel só em evento publicado, com o botão Cancelar evento e sem caixa de diálogo (AC-F07-01, AC-F07-09) | `cancel-section` | um rascunho e um publicado (lotação 4, R$ 30,00); `GET` da gestão de cada um | rascunho `200`, sem `id="cancelamento"` nem `>Cancelar evento</button>`; publicado `200`, `id="check-in"` < `id="painel"` < `id="cancelamento"`, `<h2>Cancelamento</h2>`, a explicação exata, `<form method="get" action="/organizador/eventos/{id}/cancelar#cancelamento"`, um `>Cancelar evento</button>`, nenhum `>Confirmar cancelamento</button>`; nenhuma das duas com `<script`, `onclick` ou `confirm(` |
| GET …/cancelar mostra a confirmação na própria gestão e não muda nada (AC-F07-01) | `cancel-confirm` | publicado com um confirmado (`0001` pela vitrine); `GET …/cancelar` | `200`; título do evento; `Estado: <strong class="status">Publicado</strong>`; seções Check-in e Painel; `<h2>Cancelamento</h2>`; a pergunta em `<p class="cancel-prompt"><strong>…</strong></p>`; `<form method="post" action="/organizador/eventos/{id}/cancelar"`; um `>Confirmar cancelamento</button>`; um `<a href="/organizador/eventos/{id}">Voltar sem cancelar</a>`; nenhum `>Cancelar evento</button>`; um `>Salvar alterações</button>`; sem script; banco `published` e ingresso `confirmed`; a vitrine do visitante (sem sessão) continua com o nome do evento |
| Confirmar cancelamento cancela o evento: 303 com aviso, Estado Cancelado e sem edição, publicação nem novo cancelamento (AC-F07-01, AC-F07-03) | `cancel-action` | publicado; `POST …/cancelar` sem corpo; `GET` do `Location`; `GET` da gestão sem aviso | `303` `/organizador/eventos/{id}?aviso=cancelado`; `200` com um `<p class="notice">Evento cancelado</p>`, `Estado: <strong class="status">Cancelado</strong>`, `<p class="cancel-status">Este evento foi cancelado. O cancelamento não pode ser desfeito.</p>`; nenhum "Salvar alterações", `>Publicar</button>`, `>Cancelar evento</button>`, `>Confirmar cancelamento</button>`; `action` só `/sair` e `/organizador/eventos/{id}/checkin#check-in`; sem o aviso, nenhum "Evento cancelado"; banco `cancelled` |
| o corpo do POST é ignorado: campos quaisquer no formulário não impedem nem mudam o cancelamento (spec, seção 5) | spec, seção 5 ("o corpo, se houver, é ignorado; nenhum campo de versão") | publicado; `POST …/cancelar` com `confirmar=nao&versao=0&status=published` | `303` `…?aviso=cancelado`; banco `cancelled` |
| o cancelamento é irreversível: cancelar de novo, publicar e editar são recusados e nada muda (AC-F07-01, AC-F07-03) | `cancel-irreversible` | publicado (lotação 4, R$ 30,00) cancelado pela ação; `POST …/cancelar`, `POST …/publicar`, `POST …/editar` (lotação 8, R$ 45,00), `GET …/cancelar` | `409` com `<p class="error">Só eventos publicados podem ser cancelados</p>` e `Estado: … Cancelado`; `409` "Evento cancelado não pode ser editado" nos dois; `303` para `/organizador/eventos/{id}`; banco `{cancelled, nome, 4, 3000}` |
| evento em rascunho não oferece a ação, e cancelar por requisição direta é recusado (AC-F07-09) | `cancel-draft-refused` | rascunho; `POST …/cancelar`, `GET …/cancelar`; depois publicar | `409` com a recusa, `Estado: … Rascunho` e sem `>Cancelar evento</button>`; `303` para a gestão; banco `draft`; publicar `303` e a gestão passa a ter um `>Cancelar evento</button>` |
| converte na própria requisição pendentes em cancelados e confirmados em estornados; recusados e o check-in não mudam (AC-F07-04) | `cancel-conversion` | lotação 10, R$ 40,00: K1, K2 `0001` e K3 `0002` pela vitrine; check-in de K1; K4 `0003` (vitrine) e K5 `0004` (`channel: 'api'`) pelo serviço com fator 1 | check-in `200` "Entrada liberada"; antes ⟨2; 2; 1; 6; R$ 80,00; 0⟩; `303` `…?aviso=cancelado` em menos de 10 s; logo depois, sem espera: K1 `refunded`/`checked_in` verdadeiro, K2 `refunded`, K3 `declined`, K4 e K5 `cancelled`, com `updated_at` igual ao do evento em K1, K2, K4, K5 (e diferente em K3); `GET /api/partner/tickets/{K5}` `200` `cancelled`; depois ⟨0; 0; 0; 0; R$ 0,00; 2⟩ |
| evento cancelado sai da vitrine e da página pública, recusa a compra da vitrine e tem 0 vagas (AC-F07-02, AC-F07-06) | `cancel-sales-closed` | lotação 3, R$ 30,00, sem vendas; vitrine, página pública e API antes; cancela; depois compra `0001` pela vitrine | antes: nome na vitrine, página pública `200` com `>Comprar ingresso</button>`, `availableSeats` 3; depois: vitrine sem o nome (visitante e participante), página pública `404` "Evento não encontrado" (visitante, participante e dono), compra `404` "Evento não disponível para compra", nenhum ingresso no evento, ausente de `GET /api/partner/events`, ⟨0; 0; 0; 0; R$ 0,00; 0⟩ |
| cancela a partir de uma gestão e de uma confirmação carregadas antes de novas compras (AC-F07-07) | `cancel-stale-page` | lotação 5, R$ 20,00; guarda a gestão e a confirmação; depois S1 `0001` (vitrine, espera) e S2 `0003` (API, serviço com fator 1) | `action` do botão "Cancelar evento" guardado = `/organizador/eventos/{id}/cancelar`; `action` de "Confirmar cancelamento" guardado = o mesmo; nenhum `type="hidden"`; `POST` desse `action` sem corpo → `303`; ingressos `refunded`, `cancelled` |
| Meus ingressos mostra estornado para o confirmado e cancelado para o pendente (AC-F07-08) | `cancel-my-tickets` | lotação 5, R$ 50,00: V1 `0001` pela vitrine (espera) e V2 `0003` pelo serviço com fator 1 (conta do participante); cancela; depois o prazo de V2 chega | antes: V1 "confirmado" e V2 "pendente", cada entrada com o nome do evento; depois: V1 "estornado" e V2 "cancelado"; depois do processamento do pagamento de V2: os mesmos |
| uma falha no meio desfaz o cancelamento inteiro (Error Handling do PRD) | `cancel-rollback` | lotação 5, R$ 30,00: F1 `0001` (espera) e F2 `0003` (serviço, fator 1); gatilho temporário `f07_falha` que lança erro ao estornar ingresso deste evento (A11), removido no `finally` | `500` "Algo deu errado. Tente de novo em instantes."; evento `published`; ingressos `confirmed`, `pending`; vitrine com o nome; sem o gatilho, novo `POST` → `303` e `refunded`, `cancelled` |
| outro organizador recebe 404 Evento não encontrado ao cancelar ou abrir a confirmação, sem nenhum dado, e nada muda (AC-F07-09) | `cancel-isolation` | evento do dono (lotação 4, R$ 30,00) com um confirmado; sessão de outro organizador: `POST` e `GET …/cancelar` | `404` "Evento não encontrado" nos dois, sem o nome, `data-metric`, "Cancelar evento" nem "Confirmar cancelamento"; banco `published` e ingresso `confirmed`; painel do dono ⟨1; 0; 0; 3; R$ 30,00; 0⟩ |
| participante recebe 403, visitante vai ao login e id mal formado ou inexistente responde 404, sem cancelar nada (AC-F07-09) | `cancel-isolation` (autorização: papel errado; autenticação: sem credencial e credencial inválida; não encontrado) | participante, sem cookie, cookie de sessão inexistente, `evt_invalido` e `evt_aaaaaaaaaaaaaaaa`, nos dois métodos | `403` "Acesso restrito a organizadores" sem o nome; `303` para `/entrar?next=%2Forganizador%2Feventos%2F{id}%2Fcancelar` (sem cookie e cookie inválido); `404` "Evento não encontrado" nos dois ids; banco `published` |

### `cancellationGateway.test.ts` — cancelamento × worker de pagamentos (R11)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| resposta tardia do gateway, aprovada ou recusada, não muda ingresso cancelado (AC-F07-05) | `cancel-late-gateway` | lotação 5, R$ 25,00: G1 `0001` pela vitrine (espera); L1 `0003` (vitrine) e L2 `0004` (API) pelo serviço com fator 1; cancela; prazo de L1 e L2 trazido para agora; espera os dois `processed_at` | `303`; L1 e L2 `cancelled` logo depois; depois do processamento: L1 `{cancelled, approved, processado}`, L2 `{cancelled, declined, processado}`, G1 `refunded`; `GET /api/partner/tickets/{L1}` e `GET /api/partner/tickets/{L2}` (o `0004` do canal da API) `200` exatamente `{ticketId, code, eventId, status: cancelled, checkedIn: false}`; ⟨0; 0; 0; 0; R$ 0,00; 1⟩ |
| com o fator do gate, o 0003 comprado pela API e cancelado continua cancelled depois do prazo do gateway (AC-F07-05) | `cancel-late-gateway` | lotação 3, R$ 25,00: `POST /api/partner/events/{id}/purchases` com `0003`; prazo segurado logo depois; cancela; prazo trazido para agora; espera o `processed_at` | `202` `pending`; prazo original entre 1,5 e 2,5 s (o fator 0,05 do gate); API `pending` e pagamento não processado antes; `303`; `cancelled` logo depois; depois do processamento `{cancelled, approved, processado}` e a API exatamente `{ticketId, code, eventId, status: cancelled, checkedIn: false}` |
| cancelamento e resposta do gateway ao mesmo tempo nunca deixam ingresso confirmado ou pendente em evento cancelado (R11) | `cancel-late-gateway` (corrida) | 10 rodadas, cada uma num evento novo de lotação 2, R$ 10,00: compra `0001` pelo serviço com fator 1; ao mesmo tempo, prazo trazido para agora e `POST …/cancelar`; espera o `processed_at` | `303` em todas; evento `cancelled`; ingresso `refunded` ou `cancelled`, nunca `confirmed` nem `pending`; painel ⟨0; 0; 0; 0; R$ 0,00; 1 se estornado, 0 se cancelado⟩; o diagnóstico conta quantas rodadas tiveram o worker antes |

### `cancellationCrossFeature.test.ts` — cadeias até o cancelamento (CANCEL-XF-01)

Helper do arquivo `runE3ThroughCancel()`: E3 (lotação 5, R$ 50,00); `availableSeats` antes; guarda a
gestão (página carregada antes); T5 pela API (`0003`) com o prazo segurado logo depois; T6 pela API
(`0001`), esperado `confirmed` pela API; passo 4 lido (T5 e T6 pela API, pagamento de T5 não processado,
`availableSeats`, painel, vitrine); cancela pelo `action` do botão "Cancelar evento" da página guardada
(`GET`) e pelo `action` de "Confirmar cancelamento" da confirmação (`POST`); T6 e T5 lidos pela API logo
depois do `303`, com o tempo desde o envio; a página do redirecionamento.

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| XF-15 (F02 → F07): depois do cancelamento, o evento sai da vitrine, continua em Meus eventos como Cancelado e a gestão não permite editar nem republicar | `xf15-showcase-management` | `runE3ThroughCancel()`; vitrine, página pública, "Meus eventos", gestão, `POST …/editar` (mesmos campos) e `POST …/publicar` | confirmação `200`, `303` `…?aviso=cancelado`; nome na vitrine antes e fora depois (visitante e participante); página pública `404` "Evento não encontrado"; o item de "Meus eventos" com o nome tem `<span class="status">Cancelado</span>`; gestão `200` sem "Salvar alterações" e `>Publicar</button>`, com `<dl class="details">`; `409` "Evento cancelado não pode ser editado" nos dois; banco `{cancelled, nome, 5, 5000}` |
| XF-16 (F03 → F07): passos 12 a 14 — em até 10 s T6 refunded e T5 cancelled; depois do prazo do gateway, T5 continua cancelled; vitrine em Meus ingressos | `xf16-gateway-statuses` | `runE3ThroughCancel()`; prazo de T5 trazido para agora; E3V (lotação 5, R$ 50,00) com V1 `0001` e V2 `0003` pela vitrine (prazo de V2 segurado), cancelado; depois o prazo de V2 chega | passo 4: T6 `confirmed`, T5 `pending`, pagamento não processado; logo depois do `303`: T6 `refunded`, T5 `cancelled`, menos de 10 s; depois do processamento: pagamento de T5 `{approved, processado}`, T5 `cancelled`, T6 `refunded`; V2 `pending` antes; "Meus ingressos": V1 "estornado" e V2 "cancelado" com o nome de E3V, e os mesmos depois do processamento de V2 |
| XF-17 (F04 → F07): depois do cancelamento, o evento sai de GET /api/partner/events, a compra pela API responde 404 event_not_available e a consulta mostra refunded e cancelled | `xf17-partner-api` | `runE3ThroughCancel()`; listagem; compra válida (`0001`); compra com cartão `123`; consultas de T6 e T5 | `availableSeats` 5 antes das compras e 3 no passo 4; depois, ausente; `404` com corpo exatamente `{"error":"event_not_available"}` e 2 ingressos no evento; `422` exatamente `{"error":"invalid_request"}`; T6 exatamente `{ticketId, code: C6, eventId, status: refunded, checkedIn: false}`; T5 exatamente `{…, status: cancelled, checkedIn: false}` |
| XF-18 (F05 → F07): no check-in do evento cancelado, C6 resulta em Evento cancelado e um código inexistente em Ingresso inválido para este evento | `xf18-checkin-cancelled` | outro evento publicado com um confirmado; `runE3ThroughCancel()`; check-in de C6, C5, `ZZZZZZZZ` e do código do outro evento | `200` "Evento cancelado" (C6, com um `name="codigo"` na página), `200` "Evento cancelado" (C5), `200` "Ingresso inválido para este evento" (os outros dois); nenhum `checked_in` em E3 nem no outro evento |
| XF-19 (F06 → F07): depois do cancelamento de E3, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1 | `xf19-dashboard-cancelled` | `runE3ThroughCancel()`; prazo de T5 trazido para agora | passo 4 ⟨1; 1; 0; 3; R$ 50,00; 0⟩; página do redirecionamento ⟨0; 0; 0; 0; R$ 0,00; 1⟩, Receita `R$` + U+0020 + `0,00` e nenhum U+00A0 na página; depois do processamento de T5, ⟨0; 0; 0; 0; R$ 0,00; 1⟩ |

## 2. Query growth

O projeto não tem contador de consultas (`GATES.md`, "Contador de consultas"): nenhum teste de
crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); modelo de convenções: os testes de
  integração da F05 e da F06 (`checkin.test.ts`, `dashboard.test.ts`, `dashboardCrossFeature.test.ts`)
  — títulos e comentários em pt-BR, identificadores em inglês, helpers do próprio arquivo para comprar,
  esperar o worker e ler o painel.
- Limpeza (D7): o banco dos gates é descartável (`tmpfs`, apagado no fim de cada `npm run gates`) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste". Nenhuma remoção de registro
  por teste; cada teste cria as próprias contas (`createUser`), os próprios eventos
  (`createPublishedEvent`, nome com marcador único) e lê só os próprios ingressos. O único objeto de
  esquema criado, o gatilho `f07_falha` e a sua função (spec, A11), é removido num `finally` (conferido
  na execução vermelha: 0 gatilhos e 0 funções no fim).
- Estado posto direto no banco, como a spec permite (seção 7): só o prazo dos pagamentos
  (`payments.due_at`, segurado ou antecipado) e o gatilho temporário de falha. Eventos e ingressos
  chegam a cada estado pelas ações reais.
- Desvio da spec (A10 e seção 7), pedido pelo orquestrador: a spec deixava a cadeia pela API (XF-16,
  `runE3ThroughCancel`) e o teste "com o fator do gate, o 0003 comprado pela API…" dependerem de
  cancelar dentro de 1,5 s do `0003` com o fator 0,05, e de esperar "pelo menos 2,25 s da compra". Aqui o
  prazo do pagamento é segurado logo depois da compra e trazido para `now()` depois do cancelamento;
  o teste do fator do gate ainda confere que o prazo original era de 1,5 a 2,5 s. O mesmo vale para V2
  (vitrine) em XF-16.
- Categorias que não se aplicam (V2): validação de campos (a ação não tem campo; um teste confere que
  campos quaisquer no formulário são ignorados); entrada hostil (nenhum texto livre); crescimento de
  consultas (sem contador). O id do caminho de outro formato (`evt_invalido`) é o caso de tipo errado;
  o segmento vazio (`/organizador/eventos//cancelar`) não chega à rota (o app responde `404`), então
  não é caso da rota.
- Não coberto, sem linha de `unhandled input`: um corpo JSON mal formado no `POST …/cancelar` é
  recusado pelo parser do Fastify antes da rota, com `400` e a página "Não foi possível entender o
  envio. Volte e tente de novo." (o tratamento comum a toda rota HTML do app; o evento não muda). A
  interface só envia formulários.

## 4. Execution

| Lote | Comando | Testes (rodaram / passaram / falharam) | Execução vermelha (E5) |
|---|---|---|---|
| 1 (`cancellation.test.ts`, 12 testes) | `npm run gates -- test-integration test/integration/cancellation.test.ts` | 1ª: 12 / 11 / 1 ("participante recebe 403…": o helper tratava `undefined` como a sessão do dono — corrigido no teste, `cookie: null` = sem sessão); 2ª: 12 / 12 / 0 | uma asserção invertida em cada teste: 12 rodaram, exatamente os 12 vermelhos na asserção invertida (linhas 228, 271, 286, 307, 333, 394, 424, 455, 471, 506, 534, 541); linha temporária no `after` conferiu 0 gatilhos e 0 funções `f07_falha` no fim; restaurado da cópia fora do repositório e rodado de novo: 12 / 12 / 0 |
| 2 (`cancellationGateway.test.ts` e `cancellationCrossFeature.test.ts`, 8 testes) | `npm run gates -- test-integration test/integration/cancellationGateway.test.ts test/integration/cancellationCrossFeature.test.ts` | 8 / 8 / 0 | uma asserção invertida em cada teste: 8 rodaram, exatamente os 8 vermelhos na asserção invertida (`cancellationCrossFeature.test.ts` linhas 302, 331, 374, 411, 435; `cancellationGateway.test.ts` linhas 175, 207, 231); restaurado das cópias e rodado de novo: 8 / 8 / 0, com o diagnóstico da corrida "worker antes do cancelamento (refunded): 1; cancelamento antes (cancelled): 9" |
| Suíte inteira (depois dos lotes 1 e 2) | `npm run gates -- test-integration` | 263 / 263 / 0 | — |
| 3 (o corpo do POST é ignorado, 1 teste, acrescentado a `cancellation.test.ts`) | `npm run gates -- test-integration test/integration/cancellation.test.ts` | 13 / 13 / 0 | estado esperado trocado para `published`: 13 rodaram, só ele vermelho, na asserção invertida (linha 310); restaurado e rodado de novo: 13 / 13 / 0 |
| Suíte inteira (depois do lote 3) | `npm run gates` (todos os gates) | 264 / 264 / 0 (e `test-unit` 182 / 182 / 0) | — |
| 4 (escrita dirigida do passo 6.3: a vitrine depois da confirmação em "GET …/cancelar mostra a confirmação…" e a consulta de L2 pela API em "resposta tardia do gateway…"; 2 testes estendidos) | `npm run gates -- test-integration test/integration/cancellation.test.ts test/integration/cancellationGateway.test.ts` | 16 / 16 / 0 | as duas asserções novas invertidas (`!includes` do nome; `status: confirmed` em L2): 16 rodaram, exatamente os 2 vermelhos na asserção invertida (`cancellation.test.ts` linha 275, `cancellationGateway.test.ts` linha 183); restaurado das cópias e rodado de novo: 16 / 16 / 0 |
| Suíte inteira (depois do lote 4, verificação final do `implement-feature`, 1ª, com a stack do `up` no ar) | `npm run gates` (todos os gates) | 264 / 264 / 0 (e `test-unit` 182 / 182 / 0) | — (diagnóstico da corrida: 0 rodadas com o worker antes, 10 com o cancelamento antes) |
| Suíte inteira (depois do lote 4, verificação final do `implement-feature`, 2ª, com a stack parada) | `npm run gates` (todos os gates) | 264 / 264 / 0 (e `test-unit` 182 / 182 / 0) | — (diagnóstico da corrida: 0 / 10) |
