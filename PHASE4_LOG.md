# Log de execução — Fase 4: onboarding de novos servidores

- Projeto: `LucyLeak/Bot-Lucita`
- Branch: `phase-1/estrutura-modular`
- Data: 2026-12-01
- Escopo: receber a entrada do bot em servidores com uma apresentação e caminho guiado para abrir o painel de configuração.

## 1. Alterações realizadas

1. Criado `src/configuration/onboarding.js`.
2. Integrado ao `bot.js` por meio de `createOnboarding({ store, mod, log })`.
3. O módulo escuta `GuildCreate` e consulta o Audit Log com `AuditLogEvent.BotAdd` para identificar o executor cujo alvo é o próprio bot.
4. A consulta tenta novamente até três vezes para tolerar atraso de propagação do registro.
5. O responsável recebe DM com botão para enviar o painel ao servidor recém-adicionado.
6. A DM oferece uma lista dos outros servidores em que a mesma pessoa tem permissão de configuração, limitada a 25 opções pelo limite do Discord.
7. Ao selecionar um servidor, o bot verifica novamente a associação e as permissões da pessoa.
8. O painel é enviado ao canal de sistema se possível; caso contrário, ao primeiro canal de texto/anúncios em que o bot tenha permissões de visualizar, enviar mensagens e incorporar links.
9. O envio reutiliza `mod.configPayload()`, portanto o painel do onboarding e o painel de `/config` compartilham a mesma interface e os mesmos controles.
10. O painel enviado ao servidor continua protegido por `canConfigure()` em todas as interações.
11. Se não for possível consultar Audit Log, validar o executor ou enviar DM, o bot tenta publicar no servidor uma mensagem simples orientando um administrador a usar `/config`.
12. O estado do onboarding é salvo no campo `settings.onboarding` já existente, evitando repetir a apresentação caso o evento seja duplicado.
13. A função `configPayload()` foi exposta pelo módulo de moderação para permitir que o onboarding gere o painel sem duplicar a lógica de configuração.

## 2. Regras de segurança

- Não se presume que o proprietário do servidor foi quem adicionou o bot.
- Não se presume que `GuildCreate` contém o executor.
- O executor precisa ser validado como proprietário do servidor ou possuir `ManageGuild`/`Administrator`.
- A autorização é revalidada quando a pessoa solicita o envio do painel a outro servidor.
- Nenhuma chave de API, token ou URL de banco é enviada na DM ou no canal.
- O painel enviado ao canal é público, mas ações são bloqueadas para usuários sem permissão e respondidas privadamente.

## 3. Fallbacks

- Sem `ViewAuditLog` ou sem entrada correspondente: mensagem de orientação no servidor, se houver canal adequado.
- DM fechada: tenta enviar a orientação no servidor.
- Sem canal adequado: registra o motivo no log do processo.
- Sem permissão de configuração no servidor selecionado: recusa o envio do painel.

## 4. Persistência

O estado de onboarding é armazenado dentro de `guilds.settings`, campo JSON já existente nos dois provedores. Nenhuma migration ou alteração de schema foi necessária.

## 5. Validação pendente

Não foram executados testes reais. Validar em ambiente de teste:
- Audit Log com e sem `ViewAuditLog`;
- evento BotAdd recente e entrada antiga;
- DM aberta e DM bloqueada;
- usuário com ManageGuild, Administrator, proprietário e usuário sem permissão;
- seleção entre múltiplos servidores;
- canal de sistema indisponível e fallback para outro canal;
- ausência de canais em que o bot possa enviar mensagens;
- repetição de `GuildCreate` sem DMs duplicadas;
- interação do painel público por admin e por membro comum.

## 6. Próxima fase

Fase 5: consolidar a experiência de moderação para servidores públicos. Revisar comandos e categorias, permissões automáticas, logs, punições e hierarquia; preservar comandos públicos e comportamento existente. O foco será organização e consistência, não remover recursos.

## 7. Orientações para a próxima IA

1. Ler `AI_CONTEXT.md` seções 13 a 16 e os logs de fases anteriores.
2. Ler este log antes de alterar onboarding.
3. Não presumir que Audit Log sempre identifica o convidante; manter fallback.
4. Não enviar painel a pessoa que perdeu as permissões.
5. Manter `settings.onboarding` como chave de idempotência.
6. Não publicar segredos em DM ou canais.
7. Prosseguir para Fase 5 e registrar todas as mudanças.
