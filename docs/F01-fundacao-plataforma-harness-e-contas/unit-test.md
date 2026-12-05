# Checklist de testes unitários — F01

Escrito pela skill `unit-test-writer` em modo autônomo (despachada pelo `implement-feature`), em
2026-12-04. Alvos: `src/lib/ids.ts`, `src/lib/html.ts`, `src/lib/redirect.ts`,
`src/auth/passwords.ts`, `src/auth/validation.ts` e `src/partner/apiKey.ts` (só `hashPartnerKey`).

**Segundo despacho (2026-12-04), depois de o código mudar em resposta ao sinal da primeira rodada:**
seams abertos em `newId` e `hashPassword` (parâmetro `random: RandomSource`, padrão `randomBytes`);
`safeNext` passou a recusar caracteres de controle; `verifyPassword` passou a responder `false` para as
entradas relatadas como `unhandled input`. O nome com mais de 100 caracteres continua com "O nome pode
ter até 100 caracteres", de propósito (Deviations do implementador). Esta rodada escreveu os testes de
`ids.ts`, de `hashPassword` e das entradas de `verifyPassword`, reescreveu o teste da tabulação do
`safeNext` para a spec e manteve as demais linhas.

**Terceiro despacho (2026-12-04), depois de um achado da integração (byte NUL chegando ao Postgres):**
`src/auth/validation.ts` ganhou `hasControlChars(value)` (U+0000–U+001F e U+007F); `isValidEmail` passou
a recusar caracteres de controle; `parseSignup` recusa nome com caractere de controle com "Informe seu
nome"; `parseLogin` devolve `null` quando o e-mail tem caractere de controle. Esta rodada escreveu os
testes desses valores (NUL, tabulação, U+001F, U+007F e um valor comum que passa) e manteve as demais
linhas.

**Perfil (do `GATES.md`, "Perfil de testes"):** suíte `unit`, testes em `test/unit/**/<nome>.test.ts`;
runner `node:test` do Node 24 com reporter `spec` e `node:assert/strict`; TypeScript executado direto
(type stripping), imports relativos com `.ts`; uma seleção = `npm run gates -- test-unit <arquivo>`;
suíte inteira = `npm run gates -- test-unit` (roda no container de gates). Orçamento de velocidade: 1 s
por teste (padrão; o perfil não define). Sem piso de cobertura.

**Notas gerais**
- Arquivo de linguagem aplicado: `references/languages/javascript.md` (TypeScript).
- O projeto não tem regras de teste escritas (`GATES.md`); a suíte `unit` não tinha teste. Modelo de
  convenções: o teste-semente `test/integration/harness.test.ts` (títulos em pt-BR, API do `node:test`).
- Idioma do código de teste: títulos e comentários em pt-BR, identificadores em inglês — regra do
  `AGENTS.md` ("artefatos em pt-BR, identificadores em inglês"), os nomes de teste da spec (seção 7) e o
  teste-semente. Venceu o padrão genérico (inglês).
- Nomes dos arquivos de teste: os da spec, seção 7 (`authValidation.test.ts` para `src/auth/validation.ts`).
- As unidades são puras ou chamam bibliotecas determinísticas sem I/O (zod; `createHash`, `scrypt` e
  `timingSafeEqual` do `node:crypto`), que rodam de verdade (I7). A única fronteira é a aleatoriedade
  (`randomBytes`), trocada pelo seam `random: RandomSource` nos testes de `newId` e `hashPassword`: uma
  fonte determinística nova por teste, que devolve um `Buffer` por chamada e anota o tamanho pedido.
  Exceção deliberada: o teste de unicidade de `newId` usa a fonte padrão (ver a seção de `ids.ts`).
- Lotes (`batch_size` 8): `html` (7) + `escapeHtml` (2) juntos; `parseSignup` (10) num lote só (8 + resto
  2, que se junta ao anterior); `hashPartnerKey` (1) junto ao lote de `verifyPassword`, com os dois
  arquivos na mesma seleção. No segundo despacho, os testes novos e reescritos formam um lote só (16
  testes em `ids.test.ts`, `passwords.test.ts` e `redirect.test.ts`, na mesma seleção).
