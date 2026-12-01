# Log de execução — Fase 2: núcleo e armazenamento

- Projeto: `LucyLeak/Bot-Lucita`
- Branch: `phase-1/estrutura-modular`
- Data: 2026-12-01
- Escopo: organizar responsabilidades do núcleo, formalizar a composição dos comandos e validar a interface do armazenamento sem alterar a seleção do provedor nem os dados existentes.

## 1. Alterações realizadas

### Núcleo
- Criado `src/core/env.js` e transferida para ele a função de carregar o arquivo `.env`.
- A regra existente foi preservada: variáveis já presentes em `process.env` não são sobrescritas; o arquivo continua opcional.
- Criado `src/core/command-registry.js` para compor os comandos pessoais, de moderação e da assistente dos servidores.
- O registro verifica nomes duplicados. Definições idênticas são deduplicadas; definições conflitantes geram erro explícito para impedir que um comando sobrescreva silenciosamente outro.
- `bot.js` usa o registro centralizado e permanece na raiz, mantendo compatibilidade com `start.sh` e `package.json`.
- O encerramento por SIGINT/SIGTERM passou a chamar `store.close()` antes de sair, com proteção contra chamadas repetidas e tratamento de erro.

### Armazenamento
- `src/storage/store.js` agora documenta e valida o contrato comum dos dois provedores.
- Os métodos obrigatórios são verificados na criação do store, evitando falha tardia dentro de um comando ou evento.
- `init()` e `close()` são idempotentes no facade, evitando inicializações ou encerramentos duplicados.
- `verifyGuildDb()` continua opcional, pois é uma capacidade específica do provedor PostgreSQL.
- A seleção foi preservada sem novas variáveis:
  - `DATABASE_URL` presente: PostgreSQL.
  - `DATABASE_URL` ausente: JSON/JSONL local.
- Nenhum arquivo de dados foi movido ou migrado nesta fase. Nenhum schema SQL foi alterado.

### Correção
- Normalizado o import de `src/shared/lib.js` em `src/moderation/mod.js` para `../shared/lib`.

## 2. O que não foi alterado

- Nenhum comando ou funcionalidade pública foi removido.
- Nenhuma regra de permissão ou hierarquia foi modificada.
- Nenhuma dependência foi adicionada, removida ou atualizada.
- Nenhuma variável do `.env` foi criada ou alterada.
- Nenhuma alteração foi feita no `start.sh`.
- Nenhum dado pessoal ou de servidor foi migrado.
- Nenhuma alteração foi integrada à `main`.

## 3. Decisões de arquitetura preservadas

- O armazenamento dos servidores continua separado por `guild_id`; os dados de assistência de membros também usam `user_id`.
- O banco PostgreSQL conectado por um servidor continua sendo o banco fornecido por aquele servidor.
- A conexão central configurada por `DATABASE_URL` continua sendo um backend do store multi-servidor existente. Não foi reaproveitada como banco pessoal da dona.
- Um banco privado da dona e sua lista de usuários autorizados ainda não foram implementados. Isso deve ser feito na fase de assistência pessoal, com configuração e credenciais separadas do armazenamento público/multi-servidor. Não expor consultas SQL arbitrárias a administradores de servidores.

## 4. Validação pendente

Como combinado, as mudanças foram feitas sem acesso ao ambiente Termux nem ao `.env` real. Não foi executado:
- `node --check`;
- teste de inicialização pelo `start.sh`;
- registro real de comandos no Discord;
- conexão ou migração PostgreSQL;
- encerramento real de pools em runtime.

Antes do deploy, testar em cópia de desenvolvimento. Em particular, validar se os comandos pessoais, de moderação e de assistência têm nomes únicos, se os dois stores satisfazem o contrato e se o encerramento fecha o pool PostgreSQL sem afetar o processo de reinicialização do `start.sh`.

## 5. Próxima fase

Prosseguir para a Fase 3: sistema de configuração. O objetivo será preparar um painel `/config` interativo, centralizar as preferências do servidor e migrar a experiência de configuração existente gradualmente. Preservar os comandos antigos durante a transição; não remover `/staff` até que o gerenciamento de equipe esteja coberto e validado pelo painel.

## 6. Orientações para a próxima IA

1. Ler `AI_CONTEXT.md`, especialmente as seções 13 e 14.
2. Ler este log e conferir a branch atual.
3. Manter o registro único de comandos em `src/core/command-registry.js`.
4. Ao adicionar métodos ao store, atualizar `REQUIRED_METHODS`, `store-local.js` e `store-pg.js` na mesma alteração.
5. Não mudar a seleção do banco sem um plano explícito de compatibilidade com o `.env` de produção.
6. Implementar o banco pessoal privado separadamente do store multi-servidor, com allowlist explícita e sem acesso SQL arbitrário para membros/administradores de servidores.
7. Continuar registrando cada fase em arquivo próprio e atualizando `AI_CONTEXT.md`.
