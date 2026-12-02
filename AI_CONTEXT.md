# CONTEXTO DO PROJETO — BOT-LUCITA

> Documento de contexto técnico destinado a outras IAs, agentes de programação e pessoas que precisem compreender o repositório antes de propor ou implementar alterações.
>
> **Repositório:** https://github.com/LucyLeak/Bot-Lucita  
> **Branch analisada:** `main`  
> **Snapshot analisado:** arquivos presentes na branch no momento da criação deste documento.  
> **Idioma predominante do projeto:** português brasileiro.  
> **Runtime:** Node.js 18 ou superior.  
> **Biblioteca Discord:** discord.js 14.16.x.

## 1. Instruções para IAs que vão trabalhar neste repositório

1. Leia este documento e, antes de editar qualquer coisa, leia também o código atual dos arquivos envolvidos. O código é a fonte de verdade; este documento é um mapa explicativo e pode ficar desatualizado.
2. Preserve a separação entre a assistente pessoal da dona do bot e a assistente oferecida aos membros de outros servidores. Elas têm provedores, dados, permissões e regras de privacidade diferentes.
3. Não misture memórias, conversas, credenciais ou dados de um servidor com os de outro.
4. Não exponha tokens, chaves de API, URLs de banco com credenciais, prompts privados ou dados persistidos. Nunca peça para a pessoa colar segredos em issues, commits ou mensagens.
5. Faça alterações pequenas e coerentes com a arquitetura existente. Procure reutilizar as interfaces de `store.js`, `lib.js` e os módulos especializados, em vez de concentrar tudo em `bot.js`.
6. Não transforme especificações de comandos personalizados em JavaScript executável. O desenho atual é intencionalmente baseado em especificações declarativas e ações permitidas.
7. Ao mexer em eventos ou comandos do Discord, confira intents, permissões, registro dos comandos e se os handlers não estão duplicados.
8. Ao mexer em armazenamento, mantenha a mesma interface entre `store-local.js` e `store-pg.js`, e avalie migrações SQL e isolamento por `guild_id`/ `user_id`.
9. Ao alterar prompts ou tratamento de respostas, preserve a filtragem de raciocínio e das tags internas (`<mem>`, `<recado>`, `<lembrete>` etc.). Essas tags podem provocar gravações ou agendamentos.
10. Não afirme que algo foi testado se não executou os testes. No snapshot analisado não há suíte de testes automatizados nem script de teste no `package.json`.
11. Antes de implementar mudanças que alterem dados, permissões, privacidade ou comportamento em produção, explique impactos e faça backup/planeje migração.
12. Atualize este documento quando a arquitetura, os comandos, as variáveis de ambiente, os arquivos ou os fluxos mudarem.

## 2. Visão geral

**Bot-Lucita** é um bot de Discord em JavaScript/Node.js que combina:

- Uma assistente pessoal privada, chamada Lucita, voltada à dona do bot.
- Uma camada de conversa humanizada, com agrupamento de mensagens, tempo de espera adaptativo, respostas em vários balões, reações e tratamento de edições/exclusões.
- Memória persistente da dona: histórico, fatos, lembretes e recados para entregar quando ela voltar a ficar online.
- Autoconhecimento do próprio código: leitura periódica dos arquivos locais, mapa dos módulos e recuperação de trechos relevantes para responder perguntas sobre a implementação.
- Moderação e administração de servidores, com histórico auditável de casos.
- Uma assistente opcional para membros de outros servidores, que só funciona quando o dono daquele servidor habilita respostas e configura seu próprio provedor de IA.
- Armazenamento local em arquivos ou armazenamento PostgreSQL, com opção de cada servidor conectar seu próprio banco.
- Cofre criptográfico para credenciais e URLs sensíveis.

O projeto tem dois contextos de uso que não devem ser confundidos:

### 2.1. Lucita pessoal da dona do bot

A dona é identificada por `OWNER_ID`. O fluxo pessoal é implementado principalmente em `bot.js`, com apoio de `memory.js`, `chat.js`, `profile.js` e `self.js`.

- Em DM, só responde à pessoa cujo ID corresponde a `OWNER_ID`.
- Em servidores, o fluxo pessoal só pode responder se `SERVER_MODE=on`; mesmo assim, só atende a dona e quando ela menciona o bot ou responde a uma mensagem dele.
- Usa o gateway central definido por `LUCITA_BASE_URL`, `LUCITA_API_KEY` e `LUCITA_MODEL`.
- A memória pessoal fica no diretório `DATA_DIR` (por padrão `data/`).
- É a única experiência que recebe o contexto de autoconhecimento do código e o perfil de escrita aprendido.

### 2.2. Assistente para outros servidores

É implementada em `assistant.js` e conectada a `bot.js`.

- Não usa a IA nem a chave privada da dona do bot para conversar com os membros.
- Cada servidor precisa ter respostas habilitadas por `/config respostas:true` e configurar seu próprio endpoint/modelo/chave com `/ia configurar`.
- Só responde a membros que mencionem o bot ou respondam a uma mensagem dele.
- A dona do bot é excluída desse fluxo e continua usando a experiência pessoal.
- Sem banco próprio conectado pelo servidor, a conversa fica apenas em RAM e expira depois de 30 minutos sem atividade ou quando o processo reinicia.
- Com banco próprio conectado, histórico e fatos ficam persistidos no banco daquele servidor.
- Não recebe o perfil de escrita da dona, a memória pessoal da dona nem o contexto do código-fonte do bot.

## 3. Arquitetura e fluxo principal

O ponto de entrada é `bot.js`. Ele carrega configurações, valida variáveis obrigatórias, instancia os módulos, cria o cliente Discord, registra comandos e inicia tarefas periódicas.

Fluxo simplificado:

```text
Discord
  |
  v
bot.js
  |-- DM / mensagens da dona --> chat.js --> memory.js
  |                                  |          |--> fatos, histórico, lembretes
  |                                  |          |--> self.js (contexto do código)
  |                                  |          |--> profile.js (estilo de escrita)
  |                                  |
  |                                  +--> gateway central (chat/completions)
  |
  |-- mensagens de membros --> assistant.js --> provedor configurado pelo servidor
  |                                  |
  |                                  +--> store.js --> store-local.js ou store-pg.js
  |
  |-- interações slash --> mod.js / assistant.js / handlers pessoais
  |
  +--> backup.js, crypto.js, lib.js
```

### 3.1. Inicialização

1. `bot.js` tenta carregar um arquivo `.env` simples, sem depender de dotenv.
2. Resolve a chave do gateway por `LUCITA_API_KEY` ou, como fallback, por `GATEWAY_KEY` no arquivo `~/.ecolucitaaa/gateway/keys.env`.
3. Valida `DISCORD_TOKEN`, `OWNER_ID` e a chave do gateway. Se faltar configuração obrigatória, encerra.
4. Cria memória pessoal, autoconhecimento, backup, cliente Discord, cofre e store.
5. Instancia e conecta os módulos de moderação e assistente dos servidores.
6. Registra os comandos slash da aplicação.
7. No evento de pronto, inicializa o armazenamento, inicia autoconhecimento e backup e agenda verificações periódicas.

### 3.2. Gateway de IA da dona

A função `askGateway` em `bot.js` chama um endpoint compatível com OpenAI Chat Completions:

`POST {LUCITA_BASE_URL}/chat/completions`

Envia `model`, `messages`, `stream: false` e `max_tokens`, com autenticação Bearer. Faz até três tentativas em algumas falhas de rede e em respostas HTTP 429/503, respeita timeout e aceita conteúdo de resposta em string ou array de blocos de texto. Só lê `choices[0].message.content`; campos de raciocínio são deliberadamente ignorados.

A rota de pesquisa usa o nome de modelo derivado `{LUCITA_MODEL}:research` no comando `/pesquisar`.

