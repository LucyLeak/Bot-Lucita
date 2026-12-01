# Bot-Lucita

Bot de Discord em Node.js com Discord.js 14, organizado por domínios e executado no Termux por meio de `start.sh`.

## Estrutura

- `src/core/`: carregamento de ambiente e registro de comandos.
- `src/moderation/`: moderação, permissões e painel administrativo.
- `src/assistant/`: assistência oferecida aos servidores.
- `src/personal/`: assistência pessoal, memória, perfil e backups.
- `src/configuration/`: onboarding de novos servidores.
- `src/storage/`: armazenamento local, PostgreSQL multi-servidor e PostgreSQL privado.
- `src/shared/`: utilitários compartilhados.
- `bot.js`: ponto de entrada mantido na raiz.
- `start.sh`: gerenciamento do processo no Termux.

## Documentação para manutenção

- [Contexto técnico completo para desenvolvedores e IAs](AI_CONTEXT.md)
- [Status consolidado das fases](PROJECT_STATUS.md)
- [Log da Fase 1](PHASE1_LOG.md)
- [Log da Fase 2](PHASE2_LOG.md)
- [Log da Fase 3](PHASE3_LOG.md)
- [Log da Fase 4](PHASE4_LOG.md)
- [Log da Fase 5](PHASE5_LOG.md)
- [Log da Fase 6](PHASE6_LOG.md)
- [Log da Fase 7](PHASE7_LOG.md)

## Inicialização

O bot exige Node.js 18 ou superior. Copie `.env.example` para `.env` e preencha os valores obrigatórios sem publicar credenciais. No Termux, use o procedimento existente:

```bash
./start.sh install
./start.sh start
```

O script verifica se as dependências precisam ser instaladas novamente quando `package.json` muda. Depois que a branch de desenvolvimento for integrada à `main` e a instalação local for um clone Git limpo na branch `main`, a atualização poderá ser feita com:

```bash
./start.sh update
```

O comando de atualização não funciona em cópias que não sejam clones Git ou que não estejam na branch `main`. Ele preserva o `.env` e não modifica arquivos de dados ignorados pelo Git.

## Armazenamento privado opcional

A assistência pessoal continua funcionando em armazenamento local por padrão. Para usar PostgreSQL privado, consulte a seção 18 de `AI_CONTEXT.md` e `PHASE6_LOG.md`. Não coloque credenciais reais no repositório.

## Estado do projeto

As mudanças de reorganização e funcionalidades são desenvolvidas na branch `phase-1/estrutura-modular`. A `main` deve permanecer sem alterações até a conclusão das fases e a revisão final.
