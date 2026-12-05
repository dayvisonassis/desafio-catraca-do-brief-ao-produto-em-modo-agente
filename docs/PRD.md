# Catraca

## 1. Executive Summary

A Catraca é uma plataforma de venda de ingressos para eventos pequenos — shows em bar, workshops e
meetups. Organizadores (contas criadas pela seed) cadastram os próprios eventos, publicam, operam o
check-in na porta, acompanham um painel de vendas e, se preciso, cancelam o evento. Participantes
criam a própria conta, compram ingressos na vitrine e acompanham os ingressos em "Meus ingressos".
Parceiros externos vendem os mesmos ingressos por uma API autenticada por chave.

O valor central é a **consistência entre as partes do produto**: a mesma regra de vagas vale na
vitrine e na API, inclusive sob compras simultâneas; o cancelamento chega ao check-in, ao painel, à
vitrine e à API ao mesmo tempo; a receita conta só o que foi de fato pago, com o preço vigente em
cada compra. A primeira versão do produto falhou exatamente nesses encontros, e esta versão é
especificada a partir deles.

Em alto nível: cada compra (vitrine ou API) passa por um único serviço que reserva a vaga de forma
atômica, cria o ingresso como pendente e responde na hora; um gateway de pagamento simulado responde
de forma assíncrona, conforme o final do cartão, e o ingresso passa a confirmado ou recusado. O
produto inteiro sobe com um único comando a partir de um clone limpo, com a seed carregada, e roda
no modo simulado sem nenhuma chave de pagamento.

## 2. Problem and Opportunity

### The Problem

**Features que funcionam sozinhas e quebram juntas**
- Na primeira tentativa, evento cancelado continuava deixando gente entrar no check-in.
- O painel somava estorno como receita: o organizador via um faturamento que não existia.
- Cada parte foi dada como pronta na própria sessão; nenhuma verificação exercitava a cadeia inteira.

**Venda acima da lotação**
- Num pico de vendas, um show de 100 lugares vendeu 112 ingressos (12% acima da lotação).
- Cada ingresso a mais vira reembolso, fila na porta e desgaste com o público e com a casa.
- O problema só aparece com compras simultâneas — teste manual de uma compra por vez não o revela.

**Pagamento lento segura a compra e a vaga**
- O gateway leva de 2 a 40 segundos para responder; esperar a resposta dentro da compra trava a
  tela e a requisição do parceiro.
- Sem uma regra clara, a vaga de um pagamento pendente ora conta, ora não conta, e a lotação erra
  para os dois lados.
- Resposta do gateway que chega depois de um cancelamento pode "ressuscitar" um ingresso.

**Organizadores pequenos sem uma ferramenta simples**
- Controle por planilha e lista impressa: check-in lento e sem proteção contra ingresso repetido.
- Sem painel confiável, o organizador não sabe quantos confirmados, check-ins e estornos tem.
- Mudança de preço no meio da venda bagunça a conta da receita.

**Parceiros vendendo por fora**
- Revenda sem integração leva a dupla contagem de vagas entre canais.
- Sem um contrato fixo de API, cada parceiro integra de um jeito e quebra a cada mudança.

### The Opportunity

- **Encontros entre features** → um único serviço de compra para vitrine e API, cancelamento que
  atua sobre todas as superfícies na mesma operação, e critérios de aceite que verificam cada
  encontro de ponta a ponta (bloco Cross-Feature Integration).
- **Lotação** → reserva de vaga atômica no banco e uma prova automatizada: 30 compras simultâneas
  num evento de 5 lugares resultam em exatamente 5 aceitas, repetido em eventos novos.
- **Pagamento lento** → compra responde na hora como pendente e já ocupa vaga; o gateway responde
  depois, cada pagamento no seu próprio prazo; a transição de status só acontece a partir de
  pendente.
- **Organizadores pequenos** → página de gestão por evento com edição, publicação, check-in com
  mensagens exatas, painel com seis números e cancelamento irreversível.
- **Parceiros** → API de contrato fixo (três rotas, campos, status HTTP e códigos de erro
  imutáveis), autenticada por chave, contando nas mesmas vagas, painel, check-in e cancelamento da
  vitrine.

## 3. Target Audience

### Primary Users

**Organizador de eventos pequenos**
- Produz shows em bar, workshops ou meetups de 10 a algumas centenas de lugares.
- Precisa criar o evento em minutos, abrir as vendas, fazer o check-in na porta e saber quanto
  vendeu e recebeu.
- Não se cadastra pelo produto: recebe a conta pela seed da plataforma.

**Participante**
- Compra um ingresso por vez, pelo celular ou computador, com cartão.
- Quer ver o status do pagamento e o código do ingresso para apresentar na entrada.
- Recarrega a página para ver o status novo; não espera atualização em tempo real.

**Visitante**
- Ainda não tem conta ou não entrou; navega pela vitrine para ver os eventos à venda.
- Ao tentar comprar, é levado ao login ou ao cadastro.
- Nunca acessa a área de organizador.

**Parceiro (sistema externo)**
- Plataforma de terceiros que revende ingressos dos eventos publicados.
- Integra pela API de parceiros, autenticado por uma chave no cabeçalho `X-Api-Key`.
- Precisa de um contrato estável e de respostas sem espera pelo gateway.

### Behavioral Profile

- Todos usam o produto em sessões curtas e objetivas (comprar, conferir, registrar entrada).
- Esperam mensagens claras e textos sempre iguais para cada situação.
- Confiam nos números: lotação, status e receita precisam bater entre todas as telas e a API.

## 4. Objectives

### Product Objectives

1. **Garantir a lotação** em qualquer canal e sob compras simultâneas.
2. **Responder a compra sem esperar o gateway** e refletir a resposta do pagamento dentro do prazo.
3. **Propagar o cancelamento** a todas as superfícies do produto, de forma irreversível.
4. **Dar ao organizador números confiáveis** de vendas, check-ins, vagas, receita e estornos.
5. **Subir e verificar o produto sem depender de ninguém**, com um único comando.

### Success Metrics

| Objetivo | Métrica | Condição de medição |
|---|---|---|
| Garantir a lotação | 0 ingressos acima da lotação; exatamente 5 respostas `202` e 25 `409` | 30 compras simultâneas pela API num evento de lotação 5, repetidas em pelo menos 10 eventos novos |
| Responder sem esperar o gateway | 100% das compras respondidas como pendentes antes da resposta do gateway; 100% dos cartões final 0001 confirmados em até 5 s | compras pela vitrine e pela API no modo padrão |
| Propagar o cancelamento | 100% dos ingressos convertidos (confirmado → estornado, pendente → cancelado) em até 10 s; 0 mudanças de status depois de resposta tardia do gateway | evento com um pagamento rápido aprovado e um lento pendente, cancelado antes de 30 s |
| Números confiáveis | 100% dos seis números do painel iguais ao estado dos ingressos | todos os cenários do Fluxo do avaliador |
| Subir sem depender de ninguém | 1 comando para subir, 1 para derrubar, 1 para os gates; 0 passos manuais | clone limpo numa pasta vazia, em Linux ou macOS com Docker, Git e Node.js LTS |