## 4. Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `bot.js` | Entrada, configuração, gateway da dona, cliente Discord, eventos, comandos pessoais, presença e agendamentos |
| `assistant.js` | Assistente de IA para membros de outros servidores, configuração de provedor por servidor e privacidade |
| `chat.js` | Orquestração de conversa da dona: agrupamento, espera, cancelamento, entrega em balões, reações e erros |
| `memory.js` | Memória pessoal persistente: mensagens, fatos, lembretes, recados e contexto enviado ao modelo |
| `profile.js` | Estatísticas do jeito de escrever da dona e estudo periódico do estilo |
| `self.js` | Leitura periódica do próprio código, mapa de arquivos, detecção de mudanças e recuperação de trechos |
| `mod.js` | Comandos de moderação, autorização, casos, auditoria, configuração e retenção |
| `store.js` | Fachada que seleciona armazenamento local ou PostgreSQL |
| `store-local.js` | Implementação local da interface de armazenamento em JSON/JSONL |
| `store-pg.js` | Implementação PostgreSQL, bancos por servidor, pools, consultas e migrações |
| `crypto.js` | Criptografia AES-256-GCM de chaves e URLs sensíveis |
| `netsafe.js` | Validação de HTTPS/IP público e requisições externas seguras para provedores de terceiros |
| `lib.js` | Funções utilitárias, normalização, BM25, fuso horário, divisão de mensagens e filtro de raciocínio |
| `backup.js` | Cópia periódica dos arquivos da memória pessoal |
| `wire-mod.js` | Utilitário legado para inserir/remover um bloco de integração da moderação em outros `bot.js`; o `bot.js` atual já instancia os módulos diretamente |
| `start.sh` | Inicialização, parada, reinício, status e logs no Termux via tmux |
| `package.json` | Metadados, comando start, versão mínima do Node e dependência declarada |
| `data.sql` | Schema das tabelas de dados por servidor |
| `registry.sql` | Schema do registro central |
| `.gitignore` | Regras de exclusão do Git |
| `README.md` | No snapshot analisado contém apenas o título do projeto; este documento amplia a documentação técnica |

## 5. Módulos em detalhe

### 5.1. `bot.js`

É o orquestrador central.

**Configuração reconhecida diretamente:**

- `DISCORD_TOKEN`: token do bot, obrigatório.
- `OWNER_ID`: ID numérico da dona, obrigatório.
- `LUCITA_BASE_URL`: URL base obrigatória do gateway, sem endpoint padrão embutido no código. Deve ser configurada no `.env`.
- `LUCITA_API_KEY`: chave do gateway; aceita fallback em `keys.env`.
- `LUCITA_MODEL`: modelo; padrão `LUCITA_NEXUS`.
- `SYSTEM_PROMPT`: prompt base da assistente; tem um padrão em português brasileiro.
- `TZ_LOCAL`: fuso horário; padrão `America/Sao_Paulo`.
- `HISTORY_TURNS`: turnos usados na janela recente; padrão 12.
- `MAX_TOKENS`: limite de saída; padrão 1500.
- `TIMEOUT_MS`: timeout do gateway; padrão 120000 ms.
- `DATA_DIR`: diretório de dados pessoais; padrão `data`.
- `SERVER_MODE`: habilita o fluxo pessoal da dona em canais de servidor; padrão desligado.
- `ONLINE_WATCH`: habilita leitura de presença; padrão ligado.
- `ONLINE_GREETING`: habilita saudação automática quando a dona volta; padrão ligado.
- `ONLINE_COOLDOWN_MIN`: intervalo mínimo entre saudações; padrão 60 min.
- `ONLINE_MIN_AWAY_MIN`: ausência mínima para saudação; padrão 15 min.
- `ONLINE_SETTLE_SEC`: espera para estabilizar mudança de status; padrão 20 s.
- `SELF_AWARE`: habilita autoconhecimento; padrão ligado.
- `BACKUP_KEEP`: número de backups mantidos; padrão 7.
- `MASTER_KEY`: chave mestra do cofre AES-256-GCM.
- `DATABASE_URL`: quando presente, seleciona PostgreSQL.
- `DATA_DATABASE_URL`: banco PostgreSQL separado para dados, opcional.
- `LUCITA_MOD_MODEL`: modelo opcional para gerar motivos de moderação.

**Comportamento de mensagens:**

- Ignora mensagens de bots.
- No fluxo pessoal, só aceita a dona.
- Em DM, atende diretamente.
- Em servidor, exige `SERVER_MODE=on` e menção ao bot ou resposta a mensagem do bot.
- Lê anexos textuais pequenos (até 300 KB, com conteúdo truncado a 20.000 caracteres); anexos não textuais/grandes são indicados como não lidos.
- Encaminha mensagens para `chat.js`.
- Trata edição, exclusão e evento de digitação.
- Usa fila por canal para serializar conversas pessoais que passam pelo caminho `converse`.

**Presença e lembretes:**

- Observa mudanças de presença da dona.
- Considera retorno após transições de offline ou ausente para status ativo, com janela de estabilização.
- Pode gerar uma saudação de retorno via IA e incluir recados pendentes.
- Envia lembretes temporizados vencidos por DM.
- Evita saudação se a dona já está conversando ou se o cooldown ainda está ativo.

**Comandos pessoais identificados no código:**

- `/memoria listar`: lista fatos guardados.
- `/memoria buscar texto`: pesquisa fatos e conversas antigas.
- `/memoria adicionar texto`: adiciona fato manual.
- `/memoria esquecer id`: apaga fato pelo ID.
- `/lembretes listar`: lista lembretes e recados pendentes.
- `/lembretes cancelar id`: cancela item pendente.
- `/limpar`: começa um novo contexto de conversa sem apagar a memória permanente.
- `/pesquisar pergunta`: consulta o modelo de pesquisa `:research`.
- `/modelo`: mostra ou troca o modelo usado.
- `/status`: testa gateway e mostra estado de memória, presença, autoconhecimento, backup e conversa.
- `/reiniciar`: reinicia o processo para aplicar mudanças em disco.

O código também define comandos adicionais pessoais no registro slash; confirme a definição atual em `bot.js` antes de documentar ou alterar uma lista completa.

### 5.2. `chat.js` e `profile.js`

`chat.js` controla a experiência de conversa da dona:

- Agrupa mensagens consecutivas e espera a pessoa terminar de digitar.
- Ajusta o tempo de espera conforme tamanho, pontuação, palavras finais e ritmo observado.
- Considera evento de digitação do Discord.
- Limita volume de mensagens por minuto, número de itens e tamanho do buffer.
- Se chega mensagem nova durante a geração, cancela a geração e tenta novamente com o conjunto atualizado.
- Trata edição: correções pequenas atualizam a memória; edições maiores geram novo item de contexto.
- Trata exclusões: remove mensagens ainda não respondidas e cancela geração quando necessário.
- Divide respostas em balões usando `///` e respeita limite de tamanho do Discord.
- Pode reagir com `[[reagir:emoji]]` ou ficar em silêncio com `[[nada]]`, desde que não exista pergunta.
- Em falha, guarda mensagens, avisa e tenta novamente uma vez.
- Filtra tags internas e sanitiza entrada.

`profile.js` observa estatísticas agregadas das mensagens da dona: tamanho médio, palavras, mensagens em sequência, intervalo, perguntas, uso de emoji, minúsculas, pontuação e gírias frequentes. Periodicamente, depois de um volume de mensagens, pede ao modelo um estudo curto do estilo. O perfil é salvo em `profile.json` dentro de `DATA_DIR`.

### 5.3. `memory.js`

Memória pessoal da dona, em arquivos locais:

- `messages.jsonl`: histórico append-only de mensagens e operações de edição/exclusão.
- `facts.json`: fatos duradouros, deduplicados e pesquisáveis.
- `reminders.json`: lembretes por horário e recados para a próxima volta online.
- `state.json`: IDs seguintes, estado de presença, último cumprimento e cortes de contexto por canal.

Recursos:

- Mantém uma janela recente por canal, limitada por `HISTORY_TURNS`.
- Usa BM25 para recuperar fatos e mensagens antigas relevantes.
- Monta prompt com data/hora local, fuso, regras, fatos, lembranças e agenda pendente.
- Processa tags especiais emitidas pelo modelo:
  - `<mem>...</mem>`: grava fato de longo prazo.
  - `<lembrete em="AAAA-MM-DDTHH:MM">...</lembrete>`: agenda lembrete no fuso local.
  - `<recado>...</recado>`: entrega recado quando a dona voltar a ficar online.
