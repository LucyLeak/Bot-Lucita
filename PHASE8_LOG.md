# Fase 8 — Configuração centralizada e onboarding (2026-12-01)

## Alterações

- Removido o comando slash `/setup`; a configuração inicial passa a ser iniciada pela DM enviada quando o bot entra em um servidor.
- O responsável escolhe o servidor e, em seguida, um canal de texto em que o bot tenha permissões para publicar o painel.
- O painel `/config` ganhou configuração de IA e banco por formulários; URLs, modelo e chave são validados antes de salvar, e segredos continuam criptografados.
- Removidos os comandos públicos `/ia`, `/banco` e `/sql`; o comando `/privacidade` continua disponível aos membros.
- Adicionados controles funcionais às páginas Assistência e Moderação.
- Removida a distinção de plano básico/plano IA da interface e do bloqueio da IA de moderação. A IA dos servidores depende do provedor configurado, não de um plano fictício.
- A página Assistência informa os limites operacionais: 120 respostas por membro/hora, intervalo mínimo de 2,5 segundos e até 5 conversas simultâneas por servidor.
- O painel permite marcar a configuração inicial como concluída.
- A abertura de `/config` deixa de consultar o nível completo da equipe antes de validar a permissão administrativa, evitando uma consulta redundante.

## Segurança e compatibilidade

- Configuração continua limitada ao proprietário do servidor, Administrador ou Gerenciar servidor.
- URL de IA continua restrita a HTTPS público e a chave é armazenada pelo cofre.
- Banco próprio continua disponível apenas quando o armazenamento central está em PostgreSQL; a URL é verificada antes de ser salva.
- O registro global de comandos é reconstruído pelo `bot.js`, removendo comandos antigos que deixaram de existir.

## Validação pendente

- Parsing estático de JavaScript executado nos quatro arquivos alterados: `bot.js`, `src/assistant/assistant.js`, `src/configuration/onboarding.js` e `src/moderation/mod.js`; todos passaram.
- CI de sintaxe do GitHub Actions ainda precisa ser confirmada.
- Teste real de Audit Log, DM, seleção de servidor/canal, modais, permissões e persistência no Discord.
- Teste de conexão PostgreSQL em ambiente de teste.
- Não declarar pronto para produção antes da validação no Termux/Discord.
