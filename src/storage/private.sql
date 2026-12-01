CREATE TABLE IF NOT EXISTS private_memory_state (
  owner_id TEXT PRIMARY KEY,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private_memory_messages (
  owner_id TEXT NOT NULL,
  message_id BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  channel_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  deleted BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (owner_id, message_id)
);
CREATE INDEX IF NOT EXISTS private_memory_messages_owner_time_idx
  ON private_memory_messages (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS private_memory_facts (
  owner_id TEXT NOT NULL,
  id BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE IF NOT EXISTS private_memory_reminders (
  owner_id TEXT NOT NULL,
  id BIGINT NOT NULL,
  kind TEXT NOT NULL,
  due_at BIGINT,
  content TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (owner_id, id)
);