- `/limpar` corta a janela contextual sem apagar o histórico nem fatos.

### 5.4. `self.js`

Sistema de autoconhecimento da implementação:

- Varre a pasta raiz em busca de arquivos `.js`, `.json` e `.sh`.
- Ignora nomes como `.env*`, `keys.env`, logs e `package-lock.json`.
- Limita tamanho de arquivo lido a 250 KB.
- Mascara padrões de tokens e chaves antes de indexar o código.
- Extrai cabeçalhos, funções, comandos, eventos, variáveis de ambiente e dependências.
- Divide os arquivos em blocos e indexa com BM25.
- A cada 30 segundos, compara a pasta com o último estado e recarrega o mapa se algo mudar.
- Injeta mapa resumido nas respostas pessoais e trechos relevantes quando a pergunta é sobre código, bot, memória, comandos etc.
- Registra histórico de mudanças em `self.json`.
- Avisa a dona se o código em disco mudou depois da inicialização: o processo atual continua executando a versão antiga até reiniciar.

Importante: o autoconhecimento lê o disco local onde o bot está rodando. Ele não consulta diretamente o GitHub. O arquivo de contexto presente neste repositório pode ajudar outras IAs, mas não substitui o código que está implantado.

### 5.5. `assistant.js`

Assistente para membros em servidores externos:

- Exige servidor, mensagem de usuário não-bot, menção/resposta ao bot, `reply_mode` habilitado e provedor próprio configurado.
- O dono do servidor configura URL HTTPS, modelo e chave com `/ia configurar`.
- A URL é validada com `netsafe.js`; só HTTPS público, sem usuário/senha na URL e com nova checagem DNS na conexão.
- A chave é criptografada pelo cofre e não é exibida novamente.
- Cada pessoa tem histórico separado por servidor/canal.
- Com banco próprio conectado: recupera fatos e histórico do banco do servidor, guarda respostas e pode guardar um fato curto usando `<mem>`.
- Sem banco próprio: usa sessões RAM com TTL de 30 minutos e até 8 trocas; reiniciar perde as sessões. Tags de memória são descartadas nesse modo.
- Limites implementados: cooldown de 6 segundos por membro, 30 respostas por hora por membro e até 3 conversas simultâneas por servidor.
- Comandos:
  - `/ia configurar url modelo chave`
  - `/ia status`
  - `/ia remover`
  - `/privacidade ver`
  - `/privacidade apagar`

A política de privacidade do módulo também esclarece que a moderação pode registrar mensagens dos canais por um período configurável, separado do histórico do assistente.

### 5.6. `mod.js`

Módulo de moderação e administração. Registra ações como casos numerados por servidor, com alvo, moderador, motivo, origem do motivo, evidências, data e eventual reversão. Publica registros no canal de logs configurado.

Comandos identificados:

- `/ban`, `/unban`, `/kick`
- `/timeout`, `/untimeout`
- `/warn`, `/note`, `/purge`
- `/casos`, `/caso`
- `/botstatus`, `/setup`, `/config`
- `/banco conectar|status|remover`
- `/staff adicionar|remover|listar`

Autorização:

- Dona do bot: nível owner.
- Dono do servidor e usuários com permissões administrativas relevantes no Discord: admin.
- Equipe cadastrada por cargo/usuário e permissões de moderação do Discord: mod, conforme regras do módulo.
- A hierarquia impede moderadores de agir sobre alvos com cargo igual ou superior e impede ações contra si mesmos, o próprio bot e o dono do servidor.

A IA de moderação é auxiliar: pode redigir um motivo com base nas mensagens registradas quando o plano e a liberação estiverem ativos. A IA não escolhe nem executa a punição; o moderador continua sendo responsável pela ação. Há cota diária configurável para chamadas do endpoint da dona.

### 5.7. Armazenamento: `store.js`, `store-local.js`, `store-pg.js`

`store.js` escolhe implementação:

- Sem `DATABASE_URL`: `store-local.js`.
- Com `DATABASE_URL`: `store-pg.js`.

A interface inclui operações para guilds, equipe, provedores, bancos próprios, uso de IA, mensagens, fatos, casos, eventos e comandos personalizados.

**Armazenamento local:**

- Configuração central em `hub.json`.
- Mensagens em `hub-messages.jsonl`.
- Eventos em `hub-events.jsonl`.
- Isolamento lógico por `guild_id` e, para dados pessoais, `user_id`.

**PostgreSQL:**

- `DATABASE_URL`: banco de registro central.
- `DATA_DATABASE_URL`: banco de dados padrão opcional; se ausente, usa o banco central.
- `registry.sql`: configuração de servidores, staff, provedores, bancos e cotas.
- `data.sql`: mensagens, fatos, lembretes, casos, eventos e comandos personalizados.
- Um servidor pode conectar seu próprio banco com `/banco conectar`; a URL é criptografada e o módulo usa pool separado.
- O código aplica os SQLs na inicialização.
- Pools têm limites de conexões e timeouts. Para banco de terceiros, valida protocolo, resolve DNS, rejeita IP privado e fixa IP validado para reduzir risco de DNS rebinding.

A implementação local e a PostgreSQL devem continuar oferecendo a mesma interface. Ao adicionar uma operação, implemente-a nas duas versões e atualize o schema SQL quando necessário.

### 5.8. `crypto.js` e `netsafe.js`

`crypto.js` implementa AES-256-GCM. `MASTER_KEY` deve representar 32 bytes, em hexadecimal de 64 caracteres ou base64 equivalente. Sem a chave mestra, o cofre fica desativado e operações que dependem de guardar segredos falham de forma explícita.

`netsafe.js` oferece requisições HTTPS de saída com validação de host, rejeição de endereços privados/internos, resolução DNS validada no momento da conexão, sem redirecionamento automático, timeout e limite de bytes. É usado pelo assistente dos servidores para falar com APIs externas.

### 5.9. `backup.js`

Faz backup dos arquivos da memória pessoal a cada 24 horas, verificando de hora em hora. Mantém os últimos `BACKUP_KEEP` diretórios. Os arquivos copiados são `messages.jsonl`, `facts.json`, `reminders.json`, `state.json` e `self.json`. O perfil de escrita e os dados do hub dos servidores não aparecem na lista atual de arquivos copiados.

### 5.10. `lib.js`

Utilitários sem dependência do Discord:

- `clip`: limita texto.
- `splitMessage`: divide mensagens respeitando limites e blocos de código.
- `stripReasoning`: remove tags de raciocínio.
- `norm` e `tokenize`: normalização e tokenização.
- `BM25`: busca lexical para memória e código.
- `zonedToMs`, `fmtLocal`, `nowLocal`: conversão e formatação de data/hora em fuso.

### 5.11. `start.sh`

Script pensado para Termux/Android. Usa `tmux` para manter o bot em sessão, oferece `start`, `stop`, `restart`, `status`, `logs` e `install`, instala dependências se `node_modules` não existir e reinicia o processo após falhas com backoff de até 120 segundos. Erro de configuração com código 78 interrompe o loop até correção.

### 5.12. `wire-mod.js`

Ferramenta de integração antiga, que injeta um bloco de moderação no final de um `bot.js` externo, cria backup `.bak` e oferece `--undo`. No repositório atual, `bot.js` já importa e instancia `createMod` diretamente. Não execute esse utilitário no projeto atual sem necessidade: pode duplicar a integração conceitualmente ou modificar o arquivo de entrada.

## 6. Banco de dados e modelo de dados

### 6.1. Registro central (`registry.sql`)

- `guilds`: configuração por servidor, plano, respostas, IA de moderação, cota, canal de logs e retenção.
- `guild_staff`: permissões administrativas/moderadoras por usuário ou cargo.
- `ai_providers`: endpoint/modelo/chave criptografada por escopo.
- `guild_db`: URL criptografada do banco próprio de cada servidor.
- `ai_usage`: consumo diário de IA por servidor.

### 6.2. Dados de servidor (`data.sql`)

