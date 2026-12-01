-- REGISTRO CENTRAL (fica no SEU banco ou no arquivo local). Só configuração, nada de conversa.
-- Compatível com Postgres (Neon, Supabase). Não testado ainda: rode em um banco de teste primeiro.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);

-- Um registro por servidor onde o bot está.
CREATE TABLE IF NOT EXISTS guilds (
  id            text PRIMARY KEY,                 -- snowflake como texto (evita perda de precisão no JS)
  owner_id      text NOT NULL,
  tier          text NOT NULL DEFAULT 'basic' CHECK (tier IN ('basic','ai')),  -- basic = bot sem IA
  reply_mode    boolean NOT NULL DEFAULT false,   -- responder/interagir em canais (dono liga)
  mod_ai        boolean NOT NULL DEFAULT false,   -- motivos/análises via SEU endpoint (você libera)
  mod_ai_quota  int NOT NULL DEFAULT 200,         -- chamadas de IA por dia gastas do SEU endpoint
  log_channel   text,
  retention_days int NOT NULL DEFAULT 90,         -- por quanto tempo guardar mensagens
  log_messages  boolean NOT NULL DEFAULT true,   -- registrar mensagens do servidor
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Quem é admin/moderador no bot (por cargo ou por usuário).
CREATE TABLE IF NOT EXISTS guild_staff (
  guild_id text NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  subject_type text NOT NULL CHECK (subject_type IN ('role','user')),
  subject_id text NOT NULL,
  level text NOT NULL CHECK (level IN ('admin','mod')),
  PRIMARY KEY (guild_id, subject_type, subject_id)
);

-- Modelo/API própria do assistente (usuário ou servidor). Chave sempre criptografada (AES-GCM, chave mestra no .env).
CREATE TABLE IF NOT EXISTS ai_providers (
  scope_type text NOT NULL CHECK (scope_type IN ('user','guild')),
  scope_id   text NOT NULL,
  base_url   text NOT NULL,
  model      text NOT NULL,
  key_enc    text  NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_type, scope_id)
);

-- Banco próprio do servidor (memória/logs vão para lá). Sem linha aqui = usa o banco padrão.
CREATE TABLE IF NOT EXISTS guild_db (
  guild_id text PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  url_enc  text NOT NULL,
  verified_at timestamptz
);

-- Consumo diário do SEU endpoint por servidor (limite = guilds.mod_ai_quota).
CREATE TABLE IF NOT EXISTS ai_usage (
  guild_id text NOT NULL, day date NOT NULL, calls int NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, day)
);
