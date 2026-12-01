# Log de execução — Fase 6: assistência pessoal e SQL privado

- Projeto: `LucyLeak/Bot-Lucita`
- Branch: `phase-1/estrutura-modular`
- Data: 2026-12-01
- Escopo: adicionar persistência PostgreSQL privada à memória da assistência pessoal, com allowlist e separação explícita do armazenamento multi-servidor.

## 1. Arquivos criados/alterados

- Criado `src/storage/private-store.js`.
- Criado `src/storage/private.sql`.
- Alterado `src/personal/memory.js` para suportar persistência assíncrona opcional sem quebrar sua API síncrona atual.
- Alterado `bot.js` para ler variáveis privadas, inicializar o provedor, autorizar `/sql status` e fechar conexões no encerramento.
- Alterado `package.json` para declarar `pg` como dependência.
- Alterado `start.sh` para detectar quando `package.json` é mais novo que `node_modules/.package-lock.json` e instalar/atualizar dependências automaticamente.
- Atualizado `AI_CONTEXT.md`.

## 2. Variáveis de ambiente novas

Não alterar produção automaticamente. As variáveis propostas são:

```env
PRIVATE_SQL_ENABLED=false
PRIVATE_DATABASE_URL=postgresql://usuario:senha@127.0.0.1:5432/lucita_private
PRIVATE_SQL_ALLOWED_USERS=ID_DISCORD_1,ID_DISCORD_2
```

- `OWNER_ID` é sempre autorizado.
- Os IDs extras devem ser IDs Discord numéricos separados por vírgula.
- `PRIVATE_DATABASE_URL` deve apontar para um banco separado do banco configurado em `DATABASE_URL`.
- O arquivo `.env` real não foi lido nem modificado.

## 3. Persistência e migração

- A memória pessoal mantém o cache e os arquivos locais para compatibilidade com os chamadores síncronos.
- Com SQL privado habilitado, o primeiro start em banco vazio copia os dados locais existentes para PostgreSQL.
- Em inicializações posteriores, dados do SQL são carregados e espelhados nos arquivos locais.
- Mensagens, edições/exclusões, fatos, lembretes e estado são persistidos com operações parametrizadas.
- Se uma gravação falhar, a memória local continua recebendo alterações. A fila tenta sincronizar o snapshot local completo na próxima operação e no encerramento.
- O backup existente continua copiando o espelho local.

## 4. Isolamento e autorização

- O armazenamento privado tem conexão, tabelas e allowlist próprios.
- O armazenamento público multi-servidor continua selecionado por `DATABASE_URL` ou JSON local, sem receber a conexão privada.
- O bot recusa configuração em que `PRIVATE_DATABASE_URL` e `DATABASE_URL` apontem para o mesmo host/porta/banco.
- A memória pessoal atual usa o escopo `OWNER_ID`.
- `PRIVATE_SQL_ALLOWED_USERS` autoriza o provedor e o comando `/sql status`.
- Não foi criado comando para executar SQL arbitrário. Todos os métodos disponíveis no adapter são operações fixas com parâmetros.
- A assistência pessoal continua atendendo somente o proprietário. Não foi implementada memória conversacional multiusuário para a allowlist.

## 5. Dependências e Termux

- `pg@^8.13.1` foi adicionado porque o código PostgreSQL existente já o exige, mas não o declarava no `package.json`.
- `start.sh` instala dependências quando `package.json` mudou desde o último npm install, usando o marcador `node_modules/.package-lock.json`.
- O comando de atualização do repositório ainda não foi criado.
- O bot não instala nem inicia o serviço PostgreSQL local. Se a intenção for guardar os dados no próprio celular, o serviço PostgreSQL precisa existir e estar ativo no Termux, e `PRIVATE_DATABASE_URL` deve apontar para ele.

## 6. Comportamento em falha

- Se SQL privado estiver desativado, a memória permanece no modo local.
- Se estiver ativado, mas a conexão falhar na inicialização, o bot registra o erro e continua com a memória local; `/sql status` informa que o SQL privado está indisponível.
- Se a conexão cair depois da inicialização, as operações locais continuam e a sincronização completa é tentada novamente após falha e no encerramento.
- A sincronização de encerramento é best effort; interrupção abrupta do processo ou do celular ainda precisa de teste.

## 7. Validação pendente

Não foram executados testes no Termux. Validar:
- instalação de `pg` quando package.json mudar;
- conexão a PostgreSQL local em 127.0.0.1;
- rejeição de DATABASE_URL e PRIVATE_DATABASE_URL apontando para o mesmo banco;
- migração inicial de JSON/JSONL para SQL;
- carregamento de SQL para memória local;
- persistência de mensagens, edições, exclusões, fatos, lembretes e estado;
- falha temporária do banco e sincronização de recuperação;
- acesso de OWNER_ID, IDs allowlisted e IDs não autorizados a `/sql status`;
- encerramento graceful e backup local.

## 8. Próxima fase

Fase 7: validação final, auditoria de compatibilidade, documentação consolidada e preparação do fluxo de atualização do Termux. Não fazer merge na `main` até concluir as fases e registrar os resultados. O merge deve ocorrer somente após validação local ou após a proprietária aceitar explicitamente os riscos de não executar os testes.

## 9. Orientações para a próxima IA

1. Ler as seções 13 a 18 de `AI_CONTEXT.md).
2. Ler este log antes de modificar memória ou armazenamento.
3. Nunca passar a conexão privada para módulos públicos dos servidores.
4. Nunca criar endpoint de SQL arbitrário para usuários ou IA.
5. Não adicionar IDs reais ou connection strings ao Git.
6. Antes de habilitar SQL, confirmar que existe PostgreSQL no Termux e que a URL aponta para banco separado.
7. Prosseguir para Fase 7, atualizar o log e não integrar à `main` até autorização/critério final.