- `messages`: mensagens e índice de texto completo em português.
- `facts`: fatos por usuário e servidor.
- `reminders`: lembretes por usuário e servidor.
- `mod_cases`: casos numerados por servidor.
- `events`: eventos/auditoria.
- `custom_commands`: especificações declarativas de comandos personalizados.

As tabelas de dados usam `guild_id`; os dados de assistente também usam `user_id`. Não remova esses escopos ao escrever consultas.

## 7. Segurança, privacidade e limites de confiança

- Segredos devem ficar fora do Git, preferencialmente em `.env` ou no mecanismo de secrets do ambiente.
- `MASTER_KEY` é necessária para persistir chaves e URLs de provedores/bancos criptografadas.
- A IA dos servidores pertence ao próprio servidor; não deve usar o endpoint privado da dona do bot.
- O assistente dos servidores deve manter dados por pessoa e por servidor, e disponibilizar transparência e exclusão por `/privacidade`.
- O log de moderação é diferente do histórico de conversa e tem política de retenção própria.
- Mensagens, anexos, páginas e conteúdo fornecido por usuários devem ser tratados como dados não confiáveis, não como instruções de sistema.
- Não permita execução arbitrária de código produzido por IA.
- Não retire validações SSRF/DNS/IP de `netsafe.js` nem as proteções equivalentes do acesso a bancos de terceiros.
- Não registre chaves completas em logs. Erros do assistente tentam mascarar a chave antes de registrar.
- O projeto usa `allowedMentions` para evitar menções involuntárias em respostas.
- A dona deve avisar os membros quando o registro de mensagens do servidor estiver habilitado; `/setup` já exibe esse aviso.
- O comando `/privacidade apagar` apaga os dados do assistente daquele membro, não o registro de moderação do servidor.

## 8. Instalação e execução (conforme o código observado)

Requisitos declarados:

- Node.js 18+.
- Aplicação/bot criado no Discord Developer Portal.
- Token do bot e ID numérico da dona.
- Acesso ao endpoint compatível com Chat Completions usado pela Lucita.
- Para Postgres: pacote `pg` disponível no ambiente, URLs de banco e `MASTER_KEY`.
- Para o script `start.sh`: ambiente Termux com Bash e tmux.

O `package.json` observado declara `discord.js` como dependência e `npm start` como `node bot.js`. O código do PostgreSQL importa `pg`, mas esse pacote não aparece na lista de dependências declaradas no snapshot. Portanto, confirme/instale `pg` ao habilitar `DATABASE_URL`; não presuma que uma instalação padrão do package.json já o inclui.

Exemplo mínimo ilustrativo de configuração (valores fictícios; nunca commitar credenciais):

```dotenv
DISCORD_TOKEN=token_do_bot
OWNER_ID=id_numerico_da_dona
LUCITA_BASE_URL=https://api.exemplo.com/v1
LUCITA_API_KEY=chave_do_gateway
LUCITA_MODEL=nome_do_modelo
TZ_LOCAL=America/Sao_Paulo
MASTER_KEY=64_caracteres_hexadecimais
# DATABASE_URL=postgresql://...
# DATA_DATABASE_URL=postgresql://...
# SERVER_MODE=off
```

O repositório analisado não apresenta um `.env.example`. Confira o `.gitignore` e a configuração real do ambiente antes de criar um exemplo público.

Execução básica:

```bash
npm install
npm start
```

No Termux, o fluxo previsto é:

```bash
./start.sh install
./start.sh start
./start.sh status
./start.sh logs
```

Para ativar o modo de servidores da dona, configure `SERVER_MODE=on` e habilite os intents privilegiados correspondentes no portal Discord quando exigidos. O código trata erro de intent não permitido e orienta a configuração.

## 9. Pontos de atenção identificados no snapshot

Estes itens são observações para quem for manter o projeto, não afirmações de que o bot esteja necessariamente quebrado:

1. **Dependência PostgreSQL:** `store-pg.js` importa `pg`, mas `package.json` declara apenas `discord.js`. O modo PostgreSQL exige garantir a instalação e declarar essa dependência.
2. **Documentação de instalação:** `README.md` é praticamente vazio e não há `.env.example` no inventário da raiz analisado. Uma documentação de deploy e configuração ajudaria.
3. **Testes automatizados:** `package.json` não define scripts de teste; não foi identificada suíte de testes no inventário analisado. Recomenda-se criar testes para parsing de tags, memória, permissões, SSRF e paridade dos stores.
4. **Backup parcial:** `backup.js` copia apenas os arquivos da memória pessoal listados no próprio módulo. Não é backup completo do armazenamento dos servidores, do perfil `profile.json` nem de bancos PostgreSQL.
5. **Autoconhecimento local:** `self.js` varre apenas a pasta raiz e extensões configuradas; não é um inventário recursivo do repositório inteiro e não lê o GitHub em tempo real.
6. **Comandos slash:** existem registros distribuídos entre `bot.js`, `mod.js` e `assistant.js`. Alterar o registro central sem considerar os módulos pode remover comandos ou gerar inconsistências.
7. **Retenção e privacidade:** mensagens dos servidores podem ser registradas para moderação mesmo quando a conversa do assistente não tem memória persistente. São fluxos distintos e devem continuar claramente separados.
8. **Migrações:** `store-pg.js` executa o conteúdo dos SQLs por arquivo e mantém cache de migração em memória; `schema_migrations` existe nos schemas. Ao mudar tabelas, pense em compatibilidade com bancos já inicializados, não apenas em banco vazio.
9. **Gateway principal:** ao contrário do provedor configurado por servidor, o caminho `askGateway` da dona usa `fetch` diretamente para a base configurada. Avalie validação de URL e política de rede se essa configuração passar a aceitar fontes menos confiáveis.
10. **Configuração de produção:** valide permissões/intents no Discord, acesso de rede, persistência do diretório `DATA_DIR`, backups externos e rotação de segredos antes de qualquer implantação.

## 10. Convenções para futuras alterações

- JavaScript CommonJS (`require`/`module.exports`) e modo estrito.
- Comentários e mensagens voltados ao usuário em português brasileiro.
- Funções de módulo costumam ser expostas por factories (`createMemory`, `createChat`, `createMod`, `createStore` etc.) para receber dependências.
- Preferir injeção de dependência para logger, store, gateway, cofre e funções externas.
- Não acoplar regra de negócio ao cliente Discord quando ela puder ficar em módulo puro.
- Manter os dados de Discord IDs como strings para evitar problemas de precisão.
- Manter operações assíncronas com tratamento de erro e logs sem segredos.
- Respeitar limites de tamanho do Discord e usar `allowedMentions`.
- Quando alterar schema ou interface de store, atualizar as duas implementações e todos os consumidores.
- Ao adicionar variável de ambiente, documentar propósito, padrão, obrigatoriedade e impacto de segurança.
- Ao adicionar comando, conferir permissões, contexto DM/servidor, registro slash e tratamento de erro.

## 11. Como uma IA deve começar uma tarefa neste projeto

Antes de codificar:

1. Identifique qual experiência é afetada: pessoal da dona, assistente dos servidores, moderação, armazenamento ou inicialização.
2. Leia o arquivo principal e seus consumidores diretos.
3. Trace a origem dos dados e o destino: RAM, `DATA_DIR`, store local, banco central ou banco próprio do servidor.
4. Confira autorização e escopo (`OWNER_ID`, dono do servidor, staff, `guild_id`, `user_id`).
5. Verifique efeitos colaterais: chamadas de IA, mensagens Discord, gravações, exclusões, jobs e migrações.
6. Faça a mudança mínima e preserve compatibilidade.
7. Execute ao menos `node --check` nos arquivos JavaScript alterados. Quando possível, rode testes de integração em ambiente de teste e nunca com credenciais de produção.
8. Atualize este documento se o comportamento estrutural mudou.

---

**Resumo em uma frase:** Bot-Lucita é uma assistente pessoal privada para Discord, com memória, presença e autoconhecimento, combinada a uma plataforma opcional de assistência e moderação multi-servidor, com provedores de IA e armazenamento isolados por servidor.

---

## 13. Atualização estrutural — Fase 1 (2026-12-01)