## 5. User Stories

### F01. Fundação: plataforma, harness e contas
- Como avaliador, quero subir o produto com um único comando a partir de um clone limpo, para conferir tudo sem passos manuais.
- Como avaliador, quero derrubar tudo com um comando e subir de novo sem erro, para repetir os testes do zero.
- Como avaliador, quero rodar os gates com um comando, para saber se a `main` está íntegra.
- Como visitante, quero criar uma conta de participante com nome, e-mail e senha, para poder comprar ingressos.
- Como participante ou organizador, quero entrar com e-mail e senha e sair quando quiser, para usar o produto com a minha conta.
- Como organizador, quero usar a conta que a seed criou para mim, porque não há cadastro de organizador.

### F02. Eventos e vitrine
- Como organizador, quero criar um evento com nome, data e hora de início, local, lotação e preço, para começar a vendê-lo.
- Como organizador, quero que o evento nasça como rascunho e só apareça ao público quando eu publicar.
- Como organizador, quero editar o evento, inclusive depois de publicado, para corrigir data, lotação ou preço.
- Como organizador, quero uma página de gestão com endereço próprio para cada evento, onde opero tudo sobre ele.
- Como organizador, quero ver só os meus eventos, e que nenhum outro organizador veja os meus.
- Como visitante, quero ver na vitrine os eventos publicados, com data, local e preço.

### F03. Compra de ingressos e gateway simulado
- Como participante, quero comprar um ingresso na vitrine informando o número do cartão, e receber a resposta na hora.
- Como participante, quero ver em "Meus ingressos" o evento, o status e o código de cada ingresso que comprei.
- Como participante, quero saber que os ingressos acabaram quando não houver vaga, em vez de ficar esperando.
- Como sistema, quero processar a resposta do gateway de cada pagamento no seu próprio prazo, para confirmar ou recusar o ingresso e liberar a vaga na recusa.
- Como organizador, quero que a lotação nunca fique abaixo das vagas ocupadas e que um novo preço valha só para as compras seguintes.

### F04. API de parceiros
- Como parceiro, quero listar os eventos à venda com as vagas disponíveis, para oferecê-los aos meus clientes.
- Como parceiro, quero comprar um ingresso informando o e-mail do comprador e o cartão, e receber o ingresso pendente na hora.
- Como parceiro, quero consultar um ingresso pelo id, para acompanhar o status e o check-in.
- Como parceiro, quero erros com status HTTP e códigos fixos, para tratar cada caso no meu sistema.

### F05. Check-in
- Como organizador, quero informar o código de um ingresso na página de gestão e ver uma mensagem clara, para liberar ou barrar a entrada.
- Como organizador, quero que um ingresso já usado, não confirmado ou de outro evento seja barrado com a mensagem certa.

### F06. Painel do evento
- Como organizador, quero ver no painel do evento quantos ingressos estão confirmados, pendentes e estornados, quantos check-ins já houve e quantas vagas restam.
- Como organizador, quero ver a receita somando só o que foi pago, com o preço de cada compra.

### F07. Cancelamento de evento
- Como organizador, quero cancelar um evento publicado, de forma irreversível, para encerrar as vendas.
- Como participante, quero ver meu ingresso como estornado ou cancelado quando o evento for cancelado.
- Como sistema, quero que nenhuma resposta tardia do gateway mude ingressos de um evento cancelado.

## 6. Functionalities

### F01. Fundação: plataforma, harness e contas

**Consumes:**
- Nenhum.

**Provides:**
- Sessão autenticada com a identidade (id, nome, e-mail) e o papel (organizador ou participante) da conta (used by F02, F03)
- Guarda de acesso da área de organizador: só sessão com papel organizador entra (used by F02)
- Contas da seed: organizador A, organizador B e o participante, com credenciais fixas (used by F02)
- Chave de parceiro fixa e a verificação do cabeçalho `X-Api-Key` (used by F04)

**Capabilities:**
- Comandos do harness, na raiz: `npm run up` (sobe containers, banco, migrações e seed e só termina quando o produto responde), `npm run down` (encerra tudo que o `up` iniciou), `npm run gates` (roda typecheck quando houver, lint, build e os testes automatizados) e `npm run seed` (roda a seed de novo).
- Máquina-alvo: Linux ou macOS com Docker, Git e Node.js LTS. Qualquer runtime além do Node roda em container. Os scripts do harness usam só Node (módulos nativos) ou `sh` POSIX.
- Clone limpo: nenhum `.env` obrigatório (valores padrão no compose), nenhum `npm install` manual, nenhum arquivo versionado alterado pelo `up` ou pelos gates.
- `$WEB` (produto) e `$API` (API de parceiros) são origens em `localhost` (esquema, host e porta, sem `/api` e sem barra final), com portas configuráveis por variável de ambiente e valores padrão documentados no README. Sem `container_name` nem `name:` fixos no compose.
- Seed idempotente com exatamente estas contas: organizador A `organizador.a@catraca.local`, organizador B `organizador.b@catraca.local`, participante `participante@catraca.local`, todos com a senha `catraca123`. Chave de parceiro fixa `catraca-parceiro-local`. Rodar a seed de novo não duplica contas nem muda senhas ou a chave.
- Gates: passam com a stack no ar ou parada, não usam as portas do `up`, encerram todo container que iniciarem (mesmo em falha) e instalam sozinhos o que precisam (`npm ci`).
- Modo padrão sem nenhuma chave de pagamento nem variável de ambiente de gateway.
- Cadastro de participante: nome (1 a 100 caracteres), e-mail válido e único (até 254 caracteres), senha com no mínimo 6 caracteres, guardada com hash. Todo cadastro cria conta de participante; não existe cadastro de organizador.
- Login único (mesma tela) para participante e organizador; sessão por cookie HTTP-only; logout encerra a sessão.
- Área de organizador sob `/organizador`: visitante é levado ao login; participante recebe "Acesso restrito a organizadores", sem nenhum dado de evento.
- `.gitattributes` com `* text=auto eol=lf` e `*.png binary`; formatadores e linters ignoram `docs/**/avaliacoes/**`.
- README com como rodar, endereços, credenciais da seed e chave de parceiro; `AGENTS.md` com os comandos.

