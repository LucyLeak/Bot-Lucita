# Status consolidado do Bot-Lucita

Atualizado em 2026-12-01.

A Fase 8 está em `fix/configuration-centralization`; consulte `PHASE8_LOG.md`. Ainda não foi validada em runtime.

## Estado do repositório

- Branch principal: `main`.
- Branch de desenvolvimento: `phase-1/estrutura-modular`.
- Fases 1 a 7 integradas na `main` pelo [PR #1](https://github.com/LucyLeak/Bot-Lucita/pull/1).
- Merge commit: `4bcbf736802f60acb45ebceaf311ff29bbd9d1cf9041b9d6863966d43a4b9ff5`.
- Commit adicional de CI: `0296210a720b1a70e459d9350f5f15302d5274ceeded291f08a3775b1ed5d703`.

## Fases

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Reorganização dos módulos e imports | Integrada; runtime não testado |
| 2 | Núcleo, registro de comandos e contrato do armazenamento | Integrada; runtime não testado |
| 3 | Painel /config, setup e equipe | Integrada; interações não testadas |
| 4 | Onboarding por DM e fallback | Integrada; Audit Log/DM não testados |
| 5 | Permissões por ação e hierarquia | Integrada; permissões não testadas |
| 6 | Memória pessoal com PostgreSQL privado e allowlist | Integrada; PostgreSQL/Termux não testados |
| 7 | Auditoria, documentação e atualizador Termux | Integrada; CI de sintaxe aprovada |
| 8 | Onboarding por DM, painel unificado e remoção de comandos técnicos | Branch de correção; CI e testes Discord pendentes |

## Validação

O trabalho foi feito diretamente no GitHub, sem acesso ao Termux, ao `.env` de produção, às dependências instaladas ou aos dados do celular. Nenhuma fase foi validada em runtime.

O workflow GitHub Actions executou com sucesso no run `46602237103`: download do source archive, `node --check` em todos os JavaScript, `bash -n start.sh` e validação do `package.json`. O checkout Git tradicional falhou com um remote ref de 64 caracteres; o workflow foi ajustado para baixar o ZIP pela API. A CI de sintaxe está aprovada, mas isso não substitui testes reais no Termux/Discord/PostgreSQL.

## Variáveis privadas

O código reconhece:
- `PRIVATE_SQL_ENABLED`
- `PRIVATE_DATABASE_URL`
- `PRIVATE_SQL_ALLOWED_USERS`

O `.env` real não foi alterado. SQL privado fica desativado por padrão. O PostgreSQL local precisa ser instalado/configurado separadamente no Termux.

## Atualizador Termux

`./start.sh update` está na `main`. Só funciona em clone Git limpo na branch `main`, com remote origin correspondente ao repositório. Faz backup do `.env`, atualiza por fast-forward, instala dependências e reinicia. Não converte pastas instaladas por ZIP/download manual em clone Git.

## Próximos passos antes do deploy

1. Confirmar se a pasta atual do Termux é clone Git; se não, migrar a instalação com backup.
2. Fazer backup de `.env` e de todos os dados locais.
3. Atualizar arquivos para a `main` por procedimento seguro.
4. Rodar `./start.sh install` e `./start.sh start`.
5. Validar comandos, onboarding, permissões e persistência em servidor de teste.
6. Só habilitar `PRIVATE_SQL_ENABLED=true` depois de configurar PostgreSQL local e banco separado.
7. Verificar o workflow de sintaxe quando a etapa Checkout completar.

## Regras permanentes

1. Não colocar tokens, connection strings, IDs privados ou dados de produção no Git.
2. Não misturar armazenamento privado da assistência com o armazenamento multi-servidor.
3. Não expor SQL arbitrário a comandos ou à IA.
4. Não remover funcionalidades públicas sem substituição validada.
5. Preservar `start.sh` e o ponto de entrada `bot.js`.
6. Cada fase deve ter seu próprio log e atualizar `AI_CONTEXT.md`.