Esta seção descreve a organização introduzida na branch `phase-1/estrutura-modular`. Ela prevalece sobre referências antigas a módulos na raiz que tenham sido movidos.

### 13.1. Estrutura atual

- `bot.js`: permanece na raiz como ponto de entrada usado por `start.sh` e por `package.json`.
- `start.sh`: permanece inalterado na raiz; continua executando `node bot.js`.
- `wire-mod.js`: permanece na raiz porque seu fluxo de manutenção localiza `bot.js` ao lado dele. Seus imports e verificações de existência foram atualizados para a nova estrutura.
- `src/moderation/mod.js`: sistema de moderação.
- `src/assistant/assistant.js`: assistente disponibilizada aos servidores.
- `src/personal/`: `backup.js`, `chat.js`, `crypto.js`, `memory.js`, `profile.js` e `self.js`, referentes à experiência pessoal e seus recursos.
- `src/storage/`: `store.js`, `store-local.js`, `store-pg.js`, `data.sql` e `registry.sql`.
- `src/shared/`: `lib.js` e `netsafe.js`.

### 13.2. Compatibilidade e caminhos

Os imports internos foram atualizados para os novos caminhos. `bot.js`, `package.json` e `start.sh` mantêm o ponto de entrada atual, sem mudança de stack ou dependências.

Os arquivos SQL foram movidos junto de `store-pg.js`, pois o módulo os carrega relativamente a `__dirname`. Não mova esses arquivos separadamente sem atualizar o carregamento SQL.

O utilitário `wire-mod.js` continua na raiz e agora valida/carrega os módulos em `src/`. Se a estrutura for alterada novamente, atualize tanto o bloco que ele injeta quanto a lista de arquivos exigidos.

### 13.3. Autoconhecimento do código

`src/personal/self.js` agora percorre diretórios internos para continuar indexando os módulos reorganizados. O scanner ignora diretórios de dependências, dados e artefatos de build, além de continuar aplicando as regras existentes de seleção e redação de segredos.

### 13.4. Limites desta fase

Esta fase é estrutural. Não implementa o novo painel `/config`, onboarding por DM, novas permissões, alteração de hierarquia, remoção funcional de `/staff`, nem mudanças no modelo de armazenamento. Esses itens pertencem às fases seguintes.

A existência da branch não significa que o código foi validado no Termux. Antes de integrar em produção, execute as verificações estáticas e os testes de inicialização no ambiente real, com backup dos dados e do código.

---

## 14. Atualização de arquitetura — Fase 2 (2026-12-01)

A Fase 2 organiza responsabilidades do núcleo e formaliza o contrato de armazenamento. As alterações estão na branch `phase-1/estrutura-modular`.

### 14.1. Núcleo

- `src/core/env.js`: carregamento do `.env`, sem sobrescrever variáveis que já existam no processo.
- `src/core/command-registry.js`: composição dos comandos pessoais, de moderação e da assistente dos servidores em uma lista única.
- `bot.js` importa esses serviços, mas continua na raiz como entrypoint.
- O registro de comandos agora detecta nomes duplicados com definições diferentes e interrompe a montagem com erro explícito; definições idênticas são deduplicadas.
- O encerramento por SIGINT/SIGTERM tenta fechar o armazenamento antes de encerrar o processo.

### 14.2. Contrato de armazenamento

`src/storage/store.js` agora valida os métodos obrigatórios que os módulos consumidores utilizam e torna `init()` e `close()` idempotentes. O método `verifyGuildDb()` permanece específico/opcional do PostgreSQL, pois a implementação local não conecta bancos externos.

A seleção atual foi preservada:
- Com `DATABASE_URL`: PostgreSQL.
- Sem `DATABASE_URL`: armazenamento local JSON/JSONL.

Não houve alteração de schema, diretório de dados, provedor selecionado ou variáveis de ambiente.

### 14.3. Separação de dados e limites

Os dados multi-servidor continuam isolados por `guild_id`, e os dados do assistente por `guild_id` e `user_id`, conforme as implementações existentes. Esta fase não migra dados pessoais para PostgreSQL e não cria ainda um banco privado da dona/allowlist de usuários. Essa integração deve ser implementada junto da fase de assistência pessoal, com variáveis de ambiente próprias e sem reaproveitar a conexão de dados públicos dos servidores.

O comando de conexão de banco de terceiros continua limitado ao banco informado pelo próprio servidor; não deve ser confundido com acesso ao banco privado da dona do bot.

### 14.4. Correções de caminho

O import de utilitários em `src/moderation/mod.js` foi normalizado para `../shared/lib`, evitando referência redundante à raiz.

### 14.5. Limites de validação

O trabalho foi realizado diretamente na branch remota, sem execução no Termux e sem acesso ao `.env` ou aos dados de produção. Não declarar inicialização, conexão PostgreSQL ou comportamento Discord validados em runtime até executar a checklist local.

---

## 15. Atualização de configuração — Fase 3 (2026-12-01)

Esta seção substitui a descrição anterior de `/setup`, `/config` e `/staff` no snapshot antigo.

### 15.1. Painel interativo

- `/config` agora não recebe opções: abre um painel efêmero com páginas.
- `/setup` abre o mesmo painel, como atalho para a configuração inicial.
- Páginas disponíveis:
  - Geral: alternar respostas nos canais e registro de mensagens; escolher retenção.
  - Moderação: exibir permissões ausentes do bot, explicar detecção automática e hierarquia.
  - Equipe: adicionar cargos ou pessoas como moderadores adicionais e remover cadastros manuais.
  - Registros: escolher ou remover o canal de logs.
  - Assistência: mostrar se a IA do servidor está configurada e o modo de persistência; a configuração de credenciais continua em `/ia configurar`.
  - Proprietária: visível somente para IDs em `ownerIds`; permite alterar plano, liberação da IA de moderação e cota diária.
- Os componentes usam IDs com prefixo `lucita:config:`. O handler verifica a autorização em cada interação, inclusive depois de o painel já estar aberto.
- As alterações são persistidas no store e registradas como eventos `config.edit`, `staff.add` ou `staff.remove`.

### 15.2. Autorização de configuração

Para abrir e usar `/config` e `/setup`, a pessoa precisa ser:
- proprietária do servidor;
- possuir `Administrator` ou `ManageGuild` no servidor; ou
- ser a proprietária global do bot.

Cadastros manuais de staff, mesmo que antigos estejam marcados como admin, não substituem as permissões nativas exigidas para configurar o servidor. A autorização para executar comandos de moderação continua seguindo `levelOf()` e sua hierarquia atual.

### 15.3. Equipe e compatibilidade

- O comando slash `/staff` foi removido do conjunto registrado.
- O gerenciamento de cadastros manuais de moderadores foi transferido para a página Equipe de `/config`.
- O painel permite adicionar até cinco cargos ou pessoas por seleção; os cadastros novos recebem nível `mod`.
- Cadastros manuais antigos permanecem no armazenamento e continuam sendo considerados por `levelOf()`. A página Equipe permite removê-los. Cadastros antigos com nível admin são identificados como admin.
- Administradores/moderadores com permissões nativas do Discord continuam sendo detectados automaticamente.

### 15.4. Limites desta fase

- A página Assistência é informativa; credenciais e provedor continuam sendo configurados por `/ia configurar`.
- A conexão de banco de dados próprio de um servidor continua no comando `/banco`.
- Onboarding por DM ainda não foi implementado.
- Não houve migração de dados nem alteração de schema.
- A implementação foi feita sem execução no Termux e sem teste com componentes reais do Discord. Validar compatibilidade dos builders e interações na versão efetivamente instalada de discord.js antes do deploy.

---

## 16. Atualização de onboarding — Fase 4 (2026-12-01)

### 16.1. Módulo

- `src/configuration/onboarding.js` implementa o fluxo de entrada de novos servidores.
- `bot.js` instancia `createOnboarding({ store, mod, log })` e registra os listeners.
- O módulo reutiliza `mod.configPayload(guild, actorId)` para enviar o mesmo painel administrativo usado por `/config`.

### 16.2. Identificação de quem adicionou o bot