**Experience:**
- Cabeçalho comum em todas as páginas: link "Vitrine"; para visitante, "Entrar" e "Criar conta"; para participante, "Meus ingressos" e "Sair"; para organizador, "Meus eventos" e "Sair".
- `/cadastro`: campos Nome, E-mail e Senha, botão "Criar conta". Sucesso: conta criada, sessão iniciada e redirecionamento à vitrine.
- `/entrar`: campos E-mail e Senha, botão "Entrar". Organizador vai para `/organizador`; participante vai para a vitrine (ou para a página de onde veio, se foi mandado ao login ao tentar comprar).
- "Sair" encerra a sessão e leva à vitrine como visitante.

**Error Handling:**
- E-mail ou senha incorretos no login: "E-mail ou senha inválidos" (mesma mensagem para os dois casos).
- Cadastro com e-mail já usado: "Este e-mail já está cadastrado".
- Cadastro com campo inválido: mensagem junto do campo ("Informe seu nome", "Informe um e-mail válido", "A senha precisa ter pelo menos 6 caracteres").
- Participante abrindo `/organizador/...`: "Acesso restrito a organizadores", sem dados de evento.
- `npm run up` com porta ocupada: falha com mensagem que nomeia a porta e a variável que a muda.

### F02. Eventos e vitrine

**Consumes:**
- F01: sessão autenticada com a identidade e o papel do organizador; guarda de acesso da área de organizador; contas de organizador A e B da seed.

**Provides:**
- Eventos com id, nome, data e hora de início, local, lotação, preço atual, estado (rascunho, publicado, cancelado) e organizador dono (used by F03, F04, F05, F06, F07)
- Vitrine pública e a página pública de cada evento publicado e não cancelado (used by F03, F07)
- Página de gestão de cada evento, com endereço próprio e verificação de dono no backend (used by F05, F06, F07)
- Edição do evento (data, local, lotação e preço), com o ponto de validação da lotação (used by F03, F07)

**Capabilities:**
- Campos do evento: nome (1 a 120 caracteres), data e hora de início, local (1 a 200 caracteres), lotação (inteiro de 1 a 100.000) e preço em reais (maior que zero, até R$ 100.000,00), guardado em centavos.
- O campo de preço aceita "150", "150,00" e "150.00"; valores com mais de duas casas decimais são recusados.
- A data de início precisa estar no futuro **ao criar e ao editar** (R01).
- Todo evento nasce como rascunho. Publicar muda o estado para publicado. O estado cancelado existe no modelo e é atingido pela F07.
- Só evento publicado e não cancelado aparece na vitrine e tem página pública; rascunho e cancelado respondem "Evento não encontrado" (R02).
- Evento publicado continua editável (nome, data, local, lotação e preço).
- IDs de evento são strings com prefixo `evt_` e parte aleatória.
- Datas exibidas no fuso America/Sao_Paulo, no formato "05/12/2026 21:00".
- Cada organizador vê e opera só os próprios eventos; a verificação de dono vale em toda rota de leitura e de ação da área de organizador (R13).

**Experience:**
- `/` (vitrine): lista dos eventos publicados e não cancelados, ordenados pela data de início, com nome, data e hora, local e preço ("R$ 100,00"); cada item abre a página pública do evento.
- `/eventos/{id}` (página pública): nome, data e hora, local e preço. A área de compra é da F03.
- `/organizador` ("Meus eventos"): eventos do organizador logado, com nome, data, estado ("Rascunho", "Publicado", "Cancelado") e link para a gestão; botão "Novo evento".
- `/organizador/eventos/novo`: formulário com Nome, Data e hora de início, Local, Lotação e Preço (R$); botão "Criar evento". Sucesso leva à página de gestão do evento criado, em rascunho.
- `/organizador/eventos/{id}` (página de gestão): estado do evento, formulário de edição com botão "Salvar alterações" e, em rascunho, botão "Publicar". As seções de check-in (F05), painel (F06) e cancelamento (F07) entram nesta página.
- Organizador B (ou qualquer organizador que não é o dono) abrindo a gestão de um evento alheio vê "Evento não encontrado", sem nome, números nem ingressos.

**Error Handling:**
- Data no passado ao criar ou editar: "A data de início precisa estar no futuro"; nada é salvo.
- Lotação inválida (não inteira ou menor que 1): "A lotação precisa ser um número inteiro maior ou igual a 1".
- Preço inválido (zero, negativo ou mal formado): "O preço precisa ser maior que zero".
- Ação sobre evento alheio (editar ou publicar pelo endereço direto ou pela requisição): resposta "Evento não encontrado", sem alterar nada.
- Publicar um evento já publicado: nada muda e a página mostra o estado "Publicado".

### F03. Compra de ingressos e gateway simulado

**Consumes:**
- F01: sessão autenticada com a identidade do participante, para vincular a compra à conta.
- F02: eventos com id, lotação, preço atual e estado; vitrine e página pública do evento; edição do evento, com o ponto de validação da lotação.

**Provides:**
- Serviço único de compra: validação do cartão, reserva atômica de vaga, criação do ingresso pendente com código e preço pago (used by F04)
- Ingressos com id, código, evento, status, check-in (sim ou não), preço pago, canal (vitrine ou API) e comprador (used by F04, F05, F06, F07)
- Cálculo de vagas ocupadas e vagas disponíveis do evento (used by F04, F06)
- Processamento assíncrono do gateway simulado, com transição de status só a partir de pendente (used by F04, F07)
- Página "Meus ingressos" com evento, rótulo do status e código (used by F07)

**Capabilities:**
- Cada compra é de um ingresso (R06). Na vitrine, só participante logado compra, informando apenas o número do cartão.
- Cartão: exatamente 16 dígitos; fora disso a compra é recusada **antes de criar o ingresso**.
- Vagas ocupadas = ingressos pendentes + confirmados; vagas disponíveis = lotação − ocupadas; em evento cancelado, zero (R05).
- A reserva de vaga e a criação do ingresso são uma operação atômica no banco: as vagas ocupadas nunca passam da lotação, nem com compras simultâneas (R07). A prova é um teste automatizado dos gates, por HTTP, contra o mesmo motor de banco e a mesma configuração do `up`.
- A compra nasce pendente, já ocupa vaga e é respondida sem esperar o gateway (R06).
- Gateway simulado, conforme o final do cartão: `0001` aprovado em 2 a 5 s; `0002` recusado em 2 a 5 s; `0003` aprovado em 30 a 40 s; `0004` recusado em 30 a 40 s; qualquer outro final recusado em 2 a 5 s.
- O status final aparece dentro do prazo, contando a latência do processamento: final `0001` confirmado em até 5 s depois da resposta da compra; finais `0003` e `0004` pendentes por pelo menos 30 s e resolvidos antes de 45 s. Os atrasos rápidos são sorteados entre 2 e 4 s, e o processamento varre os pagamentos vencidos a cada 100 ms.
- Cada pagamento é registrado no banco com o seu prazo e processado de forma independente e em paralelo: um cartão lento nunca atrasa outro, e 30 pagamentos pendentes se resolvem juntos.
- Um pagamento pendente sobrevive a `down`/`up`: depois de subir, ele recebe a resposta do gateway.
- Aprovado → confirmado; recusado → recusado e a vaga é liberada (R08). A transição só acontece se o ingresso ainda estiver pendente.
- Os atrasos podem ser encurtados só por uma variável de ambiente usada no comando dos testes; o `up` nunca a define.
- Código do ingresso: 8 caracteres alfanuméricos maiúsculos (sem `0`, `O`, `1` e `I`), único no sistema, como `K7Q2M9XA` (R09). IDs de ingresso são strings com prefixo `tkt_`.
- Cada ingresso guarda o preço vigente no momento da compra; mudança de preço vale só para as compras feitas depois dela (R03).
- A edição de lotação recusa valor menor que as vagas ocupadas e aceita aumento (R03).
- Sem limite de ingressos por participante.

