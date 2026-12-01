# Status consolidado do Bot-Lucita

Atualizado em 2026-12-01.

## Branches

- Produção/original: `main` (preservada durante o desenvolvimento).
- Desenvolvimento: `phase-1/estrutura-modular`.
- As fases 1 a 7 estão implementadas e commitadas na branch de desenvolvimento.
- O resultado do workflow de sintaxe e o merge na `main` ainda estão pendentes.
- Não executar deploy no Termux antes de revisar os riscos e preservar os dados.

## Fases

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Reorganização dos módulos e imports | Implementada; runtime não testado |
| 2 | Núcleo, registro de comandos e contrato do armazenamento | Implementada; runtime não testado |
| 3 | Painel /config, setup e equipe | Implementada; interações não testadas |
| 4 | Onboarding por DM e fallback | Implementada; Audit Log/DM não testados |
| 5 | Permissões por ação e hierarquia | Implementada; permissões não testadas |
| 6 | Memória pessoal com PostgreSQL privado e allowlist | Implementada; PostgreSQL/Termux não testados |
| 7 | Auditoria final, CI de sintaxe, documentação e atualizador Termux | Implementada; CI e merge pendentes |

## Estado de validação

O trabalho foi feito diretamente no GitHub, sem acesso ao Termux, ao `.env` de produção, às dependências instaladas ou aos dados do celular. Nenhuma fase pode ser considerada validada em runtime.

Foi adicionado um workflow GitHub Actions para verificar:
- sintaxe de todos os arquivos JavaScript;
- sintaxe Bash de `start.sh`;
- validade do `package.json`.

O resultado do workflow ainda deve ser consultado após o commit final. Essas verificações não substituem testes reais com Discord, Audit Log, PostgreSQL e dados de produção.

## Variáveis privadas novas

O código reconhece:
- `PRIVATE_SQL_ENABLED`
- `PRIVATE_DATABASE_URL`
- `PRIVATE_SQL_ALLOWED_USERS`

O `.env` real não foi alterado. Por padrão, o SQL privado fica desativado.

## Atualizador Termux

`./start.sh update` está implementado, mas só pode ser usado após o merge na `main`, em um clone Git limpo na branch `main` com o remote correto. Cópias instaladas por ZIP/download manual não são atualizadas automaticamente.

## Regras permanentes

1. Não colocar tokens, connection strings, IDs privados ou dados de produção no Git.
2. Não misturar armazenamento privado da assistência com o armazenamento multi-servidor.
3. Não expor SQL arbitrário a comandos ou à IA.
4. Não remover funcionalidades públicas sem substituição validada.
5. Preservar `start.sh` e o ponto de entrada `bot.js`.
6. Cada fase deve ter seu próprio log e atualizar `AI_CONTEXT.md`.
7. Manter a `main` intocada até a integração final.


## Modelo de ambiente

`.env.example` foi adicionado com placeholders. Copie para `.env` e preencha os valores necessários na instalação; nunca versione ou compartilhe o `.env` real.