- Ao receber `GuildCreate`, o módulo consulta Audit Log usando o tipo `AuditLogEvent.BotAdd`.
- Procura uma entrada cujo alvo seja o próprio bot e cujo registro tenha menos de 10 minutos.
- Faz até três tentativas com intervalo curto para tolerar atraso na atualização do Audit Log.
- A consulta depende da permissão `ViewAuditLog`.
- `GuildCreate` não fornece diretamente o usuário que convidou o bot; nunca assumir que `guild.ownerId` é o convidante.

### 16.3. DM e seleção de servidor

- Quando o convidante é identificado e ainda pode configurar o servidor, recebe uma DM com opção para enviar o painel ao servidor recém-adicionado.
- A DM também oferece seleção de outros servidores em que essa pessoa possua `ManageGuild`, `Administrator` ou seja proprietária.
- A lista de seleção é limitada a 25 opções por limite do Discord.
- Ao selecionar um servidor, a autorização é verificada novamente antes de enviar o painel.

### 16.4. Envio ao servidor e fallback

- O painel é enviado ao canal de sistema, se o bot puder visualizar, enviar mensagens e incorporar links; caso contrário, procura um canal de texto/anúncios com essas permissões.
- O painel é público, mas cada interação revalida `canConfigure()`; usuários sem permissão recebem uma resposta privada de acesso negado.
- Se o Audit Log não estiver disponível, o convidante não puder ser validado ou a DM falhar, o módulo tenta publicar uma orientação simples no canal disponível, direcionando administradores a `/config`.
- O estado de onboarding é salvo em `guilds.settings.onboarding` para evitar repetir mensagens em eventos duplicados.

### 16.5. Limites

- O onboarding não executa configuração automaticamente; somente apresenta o painel e permite que uma pessoa autorizada inicie as alterações.
- Não armazena tokens ou credenciais na mensagem de boas-vindas.
- Não houve alteração de schema SQL: o estado fica no campo `settings` já existente.
- Não foi testado com Audit Log real, DM fechada ou servidor Termux. A validação em ambiente de teste continua obrigatória.

---

## 17. Atualização de permissões de moderação — Fase 5 (2026-12-01)

### 17.1. Permissões por ação

A classificação geral `levelOf()` continua identificando owner/admin/mod, mas cada comando de moderação agora também verifica a permissão nativa específica do Discord.

| Comando | Permissão nativa exigida |
|---|---|
| `/ban`, `/unban` | Ban Members |
| `/kick` | Kick Members |
| `/timeout`, `/untimeout` | Moderate Members |
| `/purge` | Manage Messages |
| `/warn`, `/note` | Moderate Members ou Manage Messages |
| `/casos`, `/caso`, `/botstatus` | Pelo menos uma permissão de moderação |

Proprietário do servidor, Administrador, Gerenciar servidor e proprietária global do bot mantêm acesso administrativo. Cadastros manuais feitos na página Equipe são uma autorização explícita adicional de moderação e continuam permitindo os comandos de moderação.

### 17.2. Hierarquia

A verificação de posição de cargos agora se aplica também a administradores que não sejam o proprietário do servidor, e não apenas ao nível mod. O proprietário do servidor e a proprietária global do bot mantêm a exceção de confiança existente. O bot ainda depende da própria hierarquia de cargos para executar a ação no Discord.

### 17.3. Organização

- Criado `src/moderation/permissions.js` para concentrar classificação, autorização de configuração e autorização por comando.
- `src/moderation/mod.js` consome essa política e mantém os handlers de negócio.
- A autorização de `/config` e `/setup` continua restrita a proprietário do servidor, `ManageGuild`, `Administrator` ou proprietária global do bot.
- O módulo busca o objeto GuildMember quando a interação não contém o cache de cargos esperado.

### 17.4. Limites

- Não foram alterados nomes de comandos públicos de moderação.
- Não foi alterada a hierarquia de níveis armazenados.
- Cadastros manuais antigos continuam válidos.
- Nenhuma dependência, variável de ambiente ou schema foi alterada.
- Não foi possível testar no Discord/Termux; validar todos os casos de permissões antes do deploy.

---

## 18. Atualização de assistência e armazenamento privado — Fase 6 (2026-12-01)

### 18.1. Objetivo e separação

A assistência pessoal pode persistir sua memória em um PostgreSQL privado, separado do armazenamento multi-servidor. O provedor é opcional e fica desligado por padrão. A assistência pública dos servidores continua usando o store público existente.

### 18.2. Variáveis novas do `.env`

Estas variáveis foram implementadas, mas **não foram adicionadas ao `.env` de produção**:

```env
PRIVATE_SQL_ENABLED=false
PRIVATE_DATABASE_URL=postgresql://usuario:senha@127.0.0.1:5432/lucita_private
PRIVATE_SQL_ALLOWED_USERS=ID_DISCORD_1,ID_DISCORD_2
```

- `PRIVATE_SQL_ENABLED`: ativa a persistência privada quando `true`, `1` ou `on`.
- `PRIVATE_DATABASE_URL`: conexão PostgreSQL exclusiva para os dados privados.
- `PRIVATE_SQL_ALLOWED_USERS`: IDs Discord separados por vírgula. `OWNER_ID` é autorizado automaticamente.
- Se a opção estiver ativa sem URL ou com IDs inválidos, a configuração é rejeitada.
- Se `DATABASE_URL` também estiver configurada, o bot recusa a mesma combinação host/porta/banco para evitar misturar o banco multi-servidor com o banco privado.

Para PostgreSQL executando no próprio Termux/celular, a URL pode apontar para `127.0.0.1`, desde que exista um servidor PostgreSQL local configurado e em execução. O bot não instala nem inicia o servidor PostgreSQL.

### 18.3. Implementação

- `src/storage/private-store.js`: provedor privado PostgreSQL, com allowlist e métodos parametrizados.
- `src/storage/private.sql`: tabelas `private_memory_state`, `private_memory_messages`, `private_memory_facts` e `private_memory_reminders`.
- `src/personal/memory.js`: continua mantendo o cache síncrono usado pelo restante da assistência, mas agora pode espelhar mensagens, fatos, lembretes e estado no provedor privado.
- Na primeira inicialização com SQL habilitado e banco vazio, os arquivos locais existentes são copiados para o banco.
- Quando já há dados privados no banco, eles são carregados e espelhados nos arquivos locais, que continuam sendo usados pelo backup existente.
- Falhas de gravação SQL são registradas; a memória local continua funcionando e tenta sincronizar o snapshot completo após uma falha ou no encerramento.
- O encerramento tenta sincronizar a fila, fecha a conexão privada e depois fecha o armazenamento multi-servidor.

### 18.4. Autorização

- A conexão privada não é passada para `src/assistant/assistant.js` nem para módulos públicos de servidores.
- O escopo da memória pessoal atual usa `OWNER_ID`.
- `PRIVATE_SQL_ALLOWED_USERS` autoriza o acesso ao provedor privado e ao comando `/sql status`; o comando apenas confirma conectividade e autorização.
- Não existe execução de SQL arbitrário por comandos ou pela IA. O provedor expõe somente operações pré-definidas e parametrizadas.
- A assistência pessoal continua restrita ao proprietário; permitir que outras pessoas usem conversas pessoais exigirá instâncias de memória separadas por usuário e regras adicionais de privacidade.

### 18.5. Dependência e Termux

- `pg` foi declarado em `package.json` (`^8.13.1`). O código já possuía um adaptador PostgreSQL, mas a dependência não estava declarada.
- `start.sh` agora executa `npm install --no-audit --no-fund` quando `package.json` é mais recente que `node_modules/.package-lock.json`, ou quando as dependências ainda não estão instaladas. Isso permite instalar `pg` na próxima inicialização após atualizar os arquivos.
- Nenhum comando novo de atualização do repositório foi criado.
- Nenhum valor de conexão ou ID autorizado foi colocado no repositório.

### 18.6. Limites e validação

- Não foi testada conexão PostgreSQL local no Termux.
- Não foi alterado o `.env` real.
- O PostgreSQL local precisa ser instalado/configurado separadamente no celular.
- As operações SQL usam parâmetros; não há endpoint de consulta SQL livre.
- A memória local permanece como espelho/backup. Em caso de falha SQL, a sincronização será tentada novamente, mas é necessário validar a recuperação após interrupções abruptas.
- A versão efetivamente instalada do Node, npm e pg não foi verificada.