**Experience:**
- Página pública do evento (`/eventos/{id}`), com vaga disponível: para visitante, botão "Entrar para comprar", que leva ao login e volta à página; para participante, campo "Número do cartão" (16 dígitos) e botão "Comprar ingresso".
- Compra aceita: o participante é levado a "Meus ingressos", com o novo ingresso como "pendente" e a mensagem "Compra registrada. Aguardando o pagamento."
- Sem vaga: no lugar da compra aparece "Ingressos esgotados" (vitrine e página do evento). Se a última vaga acabar entre o carregamento e o envio, a resposta à tentativa é "Ingressos esgotados" e nenhum ingresso é criado (R07).
- `/meus-ingressos`: lista dos ingressos do participante, do mais recente para o mais antigo, com nome do evento, data, status com o rótulo exato ("pendente", "confirmado", "recusado", "cancelado", "estornado") e código. Recarregar a página mostra o status atual.
- Edição de lotação abaixo das vagas ocupadas, na página de gestão: "A lotação não pode ficar menor que as vagas ocupadas (2)", com o número atual.

**Error Handling:**
- Cartão sem 16 dígitos: "O número do cartão precisa ter 16 dígitos"; nenhum ingresso é criado.
- Sem vaga: "Ingressos esgotados"; nenhum ingresso é criado.
- Evento que deixou de estar à venda entre o carregamento e o envio: "Evento não disponível para compra"; nenhum ingresso é criado.
- Falha ao gravar a compra: "Não foi possível registrar a compra. Tente de novo."; a vaga não fica reservada.
- Gateway processado para ingresso que não está mais pendente: nada muda (ver F07).

### F04. API de parceiros

**Consumes:**
- F01: chave de parceiro fixa e a verificação do cabeçalho `X-Api-Key`.
- F02: eventos com id, nome, data e hora de início, preço atual e estado.
- F03: serviço único de compra; ingressos com id, código, evento, status e check-in; vagas disponíveis do evento; processamento assíncrono do gateway simulado.

**Provides:**
- Rota de listagem de eventos à venda, rota de compra e rota de consulta de ingresso, com o contrato fixo (used by F07)
- Ingressos vendidos pelo canal API, sem vínculo com conta de participante (used by F06, F07)

**Capabilities:**
- Contrato fixo: campos, status HTTP e códigos de erro abaixo não mudam. IDs são strings. As respostas têm exatamente os campos do contrato.
- Toda rota exige `X-Api-Key` com a chave da seed. Sem cabeçalho ou com chave inválida: `401` `{"error":"unauthorized"}`. A API autentica só pela chave: não passa por CSRF, sessão, rate limit nem redirecionamento de login.
- `GET /api/partner/events` → `200`, array no topo com os eventos publicados e não cancelados: `{"id","name","startsAt","priceCents","availableSeats"}`. `startsAt` em ISO 8601 com fuso (`2026-12-05T21:00:00-03:00`), `priceCents` inteiro com o preço atual, `availableSeats` igual às vagas disponíveis (R05). Evento esgotado continua na lista com `availableSeats: 0`.
- `POST /api/partner/events/{eventId}/purchases` com `{"buyerEmail","cardNumber"}` → `202` `{"ticketId","code","status":"pending"}`, sem esperar o gateway.
- Erros da compra, verificados nesta ordem depois da chave: corpo inválido (campo faltando, e-mail mal formado ou cartão sem 16 dígitos) → `422` `{"error":"invalid_request"}`; evento inexistente, em rascunho ou cancelado → `404` `{"error":"event_not_available"}`; sem vaga → `409` `{"error":"sold_out"}`.
- `GET /api/partner/tickets/{ticketId}` → `200` `{"ticketId","code","eventId","status","checkedIn"}` para ingresso de qualquer canal; `status` em `pending`, `confirmed`, `declined`, `cancelled` ou `refunded`; `checkedIn` booleano. Inexistente → `404` `{"error":"ticket_not_found"}`.
- As compras pela API usam o mesmo serviço de compra da vitrine e valem para lotação, painel, check-in e cancelamento exatamente como as da vitrine. O mesmo `buyerEmail` pode comprar várias vezes; a compra não aparece em "Meus ingressos" de nenhuma conta.
- Sob 30 compras simultâneas, toda resposta é `202` ou `409`, nunca `5xx` nem `429`.

**Experience:**
- O parceiro lista os eventos, escolhe um com `availableSeats` maior que zero, compra com o e-mail do comprador e o cartão, guarda o `ticketId` e o `code` e consulta o ingresso até o status deixar de ser `pending`.
- Todas as respostas são JSON (`Content-Type: application/json`).

**Error Handling:**
- Sem `X-Api-Key` ou com chave errada, em qualquer rota: `401` `{"error":"unauthorized"}`.
- Corpo inválido: `422` `{"error":"invalid_request"}`, mesmo que o evento não exista; nenhum ingresso é criado.
- Evento inexistente, rascunho ou cancelado: `404` `{"error":"event_not_available"}`.
- Sem vaga: `409` `{"error":"sold_out"}`; nenhum ingresso é criado.
- Ingresso inexistente: `404` `{"error":"ticket_not_found"}`.

### F05. Check-in

**Consumes:**
- F02: página de gestão com verificação de dono; estado do evento (inclusive cancelado).
- F03: ingressos com código, evento, status e check-in.

**Provides:**
- Registro de check-in nos ingressos (check-in = sim) (used by F06)
- Verificação de check-in com as mensagens e a ordem da R10, inclusive "Evento cancelado" (used by F07)

