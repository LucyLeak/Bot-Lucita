# Log de execução — Fase 8: configuração unificada e onboarding de uso único

- Projeto: `LucyLeak/Bot-Lucita`
- Branch de trabalho: `phase-9` (consolida `fix/data-persistence-and-discord-events` e `feat/one-time-setup-and-config-panel`)
- Data: 2026-12-01
- Escopo: extinguir `/setup`, `/ia`, `/banco` e `/sql` como comandos slash, centralizar tudo no painel `/config`, transformar o onboarding em assistente de uso único enviado uma única vez e alinhar a visibilidade dos comandos às permissões do Discord.

## 1. Alterações realizadas

### Onboarding de uso único
1. Removido o comando slash `/setup`.
2. Ao entrar em um servidor, o bot identifica quem o adicionou pelo Audit Log (`AuditLogEvent.BotAdd`) e envia uma DM explicando os padrões (respostas desligadas, limite padrão de 30 respostas por pessoa/hora, IA própria ainda não configurada, banco próprio opcional, sem planos Básico/IA).
3. Na DM, a pessoa escolhe primeiro o servidor administrável e depois o canal onde o painel será publicado. O menu prioriza o servidor recém-adicionado e usa o cache do cliente nas demais guildas para não disparar uma consulta REST por servidor.
4. O assistente publicado no canal tem atalhos para Geral, Assistência, Moderação e Registros, além do botão **Concluir configuração**.
5. `settings.onboarding.completedAt` marca a conclusão; o assistente não é enviado novamente e os componentes da mensagem inicial são removidos. Alterações futuras ficam em `/config`.
6. Fallbacks preservados: sem Audit Log, sem DM ou sem permissão do convidante, o bot publica orientação simples no canal possível direcionando um administrador a `/config`.
7. Publicações duplicadas são bloqueadas por estado em `settings.onboarding` e por trava em memória por servidor.

### Painel `/config` unificado
8. IA do servidor (`/ia configurar|status|remover`), banco próprio (`/banco conectar|status|remover`) e diagnóstico privado (`/sql status`) foram extintos como comandos e incorporados ao painel.
9. Página **Assistência**: configura, altera e remove o provedor de IA (URL HTTPS, modelo, chave testada antes de salvar e criptografada) e o banco PostgreSQL próprio; alterna respostas e define o limite por membro/hora (10/30/60/120, teto de 120 no runtime).
10. Página **Moderação**: IA opcional de sugestão de motivos e cota diária (controladas pela proprietária global), com atalhos para Equipe e Geral.
11. Página **Instalação** (só para a proprietária global): diagnóstico do armazenamento central, PostgreSQL privado, `MASTER_KEY`, gateway, modelo e recursos de servidor, sem expor credenciais. Substitui o `/sql status`.
12. A abertura do `/config` valida apenas as permissões nativas, sem consultar a lista de equipe, removendo uma leitura do armazenamento por abertura (correção da lentidão relatada).

### Planos e visibilidade
13. Removida a distinção "plano Básico"/"plano IA" da interface e do bloqueio da IA. O uso da assistência depende do provedor configurado pelo servidor, do banco e do limite escolhido.
14. Comandos pessoais da proprietária recebem `default_member_permissions=0`: ocultos para membros comuns em servidores e mantidos em DM com verificação de `OWNER_ID`.
15. Comandos de moderação recebem permissões padrão alinhadas à ação (`/ban` e `/unban` → Ban Members; `/kick` → Kick Members; `/timeout`/`/untimeout` → Moderate Members; `/purge` → Manage Messages; históricos, notas, avisos e status → Moderate Members).
16. `/privacidade` permanece disponível aos membros.

### Integridade (fix/data-persistence)
17. Reconciliação da memória privada compara snapshots completos; divergências com dados nas duas pontas não sobrescrevem nada — as duas cópias vão para `DATA_DIR/backups/private-sql-conflicts/` e a sessão segue em modo local.
18. Flush da memória privada em SIGINT/SIGTERM/SIGHUP, `/reiniciar` e exceção fatal; após falha de gravação, a recuperação envia o snapshot atual em vez de operação antiga da fila.
19. Backups locais passam a incluir `profile.json` e os arquivos do hub multi-servidor (`hub.json`, `hub-messages.jsonl`, `hub-events.jsonl`).
20. `LUCITA_BASE_URL` não tem mais endpoint privado embutido no código; é obrigatória e validada.
21. `MEMBER_LOG=false` por padrão; o listener de entrada/saída de membros só é conectado quando ativo.

## 2. O que foi preservado
- Nenhum comando de punição, caso, status ou privacidade foi removido ou renomeado.
- A IA dos servidores continua usando o provedor do próprio servidor, nunca o gateway da proprietária.
- A chave de IA e a URL do banco continuam criptografadas com `MASTER_KEY`; sem a chave mestra, os formulários ficam desabilitados.
- A hierarquia de moderação e a autorização por ação (Fase 5) continuam em `src/moderation/permissions.js`.
- `bot.js`, `start.sh` e `package.json` continuam como pontos de entrada.

## 3. Segurança
- IA e banco próprio só são alterados pelo proprietário do servidor ou pela proprietária global do bot.
- URL de IA validada como HTTPS pública por `netsafe.js`; chave testada antes de salvar e nunca exibida de volta.
- A página Instalação não exibe URLs, senhas, tokens ou strings de conexão.
- A DM de onboarding não contém segredos.

## 4. Validação pendente
- Análise sintática (`node --check`) e revisão estática do diff feitas; CI de sintaxe precisa ser confirmada após o push.
- Ainda não testado com Discord real: entrega da DM, menus de servidor/canal, modais de IA/banco, permissões efetivas de visibilidade dos comandos, conclusão do onboarding e persistência em PostgreSQL.
- Testar no Termux antes de declarar o projeto validado em produção.