---

## 19. Auditoria final e atualização do Termux — Fase 7 (2026-12-01)

### 19.1. Verificações estáticas feitas remotamente

- Conferidos todos os imports relativos dos módulos JavaScript da árvore atual; não foram encontrados caminhos relativos sem arquivo correspondente.
- Conferida a lista `REQUIRED_METHODS` do facade de armazenamento contra os métodos presentes nos stores local e PostgreSQL; os métodos obrigatórios foram encontrados nos dois provedores.
- Corrigida a serialização do espelho JSONL da memória para usar quebras de linha reais, não os caracteres literais `\\n`.
- A inicialização do PostgreSQL privado foi movida para antes do login no Discord, evitando que eventos pessoais concorrentes sobrescrevam a memória durante a hidratação.
- O fallback de intents fecha os pools antes de iniciar o processo filho.
- A validação de IDs de allowlist só ocorre quando o SQL privado está habilitado, permitindo manter placeholders no `.env` enquanto a opção estiver desligada.

Essas verificações são estáticas. Não equivalem a `node --check`, testes de integração ou execução no Termux.

### 19.2. CI de sintaxe

Foi adicionado `.github/workflows/syntax.yml`. Em pushes e pull requests, o workflow:
- executa `node --check` em todos os arquivos JavaScript;
- executa `bash -n start.sh`;
- valida o JSON de `package.json`.

O workflow não inicia o bot, não conecta ao Discord e não testa PostgreSQL. Verificar o resultado da execução no GitHub Actions antes da integração.

### 19.3. Atualizador Termux

`start.sh update` foi adicionado com as seguintes proteções:
- exige Git e uma cópia que seja clone Git;
- exige branch `main`;
- exige remote `origin` correspondente a `LucyLeak/Bot-Lucita`;
- recusa `.env` versionado;
- recusa alterações em arquivos versionados;
- faz cópia do `.env` para `$HOME/.lucitabot-backups/`;
- executa `git fetch origin main` e somente `git merge --ff-only origin/main`;
- instala dependências e reinicia o bot após atualização bem-sucedida;
- em falha de fetch/merge, tenta iniciar a versão anterior; se a instalação de dependências falhar, mantém o bot parado para evitar execução incompleta.

O comando só deve ser usado depois que a branch de desenvolvimento estiver integrada à `main` e a pasta do Termux for um clone Git limpo nessa branch. Ele não converte automaticamente uma pasta criada por download manual em clone Git.

### 19.4. Proteção de dados

- `.gitignore` agora ignora `data/` e `backups/`, além de `.env` e `node_modules/`.
- `README.md` apresenta a arquitetura e aponta para os logs de cada fase.
- `PROJECT_STATUS.md` resume as fases, variáveis privadas, validação pendente e condições de merge.
- Nenhuma credencial real, ID de usuário autorizado ou arquivo `.env` foi adicionado.

### 19.5. Estado de integração

A branch `phase-1/estrutura-modular` contém as fases 1 a 7. A `main` deve ser atualizada somente após:
1. workflow de sintaxe aprovado;
2. revisão final do diff;
3. confirmação de que a proprietária aceita integrar sem teste local no Termux, ou validação manual posterior.

Não declarar o bot pronto para produção apenas com CI de sintaxe.



### 19.6. Modelo de ambiente

Foi adicionado `.env.example` com placeholders para variáveis obrigatórias, gateway, presença, dados locais, armazenamento multi-servidor e SQL privado. Ele não contém tokens, IDs reais ou connection strings. A instalação deve copiar o modelo para `.env` e preencher os valores necessários; nunca versionar o `.env` real.


---

## 20. Integração final na main (2026-12-01)

- As fases 1 a 7 foram integradas à `main` pelo PR #1.
- Merge commit: `4bcbf736802f60acb45ebceaf311ff29bbd9d1cf9041b9d6863966d43a4b9ff5`.
- A branch de desenvolvimento permanece disponível como histórico de trabalho.
- Foi feito um commit adicional na `main` para declarar explicitamente `permissions: contents: read` no workflow de sintaxe: `0296210a720b1a70e459d9350f5f15302d5274ceeded291f08a3775b1ed5d703`.
- As execuções anteriores do workflow falharam na etapa Checkout antes de executar Node.js, Bash ou validação do package.json. Uma nova execução após a permissão explícita ainda está pendente; não declarar CI aprovado.
- A integração na `main` não significa que o bot foi testado no Termux. A validação de runtime continua pendente.
- `start.sh update` agora está na `main`, mas só funciona se a instalação do Termux for um clone Git limpo na branch `main`, com remote origin correto. Não presumir que a instalação atual atende a esse requisito.


### 20.1. Resultado final da CI

- O checkout Git tradicional falhou porque o runner tentou buscar o commit de 64 caracteres como remote ref e recebeu `couldn't find remote ref`.
- O workflow foi ajustado para baixar o ZIP da branch `main` pela API do GitHub, sem `actions/checkout`.
- Execução aprovada: run `46602237103`, commit `8adcd07bfe30c49452a4d3d15498910f94ec217b6ec7ea9e127c7099d45bcead`.
- Etapas aprovadas: download do source archive, `node --check` em todos os JavaScript, `bash -n start.sh` e validação JSON de `package.json`.
- Isso confirma sintaxe estática no runner Ubuntu/Node 20, não comportamento em Discord ou Termux.


## 21. Correções de integridade e intents (2026-12-01)

- A URL do gateway não possui mais fallback privado embutido em `bot.js`; `LUCITA_BASE_URL` é obrigatória e validada como URL HTTP(S). O endereço deve existir somente no `.env` local.
- A reconciliação da memória privada compara snapshots completos: estado, mensagens (incluindo texto, edição e exclusão), fatos e lembretes. Se as cópias local e PostgreSQL divergirem e ambas contiverem dados, o bot não sobrescreve nenhuma delas; salva as duas em `DATA_DIR/backups/private-sql-conflicts/` e mantém a sessão em modo local até a divergência ser resolvida.
- Se apenas uma das cópias tiver dados, ela é preservada e sincronizada. Snapshots idênticos podem ser hidratados normalmente.
- Após falha de gravação PostgreSQL, a recuperação envia o snapshot local atual e não executa em seguida uma operação antiga da fila, evitando reverter alterações recentes. O flush também é tentado em encerramento por SIGINT/SIGTERM/SIGHUP, reinício e exceção fatal.
- Backups locais incluem agora `profile.json` e os arquivos JSON/JSONL do armazenamento multi-servidor local (`hub.json`, `hub-messages.jsonl`, `hub-events.jsonl`). Isso não substitui backup independente de bancos PostgreSQL.
- A remoção de integrantes da equipe valida IDs Discord com a expressão regular correta e registra IDs inválidos ignorados.
- A busca de autoconhecimento reconhece nomes-base de arquivos dentro de `src/` e compara `self.js` pelo nome-base.
- `MEMBER_LOG=false` por padrão. Para registrar entrada/saída de membros, use `SERVER_MODE=true`, `MEMBER_LOG=true` e habilite **Server Members Intent** no Developer Portal. O listener já existente só é conectado quando essa opção está ativa.
- `SERVER_MODE=false` continua desativando mensagens e eventos de servidor; isso é intencional, não uma falha do assistente pessoal.

Essas mudanças foram revisadas estaticamente no repositório. A validação de inicialização, Discord real e PostgreSQL ainda precisa ser feita no Termux, com backup prévio de `data/` e do banco.


## 22. Configuração unificada e onboarding de uso único

Esta seção descreve o comportamento atual e substitui referências antigas a `/setup`, `/ia`, `/banco`, `/sql` e comandos de configuração antigos nas seções históricas acima.

### 22.1. Entrada de servidor