**Capabilities:**
- O organizador dono informa um código; a primeira situação verdadeira, nesta ordem, define a mensagem (R10):
  1. o código não existe ou é de outro evento → "Ingresso inválido para este evento";
  2. o evento está cancelado → "Evento cancelado";
  3. o ingresso não está confirmado → "Ingresso não confirmado";
  4. o ingresso já passou pelo check-in → "Ingresso já utilizado";
  5. nenhuma das anteriores → "Entrada liberada", e o ingresso passa a ter check-in.
- A busca do código é restrita ao evento da página: código de outro evento é inválido mesmo que seja válido lá.
- O código digitado passa por `trim` e é comparado em maiúsculas.
- O campo de check-in continua disponível em evento cancelado, e a lista vale como está.
- O registro de "Entrada liberada" é atômico: duas leituras simultâneas do mesmo código liberam no máximo uma entrada.
- Vale para ingressos de qualquer canal (vitrine ou API).

**Experience:**
- Seção "Check-in" na página de gestão: campo "Código do ingresso" e botão "Registrar entrada".
- Depois do envio, a mensagem aparece em destaque logo abaixo do campo, com o texto exato da lista, e o campo fica limpo para o próximo código.

**Error Handling:**
- Código vazio: "Informe o código do ingresso"; nada é registrado.
- Check-in em evento alheio (pela página ou pela requisição direta): "Evento não encontrado"; nada é registrado.
- Leitura repetida do mesmo código: "Ingresso já utilizado"; o check-in não é registrado de novo.

### F06. Painel do evento

**Consumes:**
- F02: página de gestão com verificação de dono; lotação do evento.
- F03: ingressos com status e preço pago; vagas disponíveis do evento.
- F04: ingressos vendidos pelo canal API.
- F05: registro de check-in nos ingressos.

**Provides:**
- Painel do evento com os seis números (used by F07)

**Capabilities:**
- Conta as vendas da vitrine e da API, com exatamente estes rótulos (R12):
  - "Confirmados": ingressos confirmados, inclusive os que já passaram pelo check-in;
  - "Pendentes": ingressos pendentes;
  - "Check-ins": ingressos confirmados que já passaram pelo check-in;
  - "Vagas disponíveis": conforme a R05;
  - "Receita": soma do valor pago pelos ingressos confirmados, com o preço vigente no momento de cada compra, no formato "R$ 350,00" (espaço comum, inclusive "R$ 0,00");
  - "Estornados": ingressos estornados.
- Recusados, cancelados, estornados e pendentes não entram na receita.
- Os números são calculados a cada carregamento da página; recarregar basta para ver o estado novo.

**Experience:**
- Seção "Painel" na página de gestão, com os seis rótulos e os números ao lado, sempre na mesma ordem: Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados.
- Evento sem vendas mostra zeros e "R$ 0,00".

### F07. Cancelamento de evento

**Consumes:**
- F02: estado do evento; vitrine e página pública; página de gestão com verificação de dono; edição do evento.
- F03: ingressos com status; processamento assíncrono do gateway simulado; página "Meus ingressos".
- F04: rotas de listagem, compra e consulta da API; ingressos vendidos pelo canal API.
- F05: verificação de check-in com a ordem da R10.
- F06: painel do evento.

**Provides:**
- Nenhum.

**Capabilities:**
- O organizador dono pode cancelar um evento publicado; rascunho não tem a ação. O cancelamento é irreversível (R11).
- O cancelamento é uma operação única, numa transação que trava o evento: marca o evento como cancelado, converte os pendentes em cancelados e depois os confirmados em estornados. Tudo acontece na própria requisição, bem antes do limite de 10 s.
- Depois do cancelamento: o evento sai da vitrine e da listagem da API; compras pela vitrine e pela API são recusadas (API: `404` `{"error":"event_not_available"}`); vagas disponíveis = 0; o evento não pode ser editado nem republicado, nem pela interface nem por requisição direta.
- Resposta do gateway que chegue depois não muda o status de nenhum ingresso do evento (R11).
- A ação funciona a partir de uma página de gestão carregada antes de novas compras (sem bloqueio por versão).
- O check-in continua disponível e responde "Evento cancelado" para códigos do evento, conforme a ordem da R10.

**Experience:**
- Seção "Cancelamento" na página de gestão de evento publicado: botão "Cancelar evento" e confirmação na própria página ("Confirmar cancelamento"), sem caixa de diálogo do navegador.
- Depois de confirmar: a página mostra o estado "Cancelado" e a mensagem "Evento cancelado"; o formulário de edição e o botão "Publicar" deixam de aparecer; o painel mostra os números atualizados.
- Em "Meus ingressos", os ingressos do evento aparecem como "estornado" (eram confirmados) ou "cancelado" (eram pendentes).

**Error Handling:**
- Cancelar evento em rascunho ou já cancelado: "Só eventos publicados podem ser cancelados"; nada muda.
- Editar ou publicar evento cancelado (por requisição direta): "Evento cancelado não pode ser editado"; nada muda.
- Cancelar evento alheio: "Evento não encontrado"; nada muda.
- Falha no meio do cancelamento: a transação inteira é desfeita; o evento continua publicado e os ingressos ficam como estavam.

## 7. Out of Scope

**Implantação e ambiente**
- Deploy e qualquer ambiente além do local.

**Pagamentos e comunicação**
- Gateway de pagamento real; o estorno é só um status, sem movimentação de dinheiro.
- E-mail e notificações de qualquer tipo.

**Plataformas e interface**
- App mobile.
- Qualidade visual: nenhum critério avalia design.
- Atualização em tempo real: recarregar a página para ver o status novo basta.

**Contas**
- Cadastro de organizador pelo produto (as contas vêm da seed).
- Recuperação de senha, edição de perfil e exclusão de conta.
- Gestão de chaves de parceiro pela interface (a chave é fixa).

**Ingressos e eventos**
- Mais de um ingresso por compra e mapa de assentos.
- Cancelamento ou transferência de ingresso pelo participante.
- Exclusão de evento e reativação de evento cancelado.
- Encerramento automático de eventos depois da data de início.

**Fuso horário**
- Tratamento de fusos: o produto usa America/Sao_Paulo; o fluxo usa datas com pelo menos um dia de folga.

## 8. Dependency Graph

| # | Feature | Priority | Dependencies |
|---|---------|----------|--------------|
| F01 | Fundação: plataforma, harness e contas | 1 | Nenhuma |
| F02 | Eventos e vitrine | 1 | F01 |
| F03 | Compra de ingressos e gateway simulado | 1 | F01, F02 |
| F04 | API de parceiros | 1 | F01, F02, F03 |
| F05 | Check-in | 1 | F02, F03 |
| F06 | Painel do evento | 1 | F02, F03, F04, F05 |
| F07 | Cancelamento de evento | 1 | F02, F03, F04, F05, F06 |

