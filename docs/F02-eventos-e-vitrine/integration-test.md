# Checklist de testes de integração — F02 Eventos e vitrine

Escrito pela skill `integration-test-writer` em modo autônomo (despachada pelo `implement-feature`),
contra `spec.md` e `contract.md` desta pasta.

**Despacho 1 (estágio 2, 2026-12-05):** rotas da área do organizador em `src/events/routes.ts` (com
`service.ts` e `repository.ts` por trás) — superfícies `ORG-EVENTS-01` e `ISOLATION-01` do contrato
(Test-suite hint: integration), critério a critério, valor a valor, e o `XF-01`. Arquivos:
`test/integration/events.test.ts` e `test/integration/eventsIsolation.test.ts`; ajuste de um teste da
F01 em `test/integration/access.test.ts`. A vitrine e a página pública (`SHOWCASE-01`) são do estágio 3.

**Despacho 2 (estágio 3, 2026-12-05):** vitrine e página pública em `src/showcase/routes.ts` (com
`findOnSaleEvent` e `listOnSaleEvents` de `src/events/repository.ts`) — superfície `SHOWCASE-01`,
critério a critério. Arquivo: `test/integration/showcase.test.ts`. As linhas do despacho 1 ficaram como
estavam.

## 1. Tests

### `events.test.ts` — `POST /organizador/eventos`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| cria o evento em rascunho e redireciona para a página de gestão dele | `event-create-draft`, `management-page` / AC-F02-01 | form válido (`2030-03-10T20:30`, Bar do Zé, 2, `100,00`) | `303` `Location: /organizador/eventos/evt_<16>?aviso=criado`; linha: dono da sessão, nome, local, 2, 10000, `draft`, `2030-03-10T23:30Z`; GET → `200`, `<h1>` com o nome, "Evento criado como rascunho.", "Estado: Rascunho", os 5 campos com `value`, "Salvar alterações" e "Publicar" |
| ignora estado e dono enviados no corpo: nasce rascunho do organizador da sessão | integridade (spec 5) | form + `status=published` + `organizer_id=<outro>` | linha `draft` do organizador da sessão |
| com a data de ontem responde 422 "A data de início precisa estar no futuro" e não grava | `event-create-past-date` / AC-F02-02 | `inicio` = ontem 21:00 | `422`, mensagem junto do campo; 0 eventos com o nome |
| com lotação 0, 2.5 ou abc responde 422 com a mensagem de lotação e não grava | `event-invalid-capacity` / AC-F02-03 (limite e tipo) | `lotacao` `0`, `2.5`, `abc` | `422` e "A lotação precisa ser um número inteiro maior ou igual a 1" nos três; 0 eventos |
| com preço 0, -10 ou abc responde 422 com a mensagem de preço e não grava | `event-invalid-price` / AC-F02-03 (limite e tipo) | `preco` `0`, `-10`, `abc` | `422` e "O preço precisa ser maior que zero" nos três; 0 eventos |
| com nome, data e local vazios mostra as três mensagens e mantém lotação e preço digitados | `event-invalid-fields` (campo faltando) | `nome`, `inicio`, `local` vazios; `37`, `123,45` | `422`; "Informe o nome do evento", "Informe a data e hora de início", "Informe o local"; `value="37"` e `value="123,45"` |
| aceita o preço como "150", "150,00" e "150.00" e grava 15000 centavos nos três | `price-formats` / AC-F02-07 | três criações | `price_cents` 15000 nos três; gestão com `value="150,00"` |
| acima dos limites (nome com 121, lotação 100001, preço 100000,01) mostra as mensagens de máximo | limites (spec 5) | nome 121 caracteres, `100001`, `100000,01` | `422`; as três mensagens de máximo; 0 eventos |

### `events.test.ts` — entradas hostis e de outro tipo

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| guarda HTML e SQL do nome e do local como texto e os mostra escapados | entrada hostil | nome `<script>alert(1)</script> <hex>`, local `'; DROP TABLE events; --` | criado; linha com os textos exatos; gestão sem `<script>alert(1)</script>` cru, com `&lt;script&gt;…` e `value="&#39;; DROP TABLE events; --"` |
| com o campo nome repetido (chega como lista) responde 422 "Informe o nome do evento" | tipo errado | `nome=Show+A&nome=Show+B` (corpo cru) | `422`, mensagem de nome |

