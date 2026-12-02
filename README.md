# Bot-Lucita

Bot de Discord em Node.js com Discord.js 14, organizado por domínios e executado no Termux por meio de `start.sh`.

## Instalação rápida no Termux

O jeito mais simples é copiar **a linha inteira abaixo**, colar no Termux e executar. Ela instala as ferramentas necessárias, baixa o repositório ou atualiza a pasta existente, prepara o ambiente e inicia o bot.

```bash
pkg update -y && pkg install -y git nodejs-lts tmux nano && D="$HOME/bot-lucita" && if [ -d "$D/.git" ]; then test "$(git -C "$D" branch --show-current)" = "main" && case "$(git -C "$D" remote get-url origin 2>/dev/null)" in *LucyLeak/Bot-Lucita*) git -C "$D" pull --ff-only origin main ;; *) echo "ERRO: a pasta existe como Git, mas não aponta para LucyLeak/Bot-Lucita."; exit 1 ;; esac; elif [ -d "$D" ]; then T="$HOME/.bot-lucita-clone-$$" && git clone --branch main https://github.com/LucyLeak/Bot-Lucita.git "$T" && cp -a "$T"/. "$D"/ && rm -rf "$T"; else git clone --branch main https://github.com/LucyLeak/Bot-Lucita.git "$D"; fi && cd "$D" && chmod +x start.sh && if [ ! -f .env ]; then cp .env.example .env && nano .env; fi && ./start.sh install && ./start.sh start
```

### O que esse comando faz

1. Atualiza a lista de pacotes do Termux e instala Git, Node.js LTS, tmux e nano.
2. Usa a pasta `$HOME/bot-lucita` como local de instalação.
3. Se a pasta não existir, clona a branch `main` do GitHub.
4. Se a pasta já for um clone deste repositório na branch `main`, baixa e aplica as atualizações com fast-forward. Alterações locais incompatíveis não são sobrescritas à força.
5. Se a pasta existir, mas ainda não for um clone Git (por exemplo, uma instalação antiga feita por ZIP), baixa uma cópia Git temporária e atualiza os arquivos existentes por cima. Esse processo preserva arquivos locais que não vêm no repositório, incluindo `.env`, `data/`, `backups/` e `node_modules/`. Arquivos antigos que deixaram de existir no projeto não são apagados automaticamente.
6. Cria o `.env` a partir de `.env.example` somente quando ainda não existe e abre o editor nano para configuração. Um `.env` já existente nunca é substituído por esse comando.
7. Instala o comando `Lucitaaabot` no Termux e inicia o bot em uma sessão tmux.

> **Importante:** não compartilhe seu `.env`. Ele contém o token do Discord e outras credenciais. O comando preserva o arquivo existente; faça também uma cópia de segurança própria antes de atualizações importantes.

## Configuração inicial

Na primeira instalação, o editor nano abrirá o arquivo `.env`. Preencha pelo menos:

| Variável | O que colocar |
| --- | --- |
| `DISCORD_TOKEN` | Token do bot, obtido no Discord Developer Portal, na página **Bot** da aplicação. |
| `OWNER_ID` | Seu ID numérico de usuário do Discord, com o Modo Desenvolvedor ativado para copiá-lo. |
| `LUCITA_BASE_URL` | URL base do seu gateway, terminando normalmente em `/v1`. É obrigatória e não há endpoint padrão embutido. |
| `LUCITA_API_KEY` | Chave do gateway de IA. Se estiver vazia, o bot tenta ler `GATEWAY_KEY` em `~/.ecolucitaaa/gateway/keys.env`. |

As demais opções estão comentadas em `.env.example`. Alguns detalhes importantes:

- `SERVER_MODE=false` mantém os recursos de conversa em servidores desativados. Para ativá-los, altere para `SERVER_MODE=true`.
- Com `SERVER_MODE=true`, habilite **Message Content Intent** em Discord Developer Portal → sua aplicação → **Bot** → **Privileged Gateway Intents**.
- `MEMBER_LOG=true` junto de `SERVER_MODE=true` registra entradas e saídas de membros. Habilite também **Server Members Intent**; mantenha desligado se não precisar desses eventos.
- `ONLINE_WATCH=true` permite acompanhar presença. Para isso, habilite também **Presence Intent** no mesmo local. Se não quiser esse recurso, use `ONLINE_WATCH=false`.
- `MASTER_KEY` é obrigatória para configurar IA e bancos PostgreSQL próprios dos servidores, pois as credenciais são criptografadas antes de serem salvas. Sem ela, os formulários ficam desabilitados. Gere uma chave com:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
  Copie o resultado para `MASTER_KEY=` no `.env` e guarde-o em local seguro. Perder essa chave pode impedir a leitura de segredos criptografados.