- Tempo: lido da saída do runner — duração de cada teste e o `duration_ms` do resumo (que inclui
  carregar o processo de teste), nunca o tempo do comando (que inclui build da imagem e o compose).

---

## `src/lib/ids.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `newId` | formato com bytes `0..15` | fonte determinística | `usr_abcdefghijklmnop` | `newId › usa o prefixo e transforma os bytes 0..15 em abcdefghijklmnop` |
| `newId` | tamanho pedido à fonte | fonte determinística que anota o tamanho | `[16]` | `newId › pede 16 bytes à fonte` |
| `newId` | bytes acima de 31 (255, 32, 26..31, 63..160) | fonte determinística | `evt_7a2345677a7a7a7a` (byte & 31, calculado à mão) | `newId › usa os 5 bits baixos de cada byte` |
| `newId` | unicidade | nenhum (fonte padrão `randomBytes`) | 10 000 chamadas, 10 000 ids distintos | `newId › não repete em 10 000 chamadas com a fonte padrão` |

### Notes
- O teste de unicidade usa a fonte padrão (`randomBytes`) de propósito: o segundo despacho pediu
  "uniqueness over 10 000 calls with the default source" e a spec da F01 (seção 7) lista "newId não repete
  em 10 000 chamadas — conjunto com 10 000 itens". Isso contraria I2/V3 (aleatoriedade é fronteira e
  devia ser trocada em todo teste que a alcança); o pedido do projeto venceu e fica registrado aqui. O
  teste não depende de valor aleatório nenhum, só da ausência de colisão entre 10 000 ids de 80 bits
  (probabilidade da ordem de 10⁻¹⁷), e prova também que o padrão do parâmetro é uma fonte aleatória de
  verdade. Roda em 120–310 ms, dentro do orçamento de 1 s.
- Os bytes `0..15` e o caso de `& 31` foram calculados à mão sobre o alfabeto da spec (base32 minúsculo,
  `a`–`z` e `2`–`7`), não com a função.
- Não coberto: uma fonte que devolva mais ou menos que os 16 bytes pedidos — a unidade usa o que
  receber; o tamanho é contrato do tipo `RandomSource`, e o padrão sempre o cumpre.

### Execution
- Primeira rodada: nenhum teste escrito (I8, sem seam).
- Segundo despacho: os 4 testes fazem parte do lote único (ver "Lote do segundo despacho"); vermelhos nas
  linhas 19, 27, 35 e 47 de `ids.test.ts`.

---

## `src/lib/html.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `html` | interpolação de texto com `<script>` e aspas | nenhum | `<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>` | `html › escapa interpolações de texto` |
| `html` | `raw('<b>negrito</b>')` interpolado | nenhum | inserido sem escapar | `html › insere o conteúdo de raw() sem escapar` |
| `html` | resultado de outro `html` interpolado | nenhum | `<div><p>a &amp; b</p></div>` (sem escapar de novo) | `html › insere o resultado de outro html sem escapar de novo` |
| `html` | lista de fragmentos `html` (padrão `map`) | nenhum | itens juntados sem separador, cada texto escapado | `html › junta uma lista de fragmentos html sem separador` |
| `html` | lista de textos | nenhum | `<p>&lt;i&gt;it&#39;s</p>` | `html › escapa cada texto de uma lista` |
| `html` | `null`, `undefined`, `false` | nenhum | nada (`<p></p>`) | `html › não escreve nada para null, undefined e false` |
| `html` | `0` e `true` | nenhum | `<p>0\|true</p>` | `html › escreve o número 0 e o booleano true como texto` |
| `escapeHtml` | os cinco especiais `& < > " '` | nenhum | `&amp; &lt; &gt; &quot; &#39;` | `escapeHtml › escapa os cinco caracteres especiais do HTML` |
| `escapeHtml` | texto sem especiais, com acentos | nenhum | igual à entrada | `escapeHtml › mantém sem mudança um texto sem caracteres especiais` |

