# Log de execução — Fase 3: configuração interativa

- Projeto: `LucyLeak/Bot-Lucita`
- Branch: `phase-1/estrutura-modular`
- Data: 2026-12-01
- Escopo: substituir a configuração por opções soltas por um painel interativo e migrar a administração manual da equipe para dentro dele.

## 1. Alterações realizadas

1. `/config` passou a ser um comando sem opções que abre um painel efêmero.
2. `/setup` passou a abrir o mesmo painel para configuração inicial.
3. Criadas páginas interativas:
   - **Geral:** ativar/desativar respostas nos canais, ativar/desativar registro de mensagens e escolher período de retenção.
   - **Moderação:** mostrar permissões ausentes do bot, explicar detecção automática das permissões nativas e hierarquia.
   - **Equipe:** adicionar cargos ou usuários como moderadores adicionais e remover cadastros manuais.
   - **Registros:** selecionar canal de texto/anúncios ou remover canal de logs.
   - **Assistência:** mostrar status do provedor de IA do servidor e se há banco próprio/memória persistente.
   - **Proprietária:** página visível apenas para IDs em `ownerIds`, para plano, liberação da IA de moderação e cota diária.
4. Os componentes usam custom IDs com prefixo `lucita:config:`; o handler valida novamente a permissão em cada interação.
5. O handler adia a atualização dos componentes antes das operações de armazenamento para reduzir o risco de expiração do prazo de interação do Discord.
6. As mudanças são salvas no store e registradas em eventos.
7. Removida a definição slash e o handler do comando `/staff`. O gerenciamento de cadastros manuais foi incorporado à página Equipe.
8. Cadastros manuais existentes não são apagados. Continuam sendo considerados pela lógica de moderação e podem ser removidos no painel.
9. Adições pelo painel recebem nível `mod`; a autorização admin continua baseada nas permissões nativas/nível atual e não há botão para conceder admin manual.
10. A autorização de configuração foi separada da autorização geral de moderação: somente proprietário do servidor, usuário com `Administrator`/`ManageGuild`, ou proprietária global do bot pode abrir e operar o painel.
11. A página de configuração da proprietária só é exibida para IDs autorizados e as ações de plano/IA/cota verificam novamente esse ID.
12. A função `levelOf()` foi reforçada para buscar o membro do servidor quando a representação da interação não contém cache de cargos, preservando a checagem de cadastros manuais.

## 2. O que foi preservado

- Comandos de punição, casos, status, banco e IA não foram removidos.
- A detecção automática de permissões nativas do Discord não foi alterada.
- A hierarquia de moderação não foi alterada.
- Dados e schemas existentes não foram migrados.
- Nenhuma dependência ou variável de ambiente foi adicionada.
- `start.sh` e `package.json` permanecem inalterados.
- A página Assistência não mostra nem altera credenciais; `/ia configurar` continua responsável por receber URL/modelo/chave.
- A conexão de banco fornecida pelo próprio servidor continua separada do banco privado da dona.

## 3. Observações importantes

- O registro global de comandos é feito por PUT com a lista consolidada do bot. Ao publicar a branch, `/staff` deixará de ser registrado e `/config` será atualizado para não aceitar opções antigas.
- O painel da equipe lista até 12 entradas na descrição e oferece remoção para até 25 entradas por vez, respeitando o limite de opções do Discord. Se houver mais de 25 cadastros, será necessário implementar paginação em uma melhoria futura.
- A lista de períodos de retenção apresenta opções predefinidas: 7, 30, 90, 180, 365, 730, 1095, 1825 e 3650 dias.
- A página Assistência é informativa por enquanto. A migração de `/ia configurar` para modal/painel poderá ser feita depois sem expor a chave em mensagens.
- O painel ainda não inclui a configuração de onboarding, que pertence à Fase 4.

## 4. Validação pendente

Nenhum teste foi executado no Termux ou em uma instância Discord real. Não declarar esta fase validada em runtime. Testar:
- sintaxe dos arquivos JavaScript;
- registro e substituição de comandos globais;
- acesso de proprietário, ManageGuild, Administrator, staff admin manual e moderador comum;
- acesso negado a membros sem permissão;
- todos os botões e menus de seleção;
- persistência em store local e PostgreSQL;
- componentes antigos/expirados;
- compatibilidade de `ChannelSelectMenuBuilder`, `RoleSelectMenuBuilder`, `UserSelectMenuBuilder` e `StringSelectMenuBuilder` com a versão instalada de discord.js.

## 5. Próxima fase

Fase 4: onboarding quando o bot entra em um servidor. Implementar identificação do convidante via Audit Log quando disponível, DM de apresentação/setup, seleção de servidores que a pessoa administra e fallback seguro para DM fechada ou ausência de registro. Não presumir que `GuildCreate` fornece o usuário que adicionou o bot.

## 6. Orientações para a próxima IA

1. Ler as seções 13, 14 e 15 de `AI_CONTEXT.md).
2. Ler este log e conferir a branch antes de editar.
3. Não restaurar `/staff` como comando slash; a gestão manual está no painel.
4. Não permitir que staff admin manual abra `/config`; a política é proprietário do servidor, `ManageGuild`, `Administrator` ou proprietária global do bot.
5. Ao ampliar o painel, manter os custom IDs sob o prefixo `lucita:config:` e revalidar autorização em toda interação.
6. Nunca mostrar chaves de API, URLs completas de banco ou segredos nos embeds.
7. Continuar pela Fase 4 e registrar cada alteração em log próprio.