As dependências de F06 e F07 são diretas e intencionais: o painel conta as vendas da API e os
check-ins (R12), e o cancelamento tem efeitos definidos na vitrine, na API, no check-in e no painel
(R11) — cada encontro é verificado por um critério do bloco Cross-Feature Integration.

### Foundation Features
These features set up shared project infrastructure. In a greenfield project they must be implemented sequentially before or alongside any feature that depends on them:
- **F01 Fundação: plataforma, harness e contas** — cria a stack e o projeto, os containers, o banco e as migrações, os comandos `up`/`down`/`gates`/`seed`, a seed, os gates, a autenticação com papéis e a guarda da área de organizador.

### Execution Waves
Features within the same wave can be built in parallel. A wave starts only after every feature in earlier waves is complete.

**Note:** Foundation features (see "Foundation Features" above) cannot run in parallel in a greenfield project even if they appear together in a wave — they share scaffolding files and must be implemented sequentially until the base is in place.

- **Wave 1**: F01
- **Wave 2**: F02
- **Wave 3**: F03
- **Wave 4**: F04, F05
- **Wave 5**: F06
- **Wave 6**: F07

A Wave 4 é a wave implementada em paralelo: F04 e F05, cada uma na sua branch e worktree, integradas à `main` por PRs.

### Priority levels
- **1** = Essential — product does not work without it
- **2** = Important — significant value addition
- **3** = Desirable — incremental improvement

```mermaid
graph TD
  F01[Fundação] --> F02[Eventos]
  F01 --> F03[Compra]
  F02 --> F03
  F01 --> F04[API parceiros]
  F02 --> F04
  F03 --> F04
  F02 --> F05[Check-in]
  F03 --> F05
  F02 --> F06[Painel]
  F03 --> F06
  F04 --> F06
  F05 --> F06
  F02 --> F07[Cancelamento]
  F03 --> F07
  F04 --> F07
  F05 --> F07
  F06 --> F07
```

## 9. Acceptance Criteria

### F01. Fundação: plataforma, harness e contas
- [ ] `AC-F01-01` Num clone limpo, em pasta vazia, `npm run up` deixa o produto acessível em `$WEB`, com a seed carregada, sem nenhum outro passo (sem `npm install` manual e sem criar `.env`), e nenhum arquivo versionado é alterado.
- [ ] `AC-F01-02` Depois de `npm run down`, nenhuma porta que o `up` abriu responde e `docker ps` não lista nenhum container do projeto.
- [ ] `AC-F01-03` Depois de `npm run down`, `npm run up` sobe de novo sem erro, inclusive na seed, e as credenciais da seed e a chave de parceiro continuam funcionando; `npm run seed` rodado duas vezes seguidas não dá erro nem duplica contas.
- [ ] `AC-F01-04` `npm run gates` passa e roda testes automatizados, tanto com a stack no ar quanto com ela parada, e não deixa container do projeto rodando ao terminar.
- [ ] `AC-F01-05` O produto sobe no modo simulado sem nenhuma chave de pagamento nem variável de ambiente de gateway.
- [ ] `AC-F01-06` A seed cria exatamente dois organizadores (`organizador.a@catraca.local`, `organizador.b@catraca.local`) e um participante (`participante@catraca.local`), todos com a senha `catraca123`, e os três entram com essas credenciais.
- [ ] `AC-F01-07` Um visitante cria uma conta de participante em `/cadastro` com nome, e-mail e senha de pelo menos 6 caracteres, fica logado e consegue sair e entrar de novo; e-mail repetido é recusado com "Este e-mail já está cadastrado".
- [ ] `AC-F01-08` Login com senha errada ou e-mail inexistente mostra "E-mail ou senha inválidos"; não existe forma de criar conta de organizador pelo produto.
- [ ] `AC-F01-09` Visitante que abre um endereço da área de organizador é levado ao login, e participante logado recebe "Acesso restrito a organizadores", sem nenhum dado de evento (R13).
- [ ] `AC-F01-10` O README traz os pré-requisitos, os comandos de subir, derrubar e gates, os endereços `$WEB` e `$API` (só a origem) e as credenciais da seed e a chave de parceiro; o `AGENTS.md` tem os mesmos comandos e o `CLAUDE.md` aponta para ele.

### F02. Eventos e vitrine
- [ ] `AC-F02-01` O organizador A cria um evento com nome, data e hora de início no mês seguinte, local, lotação 2 e preço R$ 100,00; o evento é criado como rascunho e abre na sua página de gestão (R01, R02, R04).
- [ ] `AC-F02-02` Criar um evento com a data de ontem é rejeitado com "A data de início precisa estar no futuro", e editar um evento para uma data no passado também é rejeitado (R01).
- [ ] `AC-F02-03` Lotação 0, lotação não inteira e preço zero ou negativo são rejeitados com as mensagens de lotação e de preço; nada é salvo (R01).
- [ ] `AC-F02-04` Deslogado, a vitrine não mostra o evento em rascunho e a página pública dele responde "Evento não encontrado" (R02).
- [ ] `AC-F02-05` Depois de publicar, o evento aparece na vitrine com nome, data e hora, local e preço "R$ 100,00", e a página pública abre (R02).
- [ ] `AC-F02-06` Cada evento tem uma página de gestão com endereço próprio (`/organizador/eventos/{id}`), onde o organizador edita e publica; evento publicado continua editável (R04).
- [ ] `AC-F02-07` O campo de preço aceita "150", "150,00" e "150.00" e grava R$ 150,00 nos três casos (R01).
- [ ] `AC-F02-08` Logado como organizador B, a lista "Meus eventos" não mostra eventos do organizador A, e abrir o endereço da página de gestão de um evento de A mostra "Evento não encontrado", sem nome, números nem ingressos (o id no endereço não conta) (R13).
- [ ] `AC-F02-09` Editar ou publicar um evento de A com a sessão de B, por requisição direta, é recusado e nada muda (R13).
- [ ] `AC-F02-10` Logado como o participante da seed, e depois deslogado, o endereço da página de gestão de um evento de A não exibe nenhum dado do evento (R13).

