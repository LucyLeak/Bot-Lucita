# Log de execução — Fase 5: permissões e moderação

- Projeto: `LucyLeak/Bot-Lucita`
- Branch: `phase-1/estrutura-modular`
- Data: 2026-12-01
- Escopo: separar a política de autorização da lógica de comandos e impedir que uma permissão de moderação limitada autorize indevidamente todas as ações.

## 1. Alterações realizadas

1. Criado `src/moderation/permissions.js`.
2. Movidas para esse módulo as funções de classificação de nível, autorização de configuração e autorização por comando.
3. Mantida a classificação geral:
   - proprietária global do bot: owner;
   - proprietário do servidor, Administrator ou ManageGuild: admin;
   - staff manual e permissões de moderação nativas: mod.
4. Adicionada autorização por ação:
   - `/ban` e `/unban`: BanMembers;
   - `/kick`: KickMembers;
   - `/timeout` e `/untimeout`: ModerateMembers;
   - `/purge`: ManageMessages;
   - `/warn` e `/note`: ModerateMembers ou ManageMessages;
   - `/casos`, `/caso` e `/botstatus`: pelo menos uma permissão de moderação.
5. Proprietário do servidor, Administrador, ManageGuild e proprietária global mantêm acesso administrativo.
6. Cadastros manuais na página Equipe continuam sendo autorização explícita e permitem a utilização dos comandos de moderação, sem conceder acesso ao painel de configuração.
7. A busca do membro foi centralizada e passou a buscar um GuildMember quando a interação não contém cache de cargos.
8. A verificação de hierarquia de cargos passou a valer para administradores comuns também, não apenas para o nível mod. Proprietário do servidor e proprietária global do bot mantêm a exceção existente.
9. `src/moderation/mod.js` passou a usar a política centralizada antes de executar o handler de cada comando.

## 2. O que foi preservado

- Nenhum nome de comando de moderação foi alterado.
- Nenhum comando foi removido nesta fase.
- Cadastros de staff existentes continuam no armazenamento.
- A política de configuração do servidor permanece separada da política de moderação.
- Nenhuma dependência ou variável de ambiente foi alterada.
- Nenhum schema SQL ou arquivo de dados foi modificado.
- `start.sh` e o ponto de entrada continuam iguais.

## 3. Motivo da mudança

Antes, qualquer usuário que recebesse o nível genérico `mod` por possuir uma única permissão (por exemplo, Manage Messages) podia tentar executar comandos como banimento. A API do Discord ainda poderia rejeitar algumas ações por permissões do bot, mas isso não substitui a autorização do usuário que iniciou o comando.

Agora, a permissão do autor é verificada por comando, evitando que uma permissão limitada conceda poderes que ela não representa.

## 4. Validação pendente

Não houve teste no Termux nem no Discord. Testar:
- usuário com somente BanMembers;
- usuário com somente KickMembers;
- usuário com somente ModerateMembers;
- usuário com somente ManageMessages;
- usuário com múltiplas permissões;
- staff manual adicionado pelo painel;
- staff admin antigo;
- administrador com cargo abaixo do alvo;
- proprietário do servidor;
- proprietária global do bot;
- hierarquia do próprio cargo do bot.

## 5. Próxima fase

Fase 6: assistência pessoal e armazenamento privado. Criar uma fronteira de armazenamento própria para a assistência da proprietária, com opção SQL configurada no `.env`, allowlist de usuários e nenhuma reutilização da conexão ou dos dados públicos multi-servidor. Preservar o modo local atual e garantir migração compatível dos dados pessoais.

## 6. Orientações para a próxima IA

1. Ler as seções 13 a 17 de `AI_CONTEXT.md) e os logs anteriores.
2. Ler `src/moderation/permissions.js` antes de alterar permissões.
3. Ao adicionar um comando de moderação, adicionar sua permissão específica em `COMMAND_PERMISSIONS`.
4. Não usar apenas `levelOf()` como autorização final de uma ação.
5. Manter `canConfigure()` mais restrita que a permissão genérica de staff.
6. Continuar para a Fase 6 e registrar as decisões de armazenamento privado.