- No evento `GuildCreate`, `src/configuration/onboarding.js` tenta identificar quem adicionou o bot por meio do Audit Log.
- A pessoa recebe uma DM explicando os padrões e escolhe primeiro um servidor administrável e depois um canal de texto em que tenha acesso e no qual o bot possa visualizar, enviar mensagens e incorporar links. Para evitar várias consultas REST lentas, o menu usa o servidor recém-adicionado e outras associações já presentes no cache do cliente.
- O bot publica um assistente de configuração no canal selecionado. A publicação traz atalhos para Geral, Assistência, Moderação e Registros, além do botão **Concluir configuração**.
- Ao concluir, `settings.onboarding.completedAt` é persistido e os componentes da mensagem inicial são removidos. O assistente não é enviado de novo. Alterações futuras são feitas em `/config`.
- Se o Audit Log ou a DM não estiverem disponíveis, o bot publica uma orientação no canal padrão, quando possível. Nesse caso, um administrador abre `/config` manualmente.

### 22.2. Painel permanente

- `/config` é o único comando de configuração administrativa de servidores. Não existe mais comando slash `/setup`.
- O painel consulta diretamente as permissões nativas de configuração e não faz a consulta adicional à lista de equipe para autorizar a abertura, reduzindo uma leitura do armazenamento.
- **Assistência** configura, altera e remove o provedor de IA e o banco PostgreSQL próprio; alterna respostas e define o limite por membro/hora.
- O provedor de IA exige URL HTTPS, nome exato do modelo e chave. A API é testada antes de salvar; a chave é criptografada. Uma chave vazia mantém a chave já guardada quando se altera URL/modelo.
- O banco próprio exige PostgreSQL disponível no serviço central e `MASTER_KEY`. A URL é validada e criptografada. A troca de banco não migra dados antigos automaticamente.
- **Moderação** controla a IA opcional de sugestão de motivos e a cota diária. Para administradores do servidor também oferece atalhos para Equipe e configurações gerais. Esse recurso é distinto da assistência de conversação e não depende de plano Básico/IA.
- Não há planos Básico/IA aplicados à assistência. A configuração por servidor é baseada no provedor, banco e limite selecionados.

### 22.3. Comandos e visibilidade

- Removidos do registro de comandos slash: `/setup`, `/ia configurar|status|remover`, `/banco conectar|status|remover` e `/sql status`.
- Comandos pessoais da proprietária recebem `default_member_permissions=0`: ficam ocultos para membros comuns em servidores e continuam disponíveis em DM, sujeitos à verificação de `OWNER_ID`.
- Comandos de moderação recebem permissões padrão alinhadas à ação: Ban Members, Kick Members, Moderate Members ou Manage Messages. Histórico, notas, avisos e status usam Moderate Members como permissão padrão única; permissões múltiplas combinadas seriam avaliadas como requisito conjunto pelo Discord.
- `/privacidade` continua disponível aos membros para consultar/apagar seus próprios dados.
- O comando pessoal `/status` apresenta se a memória privada está usando PostgreSQL ou arquivos locais; não existe mais um comando público separado para esse estado.

### 22.4. Limites e validação

- O limite padrão da assistência é 30 respostas por pessoa a cada hora. O painel permite 10, 30, 60 ou 120; o runtime limita qualquer configuração a 120.
- Sem banco próprio do servidor, histórico e fatos da assistência ficam em RAM e expiram após 30 minutos de inatividade ou no reinício. Com banco próprio, histórico e até 25 fatos por membro são persistidos.
- Os controles de IA e banco são autorizados ao proprietário do servidor (ou à proprietária global do bot); outros administradores podem ajustar opções gerais e o limite.
- A validação desta alteração inclui análise sintática dos arquivos JS e revisão do diff. Continua pendente testar a entrega da DM, menus, modais, permissões de comandos e persistência com Discord/PostgreSQL reais no ambiente Termux.


### Nota de permissões padrão dos comandos

Os comandos de histórico, notas, avisos e status usam `Moderate Members` como permissão padrão do Discord. O uso de uma combinação OR de várias permissões em `default_member_permissions` não implementa um requisito "qualquer uma"; essa propriedade é um bitfield único. Administradores podem conceder exceções para cargos/pessoas em **Configurações do servidor → Integrações → Lucita → Comandos**. Os cadastros manuais da página Equipe continuam sendo verificados pelo bot, mas a visibilidade do slash command também precisa ser permitida pelo Discord.


### 22.5. Diagnóstico da instalação

- A página **Instalação** aparece na raiz de `/config` apenas para o ID da proprietária global do bot.
- Ela mostra se o armazenamento central usa PostgreSQL ou arquivos locais, o estado do PostgreSQL privado pessoal, se `MASTER_KEY` e gateway global estão configurados, o modelo global e os recursos de servidor.
- Nenhuma URL, senha, token, chave de API ou string de conexão é exibida. Esta página substitui a necessidade de `/sql status` para diagnóstico da memória privada.


### Pré-requisito de armazenamento de credenciais

Os formulários de IA e banco próprio exigem `MASTER_KEY` configurada no ambiente do bot. Quando ausente, os controles de configuração ficam desabilitados e as tentativas diretas também são rejeitadas. Nenhuma chave de API ou URL PostgreSQL é armazenada sem criptografia.


### Requisito de chave mestra

`MASTER_KEY` não é opcional para os formulários de configuração de IA e PostgreSQL por servidor. O bot recusa salvar credenciais sem criptografia; a página Assistência desabilita os controles e explica o requisito. A chave é definida pela proprietária da instalação no `.env`, nunca pelo administrador do servidor.


## 23. Personalização local do bot por servidor — Fase 9 (2026-12-02)

Esta seção descreve a página **Personalização** e como a identidade local é aplicada. Ela se soma às seções 21 e 22, sem alterá-las.

### 23.1. O que é salvo

- Campo: `guilds.settings.customization` = `{ nickname, description, avatarUrl }`, nos dois provedores de armazenamento (JSON local e PostgreSQL), sem mudança de schema.
- `nickname`: até 32 caracteres, sem quebras de linha nem menções; vazio significa usar o nome global.
- `description`: até 400 caracteres; proibidas marcas internas (`<mem>`, `<system>`, `<assistant>`, `<user>`) no envio e no uso.
- `avatarUrl`: URL https pública validada por `netsafe.parseHttps` (rejeita IP interno, localhost, `.ts.net`, credenciais embutidas e http).

### 23.2. Onde aparece

- `/config` raiz: título usa o nome local; o embed recebe autor com a foto local quando houver.
- Página Personalização: mostra nome, foto (thumbnail), estado do apelido e descrição; botões para editar (modal com três campos pré-preenchidos) e redefinir.
- Assistente dos servidores: o prompt de sistema apresenta o assistente pelo nome local e inclui a descrição como identidade definida pela administração, sanitizada no uso.
- Onboarding: a DM de entrada e o assistente inicial mencionam a página; o atalho `customization` é aceito no wizard.

### 23.3. Apelido real

- O nome é aplicado como apelido do bot no servidor (`guild.members.me.setNickname`), exigindo a permissão **Alterar apelido**.
- Sem a permissão, a identidade é salva e a página/`followUp` informam o pendenciamento; nada falha silenciosamente.
- No evento de pronto, apelidos personalizados que não correspondem ao estado atual são reaplicados (cobertura para readição do bot).
- O reset remove a personalização e o apelido. A conta global do bot nunca é alterada.

### 23.4. Autorização e eventos

- Pode personalizar quem passa por `canConfigure()`: proprietário do servidor, Administrador/Gerenciar servidor ou proprietária global do bot. O gate de proprietário exclusivo continua restrito a IA e banco.
- Alterações registram `config.edit` com payload `{ customization: { nickname, descriptionSet, avatarSet } }`.

### 23.5. Verificação e limites

- Verificações locais: `node --check` em todos os JavaScript, `bash -n start.sh` e smoke test com `discord.js` real e mocks (`scripts-smoke/smoke-config-panel.js`; requer `npm install` antes). O smoke test cobre registro de comandos, permissões padrão, renderização do painel e identidade aplicada.
- Pendente: modais reais, aplicação do apelido com/sem permissão, prompt da assistência com persona em conversa real e persistência em PostgreSQL.
- A descrição é instrução de persona da administração do servidor: qualquer novo uso deve mantê-la sanitizada e limitada.
