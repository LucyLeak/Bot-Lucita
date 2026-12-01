# Log de execução — Fase 1: preparação estrutural

- Projeto: [LucyLeak/Bot-Lucita](https://github.com/LucyLeak/Bot-Lucita)
- Branch de trabalho: `phase-1/estrutura-modular`
- Branch de produção preservada: `main`
- Base: commit `84e1e42323383b4448d4dd2200388c1c8c570cde7aa5c55bf3cf96d93d9c209c`
- Data: 2026-12-01
- Escopo: reorganização de arquivos e atualização de caminhos, sem implementar funcionalidades novas.

## 1. O que foi feito

1. Criada a branch `phase-1/estrutura-modular` para isolar as alterações da `main`.
2. Criada a estrutura `src/` por domínio:
   - `src/moderation/`
   - `src/assistant/`
   - `src/personal/`
   - `src/storage/`
   - `src/shared/`
3. Movidos os módulos e atualizados os imports:
   - Moderação: `mod.js` → `src/moderation/mod.js`.
   - Assistente de servidores: `assistant.js` → `src/assistant/assistant.js`.
   - Recursos pessoais: `backup.js`, `chat.js`, `crypto.js`, `memory.js`, `profile.js`, `self.js` → `src/personal/`.
   - Armazenamento: `store.js`, `store-local.js`, `store-pg.js` → `src/storage/`.
   - Compartilhados: `lib.js`, `netsafe.js` → `src/shared/`.
4. Atualizado `bot.js` para importar os módulos de seus novos caminhos. Ele continua na raiz.
5. Movidos `data.sql` e `registry.sql` para `src/storage/`, junto de `store-pg.js`, preservando a resolução relativa dos arquivos SQL por `__dirname`.
6. Mantido `wire-mod.js` na raiz. Ele depende de encontrar `bot.js` no mesmo diretório; seus imports injetados e sua validação de arquivos foram atualizados para os caminhos em `src/`.
7. Atualizado o scanner de `src/personal/self.js` para percorrer subdiretórios. Isso preserva a capacidade de autoconhecimento do código depois que os módulos deixam a raiz. O scanner ignora `.git`, `node_modules`, `data`, `coverage`, `dist` e `build`.
8. Mantidos na raiz e sem alteração funcional: `bot.js` como entrypoint, `start.sh`, `package.json`, `.env` (não versionado), `.gitignore` e arquivos de documentação.
9. Atualizado `AI_CONTEXT.md` com o mapa da nova estrutura e os cuidados de compatibilidade.

## 2. O que não foi feito

- Nenhum comando público foi deliberadamente removido ou renomeado.
- Nenhuma regra de permissão, moderação, hierarquia ou onboarding foi modificada.
- O painel `/config` e o fluxo de setup ainda não foram implementados.
- Nenhuma variável de ambiente foi criada ou alterada.
- Nenhuma dependência foi adicionada, removida ou atualizada.
- Não houve migração de banco, alteração de schema ou mudança do armazenamento selecionado pelo ambiente.
- `start.sh` não foi reescrito.
- A branch ainda não foi integrada à `main`.

## 3. Verificações e limitações

- Foram inspecionados os imports relativos e os usos de `__dirname` relevantes antes de definir os destinos.
- A localização dos SQLs foi preservada relativamente a `store-pg.js`.
- O uso de `wire-mod.js` foi mantido compatível com sua premissa de operar a partir da raiz.
- O scanner de autoconhecimento foi adaptado para a nova árvore.
- **Não foi executado `node --check`, teste de inicialização, teste do Discord ou teste no Termux.** A execução remota via GitHub não oferece o ambiente real do celular, o arquivo `.env`, dependências instaladas nem dados de produção.
- O repositório não declara suíte de testes ou script de teste no `package.json` observado na auditoria.
- Portanto, não declarar esta fase validada em runtime até realizar as verificações locais.

## 4. Próximas ações recomendadas

1. Obter uma cópia de segurança do diretório de produção, incluindo `.env`, diretório de dados, arquivos de configuração e estado atual do bot. Não enviar segredos ao GitHub.
2. Baixar/checkout da branch `phase-1/estrutura-modular` em ambiente de teste, sem substituir a instalação de produção.
3. Instalar dependências conforme o procedimento já usado no ambiente; não inventar nem atualizar versões nesta etapa.
4. Executar `node --check` em todos os arquivos JavaScript da raiz e de `src/`.
5. Validar imports e inicialização com as dependências disponíveis.
6. Validar que `store-pg.js` encontra `data.sql` e `registry.sql` em `src/storage/`.
7. Validar o scanner de autoconhecimento com módulos aninhados e garantir que não indexa dados, dependências ou segredos.
8. Validar `wire-mod.js` em cópia descartável de `bot.js`; não executar seu modo de alteração diretamente em produção.
9. Iniciar pelo `start.sh` no Termux de teste, validar logs, reinício e persistência em armazenamento local e, se aplicável, PostgreSQL.
10. Somente após aprovação, preparar integração da branch na `main`.

## 5. Orientações para a próxima IA

- Leia primeiro este arquivo e a seção 13 de `AI_CONTEXT.md`.
- Confira o estado atual da branch antes de editar; não assuma que a `main` já contém estas mudanças.
- Preserve `bot.js`, `start.sh` e `package.json` na raiz, salvo decisão explícita e atualização de todos os pontos de entrada.
- Ao mover `store-pg.js`, mantenha os SQLs junto dele ou atualize explicitamente os caminhos de carregamento.
- Ao mover `wire-mod.js`, reavalie suas suposições sobre o caminho de `bot.js`, o bloco injetado e os arquivos exigidos.
- Ao mudar a estrutura de `src/`, atualize o scanner em `src/personal/self.js`.
- Não misture a assistente pessoal com a assistente dos servidores.
- Não implemente ainda alterações de permissões ou de comandos durante a validação estrutural.
- Depois da validação, prossiga para a Fase 2 do roadmap: consolidar o núcleo e as fronteiras do armazenamento, mantendo os dois provedores e o Termux.

## 6. Resultado esperado ao concluir a validação

O bot deve continuar iniciando por `./start.sh`, com os mesmos comandos e comportamentos públicos, os mesmos dados e o mesmo provedor de armazenamento selecionado pelo ambiente. A única diferença intencional desta fase é a localização dos módulos e a capacidade do autoconhecimento de indexar a estrutura aninhada.

Qualquer divergência observada em runtime deve ser corrigida nesta branch antes de iniciar a fase seguinte.
