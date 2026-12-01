'use strict';

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

function createPrivateStore({ url, ownerId, allowedUserIds = [], log = () => {} }) {
  if (!url) throw new Error('PRIVATE_DATABASE_URL não definida.');
  const allowed = new Set([String(ownerId), ...allowedUserIds.map(String)]);
  let pool = null;
  let initialized = false;

  function authorize(userId) {
    if (!allowed.has(String(userId))) throw new Error('Você não está autorizado a acessar o armazenamento privado.');
  }

  function makePoolOptions(connectionString) {
    let parsed;
    try { parsed = new URL(connectionString); } catch { throw new Error('PRIVATE_DATABASE_URL inválida.'); }
    if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new Error('PRIVATE_DATABASE_URL precisa usar postgresql://.');
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    const local = /^(localhost|127\.|::1$)/i.test(host);
    const options = { connectionString, max: 3, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, statement_timeout: 15000 };
    if (!local && !parsed.searchParams.get('sslmode')) options.ssl = { rejectUnauthorized: false };
    return options;
  }

  async function init() {
    if (initialized) return;
    pool = new Pool(makePoolOptions(url));
    pool.on('error', e => log('[private-sql] conexão ociosa: ' + e.message));
    const schema = fs.readFileSync(path.join(__dirname, 'private.sql'), 'utf8');
    await pool.query(schema);
    initialized = true;
    log('[private-sql] armazenamento privado conectado');
  }

  function needPool() {
    if (!initialized || !pool) throw new Error('Armazenamento privado ainda não foi inicializado.');
    return pool;
  }

  async function loadMemory(userId) {
    authorize(userId);
    const db = needPool();
    const [state, messages, facts, reminders] = await Promise.all([
      db.query('SELECT state FROM private_memory_state WHERE owner_id = $1', [String(userId)]),
      db.query('SELECT message_id, created_at, channel_id, role, content, deleted FROM private_memory_messages WHERE owner_id = $1 ORDER BY message_id', [String(userId)]),
      db.query('SELECT id, created_at, content FROM private_memory_facts WHERE owner_id = $1 ORDER BY id', [String(userId)]),
      db.query('SELECT id, kind, due_at, content, done, created_at FROM private_memory_reminders WHERE owner_id = $1 ORDER BY id', [String(userId)])
    ]);
    if (!state.rows.length && !messages.rows.length && !facts.rows.length && !reminders.rows.length) return null;
    return {
      state: state.rows[0] ? state.rows[0].state : {},
      messages: messages.rows.map(r => ({ id: Number(r.message_id), t: Number(r.created_at), ch: r.channel_id, role: r.role, text: r.content, deleted: r.deleted })),
      facts: facts.rows.map(r => ({ id: Number(r.id), t: Number(r.created_at), text: r.content })),
      reminders: reminders.rows.map(r => ({ id: Number(r.id), kind: r.kind, due: r.due_at == null ? null : Number(r.due_at), text: r.content, done: r.done, created: Number(r.created_at) }))
    };
  }

  async function replaceMemory(userId, snapshot) {
    authorize(userId);
    const db = needPool();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const table of ['private_memory_messages', 'private_memory_facts', 'private_memory_reminders', 'private_memory_state']) {
        await client.query('DELETE FROM ' + table + ' WHERE owner_id = $1', [String(userId)]);
      }
      for (const m of snapshot.messages || []) {
        await client.query('INSERT INTO private_memory_messages (owner_id, message_id, created_at, channel_id, role, content, deleted) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [String(userId), Number(m.id), Number(m.t), String(m.ch), String(m.role), String(m.text), !!m.deleted]);
      }
      for (const f of snapshot.facts || []) {
        await client.query('INSERT INTO private_memory_facts (owner_id, id, created_at, content) VALUES ($1,$2,$3,$4)',
          [String(userId), Number(f.id), Number(f.t), String(f.text)]);
      }
      for (const r of snapshot.reminders || []) {
        await client.query('INSERT INTO private_memory_reminders (owner_id, id, kind, due_at, content, done, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [String(userId), Number(r.id), String(r.kind), r.due == null ? null : Number(r.due), String(r.text), !!r.done, Number(r.created)]);
      }
      await client.query('INSERT INTO private_memory_state (owner_id, state) VALUES ($1,$2::jsonb) ON CONFLICT (owner_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()',
        [String(userId), JSON.stringify(snapshot.state || {})]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { client.release(); }
  }

  async function saveMessage(userId, m) {
    authorize(userId);
    await needPool().query(
      'INSERT INTO private_memory_messages (owner_id, message_id, created_at, channel_id, role, content, deleted) VALUES ($1,$2,$3,$4,$5,$6,$7) ' +
      'ON CONFLICT (owner_id, message_id) DO UPDATE SET content = EXCLUDED.content, deleted = EXCLUDED.deleted',
      [String(userId), Number(m.id), Number(m.t), String(m.ch), String(m.role), String(m.text), !!m.deleted]
    );
  }

  async function saveFact(userId, f) {
    authorize(userId);
    await needPool().query(
      'INSERT INTO private_memory_facts (owner_id, id, created_at, content) VALUES ($1,$2,$3,$4) ON CONFLICT (owner_id, id) DO UPDATE SET content = EXCLUDED.content',
      [String(userId), Number(f.id), Number(f.t), String(f.text)]
    );
  }

  async function deleteFact(userId, id) {
    authorize(userId);
    await needPool().query('DELETE FROM private_memory_facts WHERE owner_id = $1 AND id = $2', [String(userId), Number(id)]);
  }

  async function saveReminder(userId, r) {
    authorize(userId);
    await needPool().query(
      'INSERT INTO private_memory_reminders (owner_id, id, kind, due_at, content, done, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ' +
      'ON CONFLICT (owner_id, id) DO UPDATE SET due_at = EXCLUDED.due_at, content = EXCLUDED.content, done = EXCLUDED.done',
      [String(userId), Number(r.id), String(r.kind), r.due == null ? null : Number(r.due), String(r.text), !!r.done, Number(r.created)]
    );
  }

  async function saveState(userId, state) {
    authorize(userId);
    await needPool().query(
      'INSERT INTO private_memory_state (owner_id, state) VALUES ($1,$2::jsonb) ON CONFLICT (owner_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()',
      [String(userId), JSON.stringify(state || {})]
    );
  }

  async function status(userId) {
    authorize(userId);
    await needPool().query('SELECT 1');
    return { enabled: true, connected: true, authorized: true, provider: 'PostgreSQL' };
  }

  async function close() {
    if (!pool) return;
    const current = pool; pool = null; initialized = false;
    await current.end();
  }

  return { init, close, authorize, isAuthorized: userId => allowed.has(String(userId)), loadMemory, replaceMemory, saveMessage, saveFact, deleteFact, saveReminder, saveState, status };
}

module.exports = { createPrivateStore };
