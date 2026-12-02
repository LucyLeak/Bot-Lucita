# Status consolidado do Bot-Lucita

Atualizado em 2026-12-02.

## Estado do repositório

- Branch principal: `main`.
- Fases 1 a 7 integradas na `main` pelo [PR #1](https://github.com/LucyLeak/Bot-Lucita/pull/1).
- Merge commit: `4bcbf736802f60acb45ebceaf311ff29bbd9d1cf9041b9d6863966d43a4b9ff5`.
- Branch de trabalho atual: `phase-9` (contém `fix/data-persistence-and-discord-events`, `feat/one-time-setup-and-config-panel`, Fase 8 e Fase 9).
- A branch `fix/configuration-centralization` é uma implementação paralela da Fase 8 e ficou superada pela linha `phase-9`.

## Fases

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Reorganização dos módulos e imports | Integrada à main; runtime não testado |
| 2 | Núcleo, registro de comandos e contrato do armazenamento | Integrada à main; runtime não testado |
| 3 | Painel /config, setup e equipe | Integrada à main; interações não testadas |
| 4 | Onboarding por DM e fallback | Integrada à main; Audit Log/DM não testados |
| 5 | Permissões por ação e hierarquia | Integrada à main; permissões não testadas |
| 6 | Memória pessoal com PostgreSQL privado e allowlist | Integrada à main; PostgreSQL/Termux não testados |
| 7 | Auditoria, documentação e atualizador Termux | Integrada à main; CI de sintaxe aprovada |
| 8 | Configuração unificada e onboarding de uso único (fim de /setup, /ia, /banco, /sql; planos removidos; visibilidade por permissão) | Na branch `phase-9`; smoke test aprovado; Discord real não testado |
| 9 | Personalização local (nome, foto e descrição por servidor) | Na branch `phase-9`; smoke test aprovado; Discord real não testado |

## Estado das correções da proprietária (2026-12-02)

Relato da proprietária e resolução:
- `/config` e `/setup` lentos → abertura do painel valida apenas permissões nativas, sem consulta à lista de equipe; menus de onboarding usam cache.
- `/setup` deveria ser único → foi extinto; o assistente de configuração inicial é enviado uma única vez (DM → servidor → canal → painel com Concluir).
- Planos Básico/IA confusos → removidos; a assistência depende do provedor e do limite escolhidos (10/30/60/120 por hora, padrão 30).
- Páginas Assistência e Moderação sem botões → ambas têm controles funcionais (IA, banco, limite, cota, atalhos).
- Comandos expostos desnecessariamente (`/sql`, `/ia`, `/banco`) → extintos; tudo no painel; comandos de moderação visíveis só para quem tem a permissão correspondente; comandos pessoais ocultos para membros comuns.
- Personalização de nome, foto e descrição por servidor → página Personalização no `/config` (Fase 9).

## Validação

O trabalho até a fase 7 foi feito diretamente no GitHub, sem acesso ao Termux, ao `.env` de produção, às dependências instaladas ou aos dados do celular. Nenhuma fase foi validada em runtime.

A linha `phase-9` adiciona verificação local: `node --check` em todos os JavaScript, `bash -n start.sh` e smoke test com `discord.js` real e mocks (`scripts-smoke/smoke-config-panel.js`) cobrindo o registro de comandos, as permissões padrão e a renderização do painel, incluindo a página Personalização. Isso não substitui testes no Termux/Discord/PostgreSQL.

O workflow GitHub Actions (run `46602237103`) validou a sintaxe das fases 1 a 7 via download do ZIP. O workflow precisa ser confirmado novamente após o merge das fases 8 e 9.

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