### `events.test.ts` — `GET /organizador/eventos/novo`, `GET /organizador`, `GET /organizador/eventos/:id`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| mostra o formulário com os cinco campos e o botão "Criar evento" | spec 5 (Novo evento) | GET | `200`; `<h1>Novo evento</h1>`; `action="/organizador/eventos"`; rótulos Nome, Data e hora de início, Local, Lotação, Preço (R$); `datetime-local`; botão "Criar evento" |
| lista o evento criado com link para a gestão, a data formatada e o estado "Rascunho" | `management-page` (lista) | evento criado | item com `<a href="/organizador/eventos/<id>">nome</a>`, `10/03/2030 20:30`, "Rascunho" |
| sem eventos mostra "Você ainda não tem eventos." e o link "Novo evento" | lista vazia | organizador novo | `200`; texto e link exatos |
| lista os três estados pela data de início: Publicado, Rascunho e Cancelado | `cancelled-locked` (lista), ordem | maio rascunho, abril publicado, junho cancelado (banco) | itens na ordem abril/maio/junho com "Publicado", "Rascunho", "Cancelado" |
| em evento publicado mostra "Estado: Publicado", o link "Ver na vitrine" e nenhum "Publicar" | `event-publish` (gestão) | publicado | `200`; estado; `<a href="/eventos/<id>">Ver na vitrine</a>`; "Salvar alterações"; sem "Publicar" |
| em evento cancelado mostra "Estado: Cancelado" e os dados só para leitura, sem formulário | `cancelled-locked` (gestão) | `status = cancelled` (banco) | `200`; estado; nenhum `<form`; sem "Salvar alterações"/"Publicar"; `10/03/2030 20:30`, local, `2`, `R$ 100,00` |
| com id inexistente, sem o formato evt_ ou com byte NUL responde 404 "Evento não encontrado" | não encontrado | `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | `404` e "Evento não encontrado" nos três (nunca `500`) |
| ignora um aviso desconhecido no endereço, sem repeti-lo na página | entrada hostil (`aviso`) | `?aviso=<b>xyz</b>` | `200`; nenhum `class="notice"`; `xyz` ausente |

### `events.test.ts` — `POST /organizador/eventos/:id/editar` e `…/publicar`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| salva os novos valores do rascunho e volta à gestão com "Alterações salvas." | `event-edit` / AC-F02-06 | os 5 campos novos (`2030-07-15T19:45`, Teatro, 4, `120,00`) | `303` `?aviso=salvo`; linha com os novos valores, `2030-07-15T22:45Z`, 12000, `draft`; GET com o aviso e os `value` |
| com a data de ontem responde 422 "A data de início precisa estar no futuro" e não muda nada | `event-edit-past-date` / AC-F02-02 | `inicio` = ontem | `422`, mensagem; linha igual à de antes (inclusive `updated_at`) |
| em evento publicado aceita preço 150,00 e lotação 3, mostra "Alterações salvas." e continua publicado | `event-edit-published` / AC-F02-06 | publicado; `150,00`, `3` | `303` `?aviso=salvo`; 15000, 3, `published`; GET com "Alterações salvas." e "Estado: Publicado" (despacho 3) |
| com lotação 0 e preço abc responde 422 com as duas mensagens, mantém o digitado e não muda nada | validação na edição | `0`, `abc` | `422`; as duas mensagens; `value="0"`, `value="abc"`; linha igual |
| em evento cancelado responde 409 "Evento cancelado não pode ser editado", com campos válidos ou não | `cancelled-locked` (ordem: cancelado antes de campo) | `cancelled`; form válido e com lotação `0` | `409` e a mensagem nos dois; linha igual |
| com id inexistente ou sem o formato evt_ responde 404 "Evento não encontrado" (editar) | não encontrado | `evt_aaaaaaaaaaaaaaaa`, `qualquer` | `404` e a mensagem |
| publica o rascunho e volta à gestão com "Evento publicado." | `event-publish` / AC-F02-05, AC-F02-06 | rascunho | `303` `?aviso=publicado`; `published`; GET com o aviso |
| em evento já publicado volta à gestão sem aviso e sem mudar nada | `event-publish` (de novo) | publicado | `303` `Location: /organizador/eventos/<id>`; linha igual (inclusive `updated_at`) |
| em evento cancelado responde 409 "Evento cancelado não pode ser editado" e não muda nada (publicar) | `cancelled-locked` | `cancelled` | `409` e a mensagem; linha igual |
| com id inexistente ou sem o formato evt_ responde 404 "Evento não encontrado" (publicar) | não encontrado | `evt_aaaaaaaaaaaaaaaa`, `qualquer` | `404` e a mensagem |

### `eventsIsolation.test.ts` — `ISOLATION-01` e `XF-01`

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| "Meus eventos" de outro organizador não lista o evento do dono | `isolation-list` / AC-F02-08 | B em `/organizador` | `200`; sem nome, local, `123,45`, `value="37"`, `>37<` nem o id |
| a página de gestão do evento alheio responde 404 "Evento não encontrado" sem nenhum dado dele | `isolation-management-page` / AC-F02-08 | B em `/organizador/eventos/<idA>` | `404`; a mensagem; nenhum dado do evento (título incluído) |
| editar o evento alheio responde 404 "Evento não encontrado", com campos válidos ou não, e nada muda | `isolation-actions` / AC-F02-09 (dono antes de campo) | B, form válido e com lotação `0` | `404` nos dois, sem dados; linha igual |
| publicar o evento alheio responde 404 "Evento não encontrado" e ele continua rascunho | `isolation-actions` / AC-F02-09 | B `POST …/publicar` | `404`; linha igual, `draft` |
| participante recebe 403 "Acesso restrito a organizadores" na gestão, ao editar e ao publicar, sem dados | `isolation-participant-visitor` / AC-F02-10 (autorização) | participante: GET, POST editar, POST publicar | `403` nos três, a mensagem, sem dados; linha igual |
| visitante é levado ao login na gestão, ao editar e ao publicar, e nada muda | `isolation-participant-visitor` / AC-F02-10 (autenticação) | sem cookie | `303` para `/entrar?next=<caminho codificado>` nos três; linha igual |
| participante e visitante não criam evento: 403 e 303, e nada é gravado | autorização e autenticação de `POST /organizador/eventos` | form válido | `403`; `303` `/entrar?next=%2Forganizador%2Feventos`; 0 eventos com o nome |
| o organizador A da seed chega a "Meus eventos" com o próprio evento; o participante da seed e o visitante não | `xf01-seed-organizer` / XF-01 | `seed(pool)`; logins de `organizador.a@` e `participante@catraca.local` | A: `303 /organizador`, lista com o evento e "Rascunho"; P: `403` na lista e na gestão, sem dados; visitante: `303 /entrar?next=%2Forganizador` e `303` na gestão |

### `showcase.test.ts` — `SHOWCASE-01` (despacho 2)

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| não mostra o evento em rascunho para o visitante | `draft-hidden` / AC-F02-04 | rascunho; `GET /` sem cookie | `200`; sem o nome nem o id |
| mostra o evento publicado com link, data e hora, local e preço "R$ 100,00" | `showcase-published` / AC-F02-05 | publicado (`2030-03-10T20:30`, Bar do Zé, `100,00`) | item com `<a href="/eventos/<id>">nome</a>`, `10/03/2030 20:30`, Bar do Zé, `R$ 100,00` |
| ordena pela data de início: o evento de data anterior vem antes, mesmo criado depois | `showcase-order` | publicado 02/02/2031, depois 01/01/2031; `GET /` como participante | os dois na vitrine; o de 01/01 antes |
| não mostra o evento cancelado | `cancelled-hidden` | publicado → `cancelled` (banco) | `200`; sem o nome |
| continua mostrando o evento publicado cuja data de início já passou | `past-event-listed` | publicado → `starts_at` ontem (banco) | item na vitrine; página pública `200` |
| mostra o nome com HTML escapado | entrada hostil | nome `<b>Show</b> <hex>` | `200`; sem o HTML cru; `&lt;b&gt;Show&lt;/b&gt;` |
| mostra nome, data e hora, local e preço do evento publicado | `showcase-published` (página pública) / AC-F02-05 | `GET /eventos/<id>` | `200`; `<h1>` nome; `10/03/2030 20:30`, Bar do Zé, `R$ 100,00` |
| responde 404 "Evento não encontrado" sem dados para rascunho (inclusive ao dono) e cancelado | `draft-hidden`, `cancelled-hidden` / AC-F02-04 | rascunho sem cookie e com o dono; cancelado sem cookie | `404`, a mensagem e sem o nome nos três |
| responde 404 "Evento não encontrado" para id inexistente, sem o formato evt_ ou com byte NUL | `public-page-unknown` | `evt_aaaaaaaaaaaaaaaa`, `qualquer`, `%00` | `404` e a mensagem nos três (nunca `500`) |

### `access.test.ts` (F01) — teste ajustado

| Teste | Objetivo | Entrada | Status e resposta esperados |
|---|---|---|---|
| organizador passa pela guarda: rota inexistente da área responde 404 "Página não encontrada" | guarda da F01 (rota inexistente da área) | `GET /organizador/rota-inexistente` (antes: `/organizador/eventos/evt_x`, que agora é a página de gestão) | `404`, "Página não encontrada" |

## 2. Query growth

O perfil do projeto não declara contador de consultas (`GATES.md`, "Contador de consultas"):
nenhum teste de crescimento e nenhum resultado registrado.

## 3. Notes

- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript executado direto pelo
  Node 24, `node:test` + `node:assert/strict`).
- Perfil tirado do `GATES.md` (suíte `integration`, `npm run gates -- test-integration <arquivo>`,
  helpers `startTestApp`, `createUser`, `loginCookie`, `request`). Sem regras de teste escritas; segui as
  convenções dos testes da F01 (títulos e comentários em pt-BR, identificadores em inglês).
- **Limpeza (regra D7):** o banco dos gates é descartável (`tmpfs`, `down -v` ao fim de cada execução) e a
  política de dados do `GATES.md` diz "Não há limpeza manual por teste": nenhum teste remove o que criou.
  Cada evento tem marcador único (nome `Evento <hex>`, `Segredo <hex>`, local `Local Secreto <hex>`), e
  cada conta vem de `createUser` (`uniqueEmail()`). Nas rodadas vermelhas, a prova de limpeza é que
  nenhum container do projeto compose daquela execução (`<pasta>-gates-<pid>`) ficou em `docker ps -a`.
- **Helpers no próprio arquivo:** a spec (seção 7) previa `test/support/events.ts`; as regras desta skill
  proíbem acrescentar ao suporte compartilhado da suíte, então `createEvent`, `publish`, `readEvent`,
  `setStatus`, `localDateTime` e `createSecretEvent` ficam nos arquivos de teste, sem `assert` (lançam
  `Error`), para que a inversão das rodadas vermelhas não os alcance.
- Estados que a interface da F02 não alcança (`cancelled`) são postos direto no banco (`setStatus`), como a
  spec manda; a F07 cobre o cancelamento de ponta a ponta.
- As contas da seed só aparecem no teste do `XF-01`, depois de `seed(pool)`; nenhum teste as altera. O
  evento criado ali pertence ao organizador A da seed, no banco descartável dos gates.
- Datas: as entradas usam datas fixas em 2030 (valores esperados escritos à mão: `20:30` em São Paulo =
  `23:30Z`) e "ontem" calculado a partir do relógio, só como entrada.
- Categorias que não se aplicam:
  - `GET /organizador` e `GET /organizador/eventos/novo`: sem entrada para validar e sem id (não
    encontrado não se aplica); autenticação e autorização são da guarda da F01, cobertas em
    `access.test.ts` e, para as rotas desta feature, em `eventsIsolation.test.ts`.
  - `POST …/publicar`: sem corpo para validar (tipo errado, campo faltando e limites não se aplicam).
  - Entrada hostil nos campos tipados (data, lotação, preço): coberta pelos casos de tipo errado (`abc`).
- Vitrine e página pública (despacho 2): rotas públicas, sem papel exigido — autenticação e autorização
  não se aplicam (o teste de ordem usa a sessão de um participante e os demais, nenhuma, e a resposta é a
  mesma); sem corpo para validar. A vitrine nunca é afirmada vazia: o banco dos gates é compartilhado
  pelos arquivos da execução, então cada teste procura o próprio evento (V4).
- Ramo não coberto: o motivo `capacity` de `sendRefusal` (`src/events/routes.ts`) só é alcançado quando
  `capacityEditError` devolve uma mensagem, o que a F02 nunca faz (sem ingressos); a F03 cobre esse ramo.

## 4. Execution

- Lote 1 (8 testes, `POST /organizador/eventos`): `npm run gates -- test-integration test/integration/events.test.ts`
  → 8 executados, 8 passaram. Vermelho (todas as asserções invertidas): 8 executados, 8 falharam, 8
  `ERR_ASSERTION`; nenhum container de gates sobrou. Restaurado da cópia: 8 passaram.
- Lote 2 (8 testes, entradas hostis, `novo`, lista, gestão publicada e cancelada): mesma seleção → 16
  executados, 16 passaram. Vermelho (só as linhas do lote): 16 executados, 8 passaram (lote 1), 8
  falharam — exatamente os do lote, 8 `ERR_ASSERTION`; nenhum container sobrou. Restaurado: 16 passaram.
- Lote 3 (12 testes, não encontrado, aviso, editar, publicar): mesma seleção → 28 executados, 28
  passaram. Vermelho (só as linhas do lote): 28 executados, 16 passaram, 12 falharam — exatamente os do
  lote, 12 `ERR_ASSERTION`; nenhum container sobrou. Restaurado: 28 passaram.
- Lote 4 (8 testes, isolamento e XF-01): `npm run gates -- test-integration test/integration/eventsIsolation.test.ts`
  → 8 executados, 8 passaram. Vermelho: 8 executados, 8 falharam, 8 `ERR_ASSERTION`; nenhum container
  sobrou. Restaurado: 8 passaram.
- Ajuste da F01 (lote de um): `npm run gates -- test-integration test/integration/access.test.ts` → 17
  executados, 17 passaram. Vermelho (só o teste ajustado: status e mensagem invertidos): 17 executados,
  16 passaram, 1 falhou — "organizador passa pela guarda: rota inexistente da área responde 404
  'Página não encontrada'", 1 `ERR_ASSERTION`. Restaurado: 17 passaram.
- Suíte inteira: `npm run gates -- test-integration` → 121 executados (85 anteriores + 36 desta rodada),
  121 passaram, 0 falharam, `duration_ms` 9238.
- Despacho 2, lote 1 (9 testes, vitrine e página pública; resto de 1 junto ao lote de 8):
  `npm run gates -- test-integration test/integration/showcase.test.ts` → 9 executados, 9 passaram.
  Vermelho (todas as asserções invertidas): 9 executados, 9 falharam, 9 `ERR_ASSERTION`; nenhum container
  de gates sobrou. Restaurado da cópia: 9 passaram.
- Despacho 2, suíte inteira (dentro de `npm run gates`): 130 executados, 130 passaram, 0 falharam,
  `duration_ms` 9522.
- Despacho 3 (escrita dirigida na verificação final do `implement-feature`: o critério
  `event-edit-published` cita "Alterações salvas.", que o teste não conferia): o teste de edição de
  evento publicado ganhou o `Location` com `?aviso=salvo` e a leitura da gestão com o aviso e o estado.
  Lote de um: `npm run gates -- test-integration test/integration/events.test.ts` → 28 executados, 28
  passaram. Vermelho (só esse teste invertido): 28 executados, 27 passaram, 1 falhou — ele, 1
  `ERR_ASSERTION`. Restaurado: 28 passaram.