### Notes
- `0` é a fronteira do ramo "vazio" (`null`/`undefined`/`false`): é falsy, mas sai como `"0"`. `true` sair
  como `"true"` é decisão do código que a spec não menciona; fixado como o código faz.
- `raw()` e `SafeHtml.toString()` não têm lógica própria (F4); `raw()` é coberto pelo efeito no `html`.
- A spec (seção 4) põe `renderPage()` em `src/lib/html.ts`; o arquivo não a tem e nenhum arquivo de
  `src/` a define. Diferença de componente, não de comportamento: nenhum teste a afirma.

### Execution
- Lote 1 — `npm run gates -- test-unit test/unit/html.test.ts`: verde 9 rodaram, 9 passaram, 0
  falharam (teste mais lento 3,7 ms; `duration_ms` 356). Vermelho (todos os `assert.equal` →
  `assert.notEqual`): 9 rodaram, 0 passaram, 9 falharam, cada um na sua asserção (linhas 9, 15, 23, 31,
  37, 43, 49, 57, 63; 410 ms). Restaurado da cópia fora do repositório: 9 rodaram, 9 passaram, 0
  falharam (mais lento 2,0 ms; 214 ms).

---

## `src/lib/redirect.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `safeNext` | `/eventos/x` | nenhum | `/eventos/x` | `safeNext › devolve sem mudança um caminho relativo` |
| `safeNext` | `/meus-ingressos?aba=1` | nenhum | igual à entrada | `safeNext › mantém a query string de um caminho relativo` |
| `safeNext` | `//x` | nenhum | `/` | `safeNext › troca por / um caminho que começa com //` |
| `safeNext` | `http://x` | nenhum | `/` | `safeNext › troca por / uma URL absoluta` |
| `safeNext` | `''` | nenhum | `/` | `safeNext › troca por / uma string vazia` |
| `safeNext` | `/\evil.com` | nenhum | `/` | `safeNext › troca por / um caminho com barra invertida` |
| `safeNext` | `undefined`; `['/eventos/x']` | nenhum | `/` | `safeNext › troca por / um valor que não é texto` |
| `safeNext` | `/\t/evil.com`, `/\n/evil.com`, `/\r/evil.com` | nenhum | `/` (spec: só caminho relativo) | `safeNext › troca por / um caminho com tabulação, quebra de linha ou retorno de carro` |
| `safeNext` | `/eventos` + U+0000, U+001F ou U+007F (limites da faixa) | nenhum | `/` | `safeNext › troca por / um caminho com caractere de controle nos limites da faixa (U+0000, U+001F, U+007F)` |