- Não ative `PRIVATE_SQL_ENABLED` sem configurar também um PostgreSQL privado e `PRIVATE_DATABASE_URL`. O padrão é desligado.

No nano, salve com **Ctrl+O**, pressione **Enter** e saia com **Ctrl+X**. Depois disso, o comando de instalação continua e tenta iniciar o bot. Se você já tinha um `.env`, revise-o manualmente quando novas versões adicionarem opções.

### Criar e convidar o bot no Discord

1. Acesse [Discord Developer Portal](https://discord.com/developers/applications) e crie uma aplicação.
2. Na seção **Bot**, adicione o bot e copie o token. Se o token já tiver sido exposto, gere outro antes de usar.
3. Em **OAuth2 → URL Generator**, selecione os escopos `bot` e `applications.commands`.
4. Selecione somente as permissões necessárias para as funções que pretende usar. Para moderação, o bot precisa das permissões correspondentes e de uma posição de cargo acima dos cargos que irá moderar.
5. Abra o link gerado e adicione o bot ao servidor desejado.

## Configuração em servidores Discord

Quando a Lucita entra em um servidor, tenta identificar quem a adicionou pelo Audit Log e envia uma DM com as instruções. Na DM, a pessoa escolhe o servidor e depois um canal onde tenha acesso e onde a Lucita possa publicar mensagens e embeds. O assistente de configuração aparece nesse canal uma única vez.

O assistente inicial começa com respostas desligadas, limite de 30 respostas por pessoa/hora, nenhuma IA de servidor configurada e sem banco próprio conectado. O servidor pode configurar URL HTTPS, modelo e chave da própria API em **Assistência**. A chave é validada e guardada criptografada. Não existe plano Básico/IA para a assistência. Sem banco próprio, o histórico da assistência fica temporário em RAM; com PostgreSQL próprio, os dados ficam persistidos no banco do servidor.

Ao concluir, o assistente inicial remove seus próprios botões e não é enviado novamente. Para alterações futuras, use apenas **`/config`**. As páginas Assistência e Moderação têm controles para as opções disponíveis; a página Moderação também oferece atalhos para Equipe e configurações gerais. Credenciais e URLs são preenchidas em formulários privados, não em comandos slash. Os comandos técnicos antigos `/ia`, `/banco`, `/sql` e `/setup` não são mais registrados.

Comandos pessoais da proprietária ficam ocultos nas guildas e são usados em DM. Comandos de moderação recebem permissões padrão do Discord para não aparecerem para membros sem as permissões correspondentes.

## Comandos do bot no Termux

Depois da instalação, o comando global `Lucitaaabot` pode ser usado de qualquer diretório:

| Comando | Ação |
| --- | --- |
| `Lucitaaabot` | Inicia o bot. |
| `Lucitaaabot start` | Inicia o bot. |
| `Lucitaaabot stop` | Para o bot. |
| `Lucitaaabot restart` | Reinicia o bot. |
| `Lucitaaabot status` | Mostra se está rodando e exibe as últimas linhas do log. |
| `Lucitaaabot logs` | Acompanha os logs em tempo real. |
| `Lucitaaabot update` | Atualiza pelo GitHub e reinicia. |

Também é possível executar os mesmos comandos dentro da pasta do projeto usando `./start.sh`, por exemplo:

```bash
cd ~/bot-lucita
./start.sh status
./start.sh logs
```

Para sair da visualização contínua de logs, use **Ctrl+C**. Isso encerra a visualização, não necessariamente o bot que está rodando na sessão tmux.

## Atualizar o bot

A atualização recomendada é:

```bash
Lucitaaabot update
```

Ou, dentro da pasta:

```bash
./start.sh update
```

O atualizador:

- exige um clone Git do repositório correto, na branch `main`;
- recusa atualizar se houver alterações locais em arquivos versionados, para não apagá-las;
- faz backup do `.env` em `$HOME/.lucitabot-backups/`;
- baixa a versão nova com fast-forward, sem forçar sobrescrita;
- instala as dependências e inicia o bot novamente.

Se a instalação antiga foi feita por ZIP, use a **linha de instalação rápida** acima uma vez. Ela incorpora os metadados Git à pasta existente, preservando o `.env` e os dados locais. Depois disso, `Lucitaaabot update` poderá ser usado normalmente, desde que a cópia permaneça na branch `main` e sem alterações locais em arquivos versionados.

## Solução de problemas

- **"faltou o .env"**: entre em `~/bot-lucita`, copie `.env.example` para `.env` e preencha as variáveis obrigatórias.
- **"DISCORD_TOKEN ausente"**: confira `DISCORD_TOKEN=` no `.env`.
- **"OWNER_ID ausente/inválido"**: use seu ID numérico do Discord, não seu nome ou `@usuário`.
- **"Sem chave do gateway"**: preencha `LUCITA_API_KEY` ou configure `GATEWAY_KEY` no arquivo de fallback indicado acima.
- **O bot inicia e para**: execute `Lucitaaabot logs` e confira a mensagem de erro.
- **Comandos não aparecem**: aguarde alguns instantes após o login; o bot registra os comandos de aplicação no Discord ao iniciar.
- **Erro de permissão de moderação**: confira as permissões do bot e a hierarquia dos cargos no servidor.

## Estrutura do projeto

- `src/core/`: carregamento de ambiente e registro de comandos.
- `src/moderation/`: moderação, permissões e painel administrativo.
- `src/assistant/`: assistência oferecida aos servidores.
- `src/personal/`: assistência pessoal, memória, perfil e backups.
- `src/configuration/`: onboarding de novos servidores.
- `src/storage/`: armazenamento local, PostgreSQL multi-servidor e PostgreSQL privado.
- `src/shared/`: utilitários compartilhados.
- `bot.js`: ponto de entrada mantido na raiz.
- `start.sh`: gerenciamento do processo no Termux.

## Documentação para manutenção

- [Contexto técnico completo para desenvolvedores e IAs](AI_CONTEXT.md)
- [Status consolidado das fases](PROJECT_STATUS.md)
- [Log da Fase 1](PHASE1_LOG.md)
- [Log da Fase 2](PHASE2_LOG.md)
- [Log da Fase 3](PHASE3_LOG.md)
- [Log da Fase 4](PHASE4_LOG.md)
- [Log da Fase 5](PHASE5_LOG.md)
- [Log da Fase 6](PHASE6_LOG.md)
- [Log da Fase 7](PHASE7_LOG.md)
- [Log da Fase 8](PHASE8_LOG.md)
- [Log da Fase 9](PHASE9_LOG.md)

## Armazenamento privado opcional

A assistência pessoal continua funcionando em armazenamento local por padrão. Para usar PostgreSQL privado, consulte a seção correspondente de `AI_CONTEXT.md` e `PHASE6_LOG.md`. Não coloque credenciais reais no repositório.

## Estado do projeto

As fases 1 a 7 foram integradas à `main` pelo [PR #1](https://github.com/LucyLeak/Bot-Lucita/pull/1). As fases 8 (configuração unificada e onboarding de uso único) e 9 (personalização local por servidor) estão na branch `phase-9` aguardando revisão e merge. A execução no Termux e a validação de runtime precisam ser verificadas no dispositivo que hospeda o bot.


## Configuração e permissões

- `/config` abre o painel persistente para proprietários e administradores do servidor com **Gerenciar servidor**.
- `/setup` não é um comando slash. O assistente inicial é enviado por DM quando a Lucita entra no servidor e é concluído pelo botão no painel publicado.
- IA, modelo, URL HTTPS e banco PostgreSQL próprio são administrados na página **Assistência**. A URL e a chave da IA são específicas do servidor e nunca são herdadas do gateway privado da proprietária do bot.
- A página **Moderação** concentra o controle da IA que sugere motivos e sua cota; isso não é um plano de IA para o bot.
- A página **Instalação**, visível somente para a proprietária global do bot, substitui o antigo `/sql status` e mostra o estado do PostgreSQL pessoal, banco central, gateway e criptografia sem expor URLs ou segredos.
- `/ia`, `/banco` e `/sql` deixaram de ser comandos slash. O comando pessoal `/status` continua mostrando um resumo do armazenamento pessoal.
- Comandos pessoais são ocultos nas guildas por padrão e continuam restritos à proprietária em DM. Comandos de moderação recebem permissões padrão específicas do Discord.


### Visibilidade dos comandos de moderação

Os comandos de ação são exibidos conforme a permissão padrão correspondente do Discord: banimento, expulsão, castigo ou gerenciamento de mensagens. Comandos de histórico, notas, avisos e status usam **Moderate Members** como permissão padrão. Um administrador pode conceder acesso adicional a cargos/pessoas manualmente em **Configurações do servidor → Integrações → Lucita → Comandos**. O cadastro em Equipe autoriza a ação no bot, mas não substitui as permissões de visibilidade de comandos definidas pelo Discord.


**Pré-requisito de segurança:** a proprietária da instalação precisa configurar `MASTER_KEY` no `.env` do bot para habilitar os formulários que armazenam chaves de IA e URLs PostgreSQL criptografadas. Sem ela, essas opções ficam desabilitadas no painel, em vez de aceitar credenciais sem proteção.
