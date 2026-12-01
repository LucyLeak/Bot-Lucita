-- DADOS (rodam no banco padrão OU no banco do dono do servidor; o bot aplica isto no /setup).
-- Toda tabela tem guild_id: guild_id = 'dm' para conversas privadas. Isolamento por servidor/usuário.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);

-- Mensagens (substitui messages.jsonl). Busca em português via full-text no lugar do BM25 em memória.
CREATE TABLE IF NOT EXISTS messages (
  id         bigserial PRIMARY KEY,
  guild_id   text NOT NULL,
  channel_id text NOT NULL,
  message_id text,
  user_id    text NOT NULL,
  role       text NOT NULL CHECK (role IN ('user','assistant')),
  content    text NOT NULL,
  ts         timestamptz NOT NULL DEFAULT now(),
  edited     boolean NOT NULL DEFAULT false,
  deleted    boolean NOT NULL DEFAULT false,
  tsv        tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED
);
CREATE INDEX IF NOT EXISTS messages_tsv_idx  ON messages USING gin (tsv);
CREATE INDEX IF NOT EXISTS messages_user_idx ON messages (guild_id, user_id, ts DESC);
CREATE INDEX IF NOT EXISTS messages_chan_idx ON messages (guild_id, channel_id, ts DESC);

-- Fatos de longo prazo por pessoa e servidor.
CREATE TABLE IF NOT EXISTS facts (
  id bigserial PRIMARY KEY, guild_id text NOT NULL, user_id text NOT NULL,
  text text NOT NULL, ts timestamptz NOT NULL DEFAULT now(),
  UNIQUE (guild_id, user_id, text)
);

CREATE TABLE IF NOT EXISTS reminders (
  id bigserial PRIMARY KEY, guild_id text NOT NULL, user_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('time','online')),
  due timestamptz, text text NOT NULL, done boolean NOT NULL DEFAULT false,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (due) WHERE NOT done;

-- Casos de moderação: tudo que um moderador (ou a IA, com confirmação) faz.
CREATE TABLE IF NOT EXISTS mod_cases (
  id bigserial PRIMARY KEY,
  guild_id text NOT NULL,
  case_no int NOT NULL,                              -- numeração por servidor
  action text NOT NULL CHECK (action IN ('ban','unban','kick','timeout','untimeout','warn','purge','note')),
  target_id text NOT NULL,
  moderator_id text NOT NULL,
  reason text NOT NULL,
  reason_source text NOT NULL DEFAULT 'moderator' CHECK (reason_source IN ('moderator','ai')),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,       -- ids das mensagens usadas como base
  expires_at timestamptz,                            -- timeout/ban temporário
  reverted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (guild_id, case_no)
);
CREATE INDEX IF NOT EXISTS mod_cases_target_idx ON mod_cases (guild_id, target_id);

-- Registro de tudo (entradas, saídas, edições de config, comandos usados...).
CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY, guild_id text NOT NULL, kind text NOT NULL,
  actor_id text, target_id text, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_idx ON events (guild_id, kind, ts DESC);

-- Comandos personalizados: o dono descreve, a IA gera uma ESPECIFICAÇÃO (json), nunca código executável.
CREATE TABLE IF NOT EXISTS custom_commands (
  id bigserial PRIMARY KEY, guild_id text NOT NULL, name text NOT NULL,
  spec jsonb NOT NULL,                  -- gatilho + ações de uma lista permitida (responder, embed, cargo, webhook...)
  webhook_url_enc text,                -- só se a ação for webhook; guardado criptografado
  enabled boolean NOT NULL DEFAULT false,   -- só liga depois de um teste aprovado
  tested_at timestamptz, tested_version int, created_by text NOT NULL, version int NOT NULL DEFAULT 1,
  UNIQUE (guild_id, name)
);

INSERT INTO schema_migrations (version) VALUES (1) ON CONFLICT DO NOTHING;