### Notes
- A recusa da barra invertida é regra do código que a spec não menciona (o navegador também lê `\` como
  `/`); testada porque a unidade tem lógica para ela.
- Caracteres de controle: o teste que fixava `'/\t/evil.com'` sem mudança (divergente da spec) foi
  reescrito no segundo despacho para a spec, depois que o código passou a recusar U+0000–U+001F e
  U+007F; a nota de divergência saiu. Sem a checagem, as seis entradas dos dois testes voltariam sem
  mudança (começam com `/`, não com `//`, sem `\`).

### Execution
- Lote 2 — `npm run gates -- test-unit test/unit/redirect.test.ts`: verde 8 rodaram, 8 passaram, 0
  falharam (mais lento 1,4 ms; 315 ms). Vermelho (`assert.equal` → `assert.notEqual`): 8 rodaram, 0
  passaram, 8 falharam, cada um na sua asserção (linhas 7, 11, 15, 19, 23, 27, 31, 39; 352 ms).
  Restaurado: 8 rodaram, 8 passaram, 0 falharam (mais lento 10,1 ms; 337 ms).
- Segundo despacho: o teste reescrito e o novo fazem parte do lote único (ver "Lote do segundo
  despacho"); vermelhos nas linhas 38 e 44 de `redirect.test.ts`.

---

## `src/auth/passwords.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `hashPassword` | formato, sal `0..15` da fonte, senha `segredo1` | fonte determinística | `scrypt$16384$8$1$AAECAwQFBgcICQoLDA0ODw==$S+aW0uf6…2/Q==` (hash calculado fora do código) | `hashPassword › gera scrypt$16384$8$1$<sal>$<hash> com o sal tirado da fonte` |
| `hashPassword` | tamanho do sal pedido à fonte | fonte determinística que anota o tamanho | `[16]` | `hashPassword › pede 16 bytes de sal à fonte` |
| `hashPassword` | hash gerado conferido por `verifyPassword` (real, I7) | fonte determinística | `true` | `hashPassword › gera um hash que verifyPassword confere` |
| `hashPassword` | duas chamadas, fonte devolve `0..15` e depois `16..31` | fonte determinística em sequência | sais `AAECAwQFBgcICQoLDA0ODw==` e `EBESExQVFhcYGRobHB0eHw==` | `hashPassword › usa um sal novo da fonte a cada chamada` |
| `verifyPassword` | senha certa, hash do vetor 3 da RFC 7914 (N=16384, r=8, p=1, 64 bytes) | nenhum | `true` | `verifyPassword › confere a senha do hash guardado` |
| `verifyPassword` | senha diferente | nenhum | `false` | `verifyPassword › recusa uma senha diferente` |
| `verifyPassword` | 7 partes (senha certa) | nenhum | `false` | `verifyPassword › recusa hash guardado que não tem seis partes` |
| `verifyPassword` | prefixo `bcrypt` (senha certa) | nenhum | `false` | `verifyPassword › recusa hash guardado com outro algoritmo no prefixo` |
| `verifyPassword` | N = `abc`; p = `1.5` | nenhum | `false` | `verifyPassword › recusa hash guardado com N, r ou p que não é inteiro` |
| `verifyPassword` | sal vazio (vetor 1 da RFC 7914, senha certa `''`) | nenhum | `false` | `verifyPassword › recusa hash guardado com o sal vazio` |
| `verifyPassword` | hash vazio (senha certa) | nenhum | `false` | `verifyPassword › recusa hash guardado com o hash vazio` |
| `verifyPassword` | `scrypt$16384$8$1$c2FsdA==$!!!!` (hash decodifica para 0 bytes) | nenhum | `false` | `verifyPassword › recusa hash guardado cuja parte do hash decodifica para 0 bytes` |
| `verifyPassword` | sal `!!!!` (decodifica para 0 bytes) com o vetor 1 e a senha certa `''` | nenhum | `false` | `verifyPassword › recusa hash guardado cujo sal decodifica para 0 bytes` |
| `verifyPassword` | N, r ou p = `0` (vetor 3, senha certa) | nenhum | `false` | `verifyPassword › recusa hash guardado com N, r ou p igual a zero` |
| `verifyPassword` | N vazio (vetor 3, senha certa) | nenhum | `false` | `verifyPassword › recusa hash guardado com N vazio` |
| `verifyPassword` | `scrypt$3$8$1$c2FsdA==$aGFzaA==` (N não é potência de 2) | nenhum | `false`, sem rejeitar | `verifyPassword › recusa sem lançar hash guardado com N que não é potência de 2` |
| `verifyPassword` | `scrypt$1048576$8$1$c2FsdA==$aGFzaA==` (passa do limite de memória) | nenhum | `false`, sem rejeitar | `verifyPassword › recusa sem lançar hash guardado com N grande demais para o limite de memória do scrypt` |

### Notes
- Valores esperados tirados da RFC 7914, seção 12 (vetores 1 e 3), não de `hashPassword`. Cada hash
  mal formado usa a senha certa do vetor, para que o `false` venha da checagem e não da senha: sem a
  checagem, 7 partes, prefixo trocado, sal vazio, sal ou hash que decodificam para 0 bytes e N, r ou p
  zero ou vazio confeririam `true` (o scrypt do Node troca o zero pelo padrão 16384/8/1, conferido à
  parte), e parâmetro não inteiro, N que não é potência de 2 e N grande demais rejeitariam.
- O hash esperado de `hashPassword` (`segredo1`, sal `0..15`) foi calculado fora do código com
  `crypto.scryptSync` e os parâmetros da spec (seção 3, "Senhas"): N=16384, r=8, p=1, 64 bytes. Os sais
  em base64 também são literais.
- As entradas relatadas na primeira rodada como `unhandled input` passaram a ser tratadas pelo código
  (resposta `false`, nunca rejeição) e têm teste próprio; as notas saíram. A primeira rodada também
  registrou `hashPassword` sem seam; o seam foi aberto e as linhas de resultado deram lugar aos testes.
- O `scrypt` roda de verdade (biblioteca determinística, sem I/O): 50–135 ms por chamada com os
  parâmetros de produção; os testes de `hashPassword` com duas chamadas chegam a ~310 ms, dentro do
  orçamento de 1 s.
- Não coberto: uma fonte que devolva mais ou menos que os 16 bytes pedidos — `hashPassword` usa o que
  receber; o tamanho é contrato do tipo `RandomSource`.
- Não coberto: o lado falso de `key.length === expected.length` — a chave é derivada com
  `expected.length`, então nenhuma entrada chega lá.

### Execution
- Lote 6 (com `apiKey.ts`) — `npm run gates -- test-unit test/unit/passwords.test.ts test/unit/apiKey.test.ts`:
  verde 8 rodaram, 8 passaram, 0 falharam (mais lentos: 118 e 134 ms, os dois com scrypt de produção;
  os demais < 15 ms; `duration_ms` 658). Vermelho (`assert.equal` → `assert.notEqual` nos dois
  arquivos): 8 rodaram, 0 passaram, 8 falharam, cada um na sua asserção (`passwords.test.ts` linhas 26,
  30, 34, 38, 42, 47, 51; `apiKey.test.ts` linha 10; 609 ms). Restaurado: 8 rodaram, 8 passaram, 0
  falharam (mais lento 66 ms; 342 ms).
- Segundo despacho: os 10 testes novos (6 de `verifyPassword`, 4 de `hashPassword`) fazem parte do lote
  único (ver "Lote do segundo despacho"); vermelhos nas linhas 57, 62, 67, 73, 77, 81, 113, 121, 129 e
  138 de `passwords.test.ts`. Os 7 testes anteriores de `verifyPassword` continuaram verdes.

---

## `src/auth/validation.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `isValidEmail` | `ana@example.com` | nenhum | `true` | `isValidEmail › aceita um e-mail bem formado` |
| `isValidEmail` | `ana@` | nenhum | `false` | `isValidEmail › recusa um e-mail sem domínio depois do @` |
| `isValidEmail` | `ana souza@example.com` | nenhum | `false` | `isValidEmail › recusa um e-mail com espaço` |
| `isValidEmail` | `ana@example` | nenhum | `false` | `isValidEmail › recusa um e-mail cujo domínio não tem ponto` |
| `isValidEmail` | 254 caracteres | nenhum | `true` | `isValidEmail › aceita um e-mail com exatamente 254 caracteres` |
| `isValidEmail` | 255 caracteres | nenhum | `false` | `isValidEmail › recusa um e-mail com 255 caracteres` |
| `isValidEmail` | `ana<c>@example.com`, `<c>` = NUL, tabulação, U+001F, U+007F | nenhum | `false` para cada um | `isValidEmail › recusa um e-mail com caractere de controle (NUL, tabulação, U+001F, U+007F)` |
| `hasControlChars` | `Ana<c>Souza`, `<c>` = NUL, tabulação, U+001F, U+007F | nenhum | `true` para cada um | `hasControlChars › devolve true para NUL, tabulação, U+001F e U+007F` |
| `hasControlChars` | `Ana Souza ~ \u0080 ção` (espaço U+0020, `~` U+007E, U+0080, acentos) | nenhum | `false` | `hasControlChars › devolve false para texto comum e para os vizinhos da faixa (espaço U+0020, ~ U+007E, U+0080)` |
| `parseSignup` | válido, com espaços e maiúsculas | nenhum | `{ ok: true, value: { nome: 'Ana Souza', email: 'ana@example.com', senha: 'segredo1' } }` | `parseSignup › devolve o nome sem espaços nas pontas, o e-mail sem espaços e em minúsculas e a senha como veio` |
| `parseSignup` | campo extra `role=organizer` | nenhum | `value` só com nome, e-mail e senha | `parseSignup › ignora campos além de nome, e-mail e senha` |
| `parseSignup` | nome só com espaços | nenhum | `errors.nome` = "Informe seu nome"; `values` com o digitado | `parseSignup › recusa nome só com espaços com "Informe seu nome"` |
| `parseSignup` | nome com 100 caracteres depois do trim | nenhum | aceito | `parseSignup › aceita nome com 100 caracteres depois do trim` |
| `parseSignup` | nome com 101 caracteres | nenhum | spec: "Informe seu nome"; código: "O nome pode ter até 100 caracteres" | `parseSignup › recusa nome com 101 caracteres com "O nome pode ter até 100 caracteres"` |
| `parseSignup` | e-mail `ana@` | nenhum | `errors.email` = "Informe um e-mail válido" | `parseSignup › recusa e-mail inválido com "Informe um e-mail válido"` |
| `parseSignup` | senha de 5 caracteres | nenhum | `errors.senha` = "A senha precisa ter pelo menos 6 caracteres" | `parseSignup › recusa senha de 5 caracteres com "A senha precisa ter pelo menos 6 caracteres"` |
| `parseSignup` | senha de 6 caracteres | nenhum | aceito | `parseSignup › aceita senha de exatamente 6 caracteres` |
| `parseSignup` | nome vazio, e-mail `ana@`, senha `12345` | nenhum | as três mensagens; `values` = `{ nome: '', email: 'ana@' }` (sem a senha) | `parseSignup › recusa nome vazio, e-mail inválido e senha curta com as três mensagens e devolve os valores digitados sem a senha` |
| `parseSignup` | nome ausente, e-mail lista, senha número | nenhum | as três mensagens; `values` vazios | `parseSignup › recusa campos ausentes ou que não são texto com a mensagem de cada campo e valores vazios` |
| `parseSignup` | nome `Ana<c>Souza`, `<c>` = NUL, tabulação, U+001F, U+007F | nenhum | `errors.nome` = "Informe seu nome"; `values.nome` com o digitado, para cada um | `parseSignup › recusa nome com caractere de controle (NUL, tabulação, U+001F, U+007F) com "Informe seu nome"` |
| `parseSignup` | nome `\tAna Souza\t` (tabulação só nas pontas) | nenhum | aceito, `nome` = `Ana Souza` | `parseSignup › aceita nome com tabulação só nas pontas, que o trim remove` |
| `parseLogin` | e-mail com espaços e maiúsculas, senha com espaços | nenhum | `{ email: 'ana@example.com', senha: ' segredo1 ' }` | `parseLogin › devolve o e-mail sem espaços e em minúsculas e a senha como veio` |
| `parseLogin` | sem e-mail | nenhum | `null` | `parseLogin › devolve null quando falta o e-mail` |
| `parseLogin` | e-mail só com espaços | nenhum | `null` | `parseLogin › devolve null quando o e-mail só tem espaços` |
| `parseLogin` | senha vazia | nenhum | `null` | `parseLogin › devolve null quando a senha está vazia` |
| `parseLogin` | campos que não são texto | nenhum | `null` | `parseLogin › devolve null quando os campos não são texto` |
| `parseLogin` | e-mail `ana<c>@example.com`, `<c>` = NUL, tabulação, U+001F, U+007F | nenhum | `null` para cada um | `parseLogin › devolve null quando o e-mail tem caractere de controle (NUL, tabulação, U+001F, U+007F)` |

### Notes
- spec mismatch: parseSignup com nome de 101 caracteres — spec: "Informe seu nome" (seção 5, único erro do campo nome, que aceita 1 a 100 caracteres depois do trim); code: "O nome pode ter até 100 caracteres"
- O teste do nome de 101 caracteres fixa o comportamento atual; se o código passar a usar "Informe seu
  nome", ele fica vermelho e deve ser reescrito para a mensagem da spec.
- No segundo despacho o implementador manteve a mensagem de propósito e registrou a decisão em
  Deviations (o contrato não define o caso); o teste ficou como estava, e a divergência continua
  registrada acima.
- As mensagens esperadas são os literais da spec (seção 5), não a constante `MESSAGES` do código (V5).
- `parseLogin` não faz trim da senha: decisão do código que a spec não menciona; fixado no teste de sucesso.
- `MESSAGES.duplicateEmail` e `MESSAGES.invalidLogin` são usadas pelas rotas; cobertas pela integração.
- Caracteres de controle (terceiro despacho): as amostras são NUL (U+0000), tabulação (U+0009) e os
  dois limites da faixa, U+001F e U+007F; o valor comum que passa é o dos testes de sucesso já
  existentes, mais o teste de `hasControlChars` com os vizinhos da faixa (U+0020, U+007E, U+0080). As
  amostras ficam no meio do valor: o `trim` (que roda antes da checagem) remove tabulação e quebras de
  linha das pontas, mas não NUL, U+001F nem U+007F. Que uma tabulação só nas pontas seja aceita (o nome
  é guardado sem ela) é decisão do código que a spec não menciona; fixada no teste da tabulação nas pontas.
- Antes da mudança, a tabulação já era recusada por `isValidEmail` (o padrão `[^\s@]` exclui espaço em
  branco); NUL, U+001F e U+007F não. No nome e no e-mail do login, as quatro amostras passavam.
- Uma senha com caractere de controle não é recusada: ela não é gravada (vai só para o scrypt), e a
  mudança não a inclui.

### Execution
- Lote 3 (`isValidEmail`) — `npm run gates -- test-unit test/unit/authValidation.test.ts`: verde 6
  rodaram, 6 passaram, 0 falharam (mais lento 2,2 ms; 506 ms). Vermelho (`assert.equal` →
  `assert.notEqual`): 6 rodaram, 0 passaram, 6 falharam, cada um na sua asserção (linhas 7, 11, 15, 19,
  26, 33; 600 ms). Restaurado: 6 rodaram, 6 passaram, 0 falharam (mais lento 2,1 ms; 605 ms).
- Lote 4 (`parseSignup`) — mesma seleção: verde 16 rodaram (6 do lote 3 + 10), 16 passaram, 0 falharam
  (mais lento 8,4 ms; 650 ms). Vermelho (só o bloco `parseSignup`, `assert.deepEqual` →
  `assert.notDeepEqual`): 16 rodaram, 6 passaram, 10 falharam — exatamente os 10 do lote, cada um na sua
  asserção (linhas 46, 52, 58, 68, 76, 86, 96, 106, 112, 122; 641 ms). Restaurado: 16 rodaram, 16
  passaram, 0 falharam (mais lento 15,0 ms; 653 ms).
- Lote 5 (`parseLogin`) — mesma seleção: verde 21 rodaram, 21 passaram, 0 falharam (mais lento 4,9 ms;
  505 ms). Vermelho (só o bloco `parseLogin`): 21 rodaram, 16 passaram, 5 falharam — exatamente os 5 do
  lote, cada um na sua asserção (linhas 134, 140, 146, 152, 158; 801 ms). Restaurado: 21 rodaram, 21
  passaram, 0 falharam (bloco `parseLogin` em 1,4 ms; 760 ms).
- Terceiro despacho, lote único (6 testes: 1 de `isValidEmail`, 2 de `parseSignup`, 1 de `parseLogin`, 2
  de `hasControlChars`) — `npm run gates -- test-unit test/unit/authValidation.test.ts`: verde 27
  rodaram (21 anteriores + 6), 27 passaram, 0 falharam (os 6 novos ≤ 0,7 ms; `duration_ms` 1008).
  Vermelho (só as asserções dos 6: `assert.equal` → `assert.notEqual`, `assert.deepEqual` →
  `assert.notDeepEqual`): 27 rodaram, 21 passaram, 6 falharam — exatamente os 6 do lote, cada um na sua
  asserção (linhas 48, 146, 157, 196, 204, 209; 1014 ms). Restaurado da cópia fora do repositório: 27
  rodaram, 27 passaram, 0 falharam (mais lento dos 6: 2,0 ms; 886 ms).

---

## `src/partner/apiKey.ts`

### Behaviors

| Unidade | Cenário | Dublês | Resultado esperado | Teste |
|---|---|---|---|---|
| `hashPartnerKey` | chave da seed `catraca-parceiro-local` | nenhum | `2cf111c6c74518adc4b3c000877340f33282c6a6479a0a0c3b51522d036112c8` | `hashPartnerKey › devolve o SHA-256 em hexadecimal da chave da seed` |

### Notes
- Escopo pedido pelo despacho: só `hashPartnerKey`. `verifyPartnerKey` e `requirePartnerKey` ficam com a
  suíte de integração (`test/integration/partnerKey.test.ts`, spec seção 7); não têm linha aqui.
- Valor esperado calculado fora do código, com `printf %s catraca-parceiro-local | sha256sum`.
- O import de `apiKey.ts` só traz tipos de `fastify` e de `src/db/pool.ts` (`import type`, apagados no
  type stripping): carregar a unidade não abre conexão.

### Execution
- Lote 6, junto com `passwords.ts` (ver a seção dele): verde, vermelho na linha 10 e restaurado.

---

## Lote do segundo despacho

16 testes novos ou reescritos: 4 de `newId`, 6 de `verifyPassword`, 4 de `hashPassword` e 2 de
`safeNext` (o da tabulação, reescrito para a spec, e o dos limites da faixa). A seleção tem 30 testes
(os 16 e os 14 que os três arquivos já tinham).

- `npm run gates -- test-unit test/unit/ids.test.ts test/unit/passwords.test.ts test/unit/redirect.test.ts`:
  verde 30 rodaram, 30 passaram, 0 falharam (mais lentos: `hashPassword › usa um sal novo da fonte a cada
  chamada` 310 ms e `newId › não repete em 10 000 chamadas com a fonte padrão` 307 ms; os demais ≤ 214 ms;
  `duration_ms` 2596). Vermelho (só os 16 do lote: `assert.equal` → `assert.notEqual` e
  `assert.deepEqual` → `assert.notDeepEqual`): 30 rodaram, 14 passaram, 16 falharam — exatamente os 16 do
  lote, cada um na sua (primeira) asserção (`ids.test.ts` 19, 27, 35, 47; `passwords.test.ts` 57, 62,
  67, 73, 77, 81, 113, 121, 129, 138; `redirect.test.ts` 38, 44; 1339 ms). Restaurado das cópias fora do
  repositório: 30 rodaram, 30 passaram, 0 falharam (mais lento ~197 ms; 1169 ms).

---

## Suíte inteira

- Primeira rodada — `npm run gates -- test-unit`: 46 rodaram (8 suítes), 46 passaram, 0 falharam; teste
  mais lento 72 ms (`verifyPassword › recusa uma senha diferente`); `duration_ms` 511.
- Primeira rodada — `npm run gates -- lint typecheck`: os dois aprovados.
- Segundo despacho — `npm run gates -- test-unit`: 61 rodaram (10 suítes), 61 passaram, 0 falharam;
  teste mais lento 211 ms (`hashPassword › usa um sal novo da fonte a cada chamada`); `duration_ms` 1588.
- Segundo despacho — `npm run gates -- lint typecheck`: os dois aprovados.
- Terceiro despacho — `npm run gates -- test-unit`: 67 rodaram (11 suítes), 67 passaram, 0 falharam;
  testes mais lentos ~208 ms (`hashPassword › gera um hash que verifyPassword confere` e
  `newId › não repete em 10 000 chamadas com a fonte padrão`); `duration_ms` 1529.
- Terceiro despacho — `npm run gates -- lint typecheck`: os dois aprovados.