### F03. Compra de ingressos e gateway simulado
- [ ] `AC-F03-01` O participante compra um evento publicado na vitrine com o cartão `4000000000000001`; a resposta chega antes da resposta do gateway e "Meus ingressos" mostra o ingresso como "pendente", com o nome do evento e o código (R06, R09).
- [ ] `AC-F03-02` Com o cartão final `0001`, recarregando "Meus ingressos", o ingresso aparece como "confirmado" em até 5 segundos depois da resposta da compra (R08).
- [ ] `AC-F03-03` Com os finais `0002` e `0009`, o ingresso fica "recusado" entre 2 e 5 segundos; com `0003`, fica "pendente" por pelo menos 30 segundos e "confirmado" antes de 45; com `0004`, fica "pendente" por pelo menos 30 segundos e "recusado" antes de 45 (R08).
- [ ] `AC-F03-04` Um número de cartão sem 16 dígitos é recusado com "O número do cartão precisa ter 16 dígitos" e nenhum ingresso é criado (R06).
- [ ] `AC-F03-05` "Meus ingressos" lista só os ingressos do participante logado, cada um com evento, status com o rótulo exato e código; o código tem 8 caracteres e é único entre todos os ingressos (R09).
- [ ] `AC-F03-06` Num evento de lotação 2, uma compra pendente reduz as vagas disponíveis para 1; quando o gateway recusa, as vagas disponíveis voltam a 2 (R05, R06, R08).
- [ ] `AC-F03-07` Sem vaga disponível, a vitrine e a página do evento exibem "Ingressos esgotados" no lugar da compra, e uma tentativa enviada de uma página carregada antes recebe "Ingressos esgotados" sem criar ingresso (R07).
- [ ] `AC-F03-08` Um teste automatizado dos gates dispara 30 compras simultâneas, por HTTP, num evento de lotação 5 e confere exatamente 5 aceitas e 25 recusadas por falta de vaga, repetindo em pelo menos 3 eventos novos; as vagas ocupadas nunca passam da lotação (R07).
- [ ] `AC-F03-09` Com um pagamento `0003` pendente, um pagamento `0001` feito logo depois é confirmado em até 5 segundos: um cartão lento não atrasa outro (R08).
- [ ] `AC-F03-10` Num evento com 2 vagas ocupadas, reduzir a lotação para 1 é rejeitado com "A lotação não pode ficar menor que as vagas ocupadas (2)", e aumentar para 3 é aceito (R03).
- [ ] `AC-F03-11` Depois de mudar o preço de R$ 100,00 para R$ 150,00, os ingressos comprados antes continuam com o valor pago de R$ 100,00 e as compras seguintes registram R$ 150,00 (R03).
- [ ] `AC-F03-12` Um ingresso pendente quando a stack é derrubada recebe a resposta do gateway depois de `npm run up` e deixa de ser pendente (R08).
- [ ] `AC-F03-13` Um visitante que clica em "Entrar para comprar" é levado ao login e volta à página do evento depois de entrar (R06).

### F04. API de parceiros
- [ ] `AC-F04-01` As três rotas, sem o cabeçalho `X-Api-Key` e com uma chave errada, respondem `401` com `{"error":"unauthorized"}`.
- [ ] `AC-F04-02` `GET /api/partner/events` responde `200` com um array de objetos com exatamente `id`, `name`, `startsAt` (ISO 8601 com fuso), `priceCents` (inteiro) e `availableSeats`, só para eventos publicados e não cancelados (R02, R05).
- [ ] `AC-F04-03` `POST /api/partner/events/{id}/purchases` com e-mail e cartão válidos responde `202` com `ticketId`, `code` e `"status":"pending"`, sem esperar o gateway (R06).
- [ ] `AC-F04-04` Corpo com campo faltando, e-mail mal formado ou `"cardNumber":"123"` responde `422` com `{"error":"invalid_request"}`, mesmo para evento inexistente, e não cria ingresso.
- [ ] `AC-F04-05` Compra de evento inexistente ou em rascunho responde `404` com `{"error":"event_not_available"}` (R02).
- [ ] `AC-F04-06` Compra sem vaga disponível responde `409` com `{"error":"sold_out"}` e não cria ingresso (R07).
- [ ] `AC-F04-07` `GET /api/partner/tickets/{ticketId}` responde `200` com exatamente `ticketId`, `code`, `eventId`, `status` e `checkedIn` (booleano) para ingresso de qualquer canal; um `ticketId` inexistente responde `404` com `{"error":"ticket_not_found"}` (R09).
- [ ] `AC-F04-08` Em duas rodadas, cada uma num evento novo de lotação 5, 30 compras simultâneas pela API resultam em exatamente 5 respostas `202` e 25 respostas `409`, sem nenhuma `5xx` ou `429` (R07).
- [ ] `AC-F04-09` O mesmo `buyerEmail` compra mais de uma vez com sucesso, e a compra pela API não aparece em "Meus ingressos" de nenhuma conta.

### F05. Check-in
- [ ] `AC-F05-01` Na página de gestão, o código de um ingresso confirmado e sem check-in resulta em "Entrada liberada", e o ingresso passa a ter check-in (R10).
- [ ] `AC-F05-02` O mesmo código informado de novo resulta em "Ingresso já utilizado" (R10).
- [ ] `AC-F05-03` O código de um ingresso pendente e o de um ingresso recusado resultam em "Ingresso não confirmado" (R10).
- [ ] `AC-F05-04` O código `ZZZZZZZZ` resulta em "Ingresso inválido para este evento" (R10).
- [ ] `AC-F05-05` O código de um ingresso confirmado de outro evento resulta em "Ingresso inválido para este evento" e não registra check-in em nenhum evento (R10).
- [ ] `AC-F05-06` Testes automatizados cobrem a ordem da lista da R10 em cada combinação (código inexistente ou de outro evento, evento cancelado, ingresso não confirmado, já utilizado), inclusive o evento cancelado respondendo "Evento cancelado" antes de "Ingresso não confirmado" e de "Ingresso já utilizado" (R10).
- [ ] `AC-F05-07` O código digitado com espaços nas pontas ou em minúsculas é reconhecido (R10).

### F06. Painel do evento
- [ ] `AC-F06-01` A página de gestão mostra o painel com exatamente os rótulos "Confirmados", "Pendentes", "Check-ins", "Vagas disponíveis", "Receita" e "Estornados", cada um com o seu número (R12).
- [ ] `AC-F06-02` "Confirmados" inclui os confirmados que já passaram pelo check-in, "Check-ins" conta só confirmados com check-in, "Pendentes" conta os pendentes e "Vagas disponíveis" segue a R05 (R05, R12).
- [ ] `AC-F06-03` A "Receita" soma só o valor pago pelos ingressos confirmados, no formato "R$ 350,00", e mostra "R$ 0,00" quando não há confirmados; pendentes, recusados, cancelados e estornados não entram (R12).
- [ ] `AC-F06-04` Com dois ingressos confirmados comprados a R$ 100,00 e um comprado depois da mudança de preço para R$ 150,00, a "Receita" é "R$ 350,00" (R03, R12).
- [ ] `AC-F06-05` Um evento sem vendas mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis igual à lotação, Receita "R$ 0,00" e Estornados 0 (R12).

### F07. Cancelamento de evento
- [ ] `AC-F07-01` O organizador dono cancela um evento publicado pela página de gestão, com confirmação na própria página; o estado passa a "Cancelado" e não há como reverter (R11).
- [ ] `AC-F07-02` Depois do cancelamento, o evento sai da vitrine e a página pública responde "Evento não encontrado" (R02, R11).
- [ ] `AC-F07-03` A página de gestão de evento cancelado não oferece edição nem publicação, e editar ou publicar por requisição direta é recusado com "Evento cancelado não pode ser editado" (R11).
- [ ] `AC-F07-04` Em até 10 segundos do cancelamento, os ingressos confirmados ficam estornados e os pendentes ficam cancelados (R11).
- [ ] `AC-F07-05` Um ingresso pendente com cartão final `0003`, cancelado junto com o evento, continua cancelado depois de passados 45 segundos da compra (R11).
- [ ] `AC-F07-06` As vagas disponíveis de um evento cancelado são 0 (R05, R11).
- [ ] `AC-F07-07` O cancelamento funciona a partir de uma página de gestão carregada antes de novas compras no evento (R11).
- [ ] `AC-F07-08` Em "Meus ingressos", o participante vê o ingresso do evento cancelado como "estornado" (se estava confirmado) ou "cancelado" (se estava pendente) (R09, R11).
- [ ] `AC-F07-09` Evento em rascunho não oferece a ação de cancelar, e cancelar um evento alheio é recusado com "Evento não encontrado" (R11, R13).

### Cross-Feature Integration
- [ ] `XF-01` (F01 → F02) O organizador A entra com a credencial da seed e chega a "Meus eventos" com os próprios eventos; o participante da seed e o visitante não acessam a área de organizador nem a página de gestão de nenhum evento (R13).
- [ ] `XF-02` (F01 → F03) Uma conta de participante criada pela interface compra um evento na vitrine com o cartão `4000000000000001`, e o ingresso aparece em "Meus ingressos" dessa conta com evento, status e código, primeiro "pendente" e em até 5 segundos "confirmado", e não aparece para outra conta (R06, R08, R09).
- [ ] `XF-03` (F02 → F03) Só evento publicado e não cancelado oferece a compra na vitrine: o rascunho não tem página pública nem compra, e depois de publicado o mesmo evento passa a vender (R02, R06).
- [ ] `XF-04` (F02 → F03) No evento com lotação 2 e as 2 vagas ocupadas, a edição da página de gestão recusa reduzir a lotação para 1 e aceita mudar o preço para R$ 150,00 e a lotação para 3; a compra seguinte registra R$ 150,00 (R03).
- [ ] `XF-05` (F01 → F04) A chave de parceiro documentada no README, criada pela seed, autentica as três rotas da API e continua valendo depois de `npm run down` e `npm run up`; uma chave diferente recebe `401` `{"error":"unauthorized"}`.
- [ ] `XF-06` (F02 → F04) O evento criado como rascunho na interface não aparece em `GET /api/partner/events`; depois de publicado, aparece com o mesmo id, `priceCents` 10000 e `availableSeats` 2 (R02).
- [ ] `XF-07` (F03 → F04) No evento com 1 vaga ocupada (compra da vitrine), uma compra pela API com o cartão `4000000000000004` responde `202` com `pending`, a listagem passa a mostrar `availableSeats` 0, uma nova compra pela API com `4000000000000001` responde `409` `sold_out`, e a vitrine exibe "Ingressos esgotados" para o participante, tudo antes de 30 segundos da compra (R05, R06, R07).
- [ ] `XF-08` (F03 → F04) Passados 45 segundos da compra com final `0004`, `GET /api/partner/tickets/{ticketId}` mostra `declined` e o evento volta a ter `availableSeats` 1; uma compra pela API com final `0001` aparece como `confirmed` em até 5 segundos (R05, R08).
- [ ] `XF-09` (F02 → F05) A seção de check-in só existe na página de gestão do organizador dono: o organizador B não vê nem registra check-in de evento de A, pela página nem por requisição direta, e participante e visitante não têm acesso (R04, R13).
- [ ] `XF-10` (F03 → F05) Ingressos comprados na vitrine chegam ao check-in com o status do pagamento: o confirmado resulta em "Entrada liberada", o pendente e o recusado em "Ingresso não confirmado", e o de outro evento em "Ingresso inválido para este evento" (R08, R10).
- [ ] `XF-11` (F02 → F06) O painel só aparece na página de gestão do organizador dono (B, o participante e o visitante não veem números de evento de A), e "Vagas disponíveis" acompanha a mudança de lotação feita na edição (R03, R05, R13).
- [ ] `XF-12` (F03 → F06) Depois de reduzir a lotação de E1 para 1 (rejeitado), mudar o preço para R$ 150,00 e a lotação para 3, e confirmar mais um ingresso, o painel mostra Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00 e Estornados 0 (R03, R05, R12).
- [ ] `XF-13` (F04 → F06) As compras pela API contam no painel e no check-in como as da vitrine: depois de 30 compras simultâneas pela API num evento de lotação 5 com o cartão final `0001`, o painel mostra, em até 10 segundos, Confirmados 5 e Vagas disponíveis 0; um ingresso da API confirmado resulta em "Entrada liberada" e conta em Check-ins, e um recusado resulta em "Ingresso não confirmado" (R07, R10, R12).
- [ ] `XF-14` (F05 → F06) Depois do check-in do código C1 ("Entrada liberada"), o painel passa a mostrar Check-ins 1 e Confirmados continua igual (R10, R12).
- [ ] `XF-15` (F02 → F07) Depois do cancelamento, o evento sai da vitrine, continua listado em "Meus eventos" com o estado "Cancelado", e a página de gestão não permite editar nem republicar (R02, R11).
- [ ] `XF-16` (F03 → F07) No evento E3, com uma compra pendente pelo cartão final `0003` (T5) e outra confirmada pelo final `0001` (T6), cancelar antes de 30 segundos da compra de T5 deixa, em até 10 segundos, T6 estornado e T5 cancelado; passados 45 segundos da compra de T5, T5 continua cancelado; ingressos da vitrine aparecem em "Meus ingressos" como "estornado" ou "cancelado" (R08, R11).
- [ ] `XF-17` (F04 → F07) Depois do cancelamento, o evento sai de `GET /api/partner/events`, uma compra pela API responde `404` com `{"error":"event_not_available"}`, e `GET /api/partner/tickets/{ticketId}` mostra `refunded` para o ingresso que estava confirmado e `cancelled` para o que estava pendente (R02, R11).
- [ ] `XF-18` (F05 → F07) No check-in do evento cancelado, o código C6 (ingresso comprado pela API e estornado) resulta em "Evento cancelado", e um código inexistente continua resultando em "Ingresso inválido para este evento" (R10, R11).
- [ ] `XF-19` (F06 → F07) Depois do cancelamento de E3, o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados 1 (R11, R12).
