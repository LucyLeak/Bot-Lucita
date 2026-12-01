'use strict';
/* Armazenamento em Postgres (Neon, Supabase...) com a MESMA interface do store-local.js.
 * - REGISTRO (config dos servidores, equipe, provedores de IA, bancos, cota) fica no banco central (DATABASE_URL).
 * - DADOS (mensagens, fatos, casos, eventos, comandos) ficam no banco padrão (DATA_DATABASE_URL, ou o próprio central)
 *   ou, se o dono do servidor conectou o próprio banco (/banco conectar), nele. Tudo por guild_id.
 * - Bancos de servidores são de terceiros: só TLS, só IP público (resolvido e fixado antes de conectar), tempo e pool limitados.
 * Requer: npm i pg   •   registry.sql e data.sql na mesma pasta (aplicados sozinhos em init()).
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const dns = require('dns').promises;
const { Pool } = require('pg');
const { isPrivateIp } = require('../shared/netsafe');

const ms = v => (v == null ? null : new Date(v).getTime());
const clean = s => String(s == null ? '' : s).replace(/\u0000/g, '');           // Postgres não aceita NUL em texto
const isLocalHost = h => /^(localhost|127\.|::1$)/.test(h);
const SQL = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const MSG_COLS = 'id, guild_id, channel_id, message_id, user_id, role, content, ts, edited, deleted';
const GUILD_COLS = ['owner_id', 'tier', 'reply_mode', 'mod_ai', 'mod_ai_quota', 'log_channel', 'retention_days', 'log_messages', 'settings'];

const msgRow = r => ({ id: Number(r.id), guild_id: r.guild_id, channel_id: r.channel_id, message_id: r.message_id, user_id: r.user_id, role: r.role, content: r.content, ts: ms(r.ts), edited: r.edited, deleted: r.deleted });
const factRow = r => ({ id: Number(r.id), guild_id: r.guild_id, user_id: r.user_id, text: r.text, ts: ms(r.ts) });
const caseRow = r => ({ ...r, id: Number(r.id), expires_at: ms(r.expires_at), reverted_at: ms(r.reverted_at), created_at: ms(r.created_at), evidence: r.evidence || [] });
const cmdRow = r => ({ ...r, id: Number(r.id), tested_at: ms(r.tested_at) });
const guildRow = r => ({ ...r, created_at: ms(r.created_at) });

function urlOpts(url) {                                                           // banco do dono do bot: respeita a URL
  const o = { connectionString: url };
  let u = null; try { u = new URL(url); } catch { /* o pg reclama depois */ }
  if (u && !u.searchParams.get('sslmode') && !isLocalHost(u.hostname)) o.ssl = { rejectUnauthorized: false };   // Supabase/Neon exigem TLS; sem sslmode na URL, liga TLS
  return o;
}

async function guildPoolOpts(url, strict) {                                      // banco de TERCEIRO: valida e fixa o IP
  let u; try { u = new URL(String(url).trim()); } catch { throw new Error('URL de banco inválida'); }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('use uma URL postgresql://usuario:senha@host/banco');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const deny = () => new Error('endereço interno/privado não permitido');
  if (!host || /^(localhost|.*\.local|.*\.internal|.*\.ts\.net)$/i.test(host)) throw deny();
  let ip = host;
  if (net.isIP(host)) { if (isPrivateIp(host)) throw deny(); }
  else {
    const found = await dns.lookup(host, { all: true });
    if (!found.length || found.some(a => isPrivateIp(a.address))) throw deny();
    ip = found[0].address;                                                       // conecta no IP já validado (sem rebinding)
  }
  return {
    host: ip, port: Number(u.port) || 5432, user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)) || 'postgres', ssl: { servername: host, rejectUnauthorized: strict }
  };
}

function createPgStore({ url, dataUrl = null, vault = null, log = () => {}, guildDbStrict = process.env.GUILD_DB_SSL_STRICT !== '0' }) {
  if (!url) throw new Error('DATABASE_URL não definida');
  const mk = (opts, label) => {
    const p = new Pool({ max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, statement_timeout: 15000, ...opts });
    p.on('error', e => log(`[pg] ${label}: erro em conexão ociosa:`, e.message));   // sem isto, um erro ocioso derruba o processo
    return p;
  };
  const reg = mk(urlOpts(url), 'registro');
  const dflt = dataUrl && dataUrl !== url ? mk(urlOpts(dataUrl), 'dados') : reg;
  const applied = new Map();
  async function migrate(pool, file) {
    const s = applied.get(pool) || new Set(); applied.set(pool, s);
    if (s.has(file)) return;
    await pool.query(SQL(file)); s.add(file);
  }

  // ---- escolhe o banco de dados do servidor (o padrão ou o que o dono conectou)
  const gdb = new Map();                                                          // guild_id → { pool, enc, until, born }
  async function data(g) {
    g = String(g);
    const hit = gdb.get(g), now = Date.now();
    if (hit && hit.until > now && (!hit.pool || now - hit.born < 30 * 60000)) return hit.pool || dflt;
    const row = (await reg.query('SELECT url_enc FROM guild_db WHERE guild_id = $1', [g])).rows[0];
    if (!row) { if (hit && hit.pool) hit.pool.end().catch(() => {}); gdb.set(g, { pool: null, until: now + 60000, born: now }); return dflt; }
    if (hit && hit.pool && hit.enc === row.url_enc && now - hit.born < 30 * 60000) { hit.until = now + 60000; return hit.pool; }
    if (hit && hit.pool) hit.pool.end().catch(() => {});
    if (!vault || !vault.enabled) throw new Error('este servidor tem banco próprio, mas a MASTER_KEY não está ativa para abri-lo');
    const pool = mk({ ...(await guildPoolOpts(vault.dec(row.url_enc), guildDbStrict)), max: 3 }, `servidor ${g}`);
    try { await migrate(pool, 'data.sql'); } catch (e) { pool.end().catch(() => {}); throw new Error(`banco do servidor indisponível: ${e.message}`); }
    gdb.set(g, { pool, enc: row.url_enc, until: now + 60000, born: now });
    const open = [...gdb.entries()].filter(([, v]) => v.pool);
    if (open.length > 20) { const [k, v] = open[0]; v.pool.end().catch(() => {}); gdb.delete(k); }
    return pool;
  }
  const forget = g => { const h = gdb.get(String(g)); if (h && h.pool) h.pool.end().catch(() => {}); gdb.delete(String(g)); };
  const ensureGuild = g => reg.query(`INSERT INTO guilds (id, owner_id) VALUES ($1, '') ON CONFLICT (id) DO NOTHING`, [String(g)]);

  const S = {
    kind: 'pg',
    async init() { await migrate(reg, 'registry.sql'); await migrate(dflt, 'data.sql'); },
    async close() { await Promise.all([reg, dflt, ...[...gdb.values()].map(v => v.pool)].filter(Boolean).map(p => p.end().catch(() => {}))); },

    // ---- registro
    async getGuild(id) { const r = (await reg.query('SELECT * FROM guilds WHERE id = $1', [String(id)])).rows[0]; return r ? guildRow(r) : null; },
    async upsertGuild(id, patch = {}) {
      id = String(id);
      await reg.query(`INSERT INTO guilds (id, owner_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [id, patch.owner_id == null ? '' : String(patch.owner_id)]);
      const sets = [], vals = [id];
      for (const k of GUILD_COLS) {
        if (patch[k] === undefined) continue;
        vals.push(k === 'settings' ? JSON.stringify(patch[k]) : k === 'owner_id' || k === 'log_channel' ? (patch[k] == null ? null : String(patch[k])) : patch[k]);
        sets.push(`${k} = $${vals.length}${k === 'settings' ? '::jsonb' : ''}`);
      }
      if (sets.length) await reg.query(`UPDATE guilds SET ${sets.join(', ')} WHERE id = $1`, vals);
      return S.getGuild(id);
    },
    async listGuilds() { return (await reg.query('SELECT * FROM guilds')).rows.map(guildRow); },
    async listStaff(g) { return (await reg.query('SELECT guild_id, subject_type, subject_id, level FROM guild_staff WHERE guild_id = $1', [String(g)])).rows; },
    async setStaff(g, type, sid, level) {
      await ensureGuild(g);
      await reg.query(`INSERT INTO guild_staff (guild_id, subject_type, subject_id, level) VALUES ($1,$2,$3,$4)
        ON CONFLICT (guild_id, subject_type, subject_id) DO UPDATE SET level = EXCLUDED.level`, [String(g), type, String(sid), level]);
    },
    async delStaff(g, type, sid) { return (await reg.query('DELETE FROM guild_staff WHERE guild_id=$1 AND subject_type=$2 AND subject_id=$3', [String(g), type, String(sid)])).rowCount > 0; },
    async getProvider(t, id) { const r = (await reg.query('SELECT * FROM ai_providers WHERE scope_type=$1 AND scope_id=$2', [t, String(id)])).rows[0]; return r ? { ...r, updated_at: ms(r.updated_at) } : null; },
    async setProvider(t, id, p) {
      await reg.query(`INSERT INTO ai_providers (scope_type, scope_id, base_url, model, key_enc) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (scope_type, scope_id) DO UPDATE SET base_url = EXCLUDED.base_url, model = EXCLUDED.model, key_enc = EXCLUDED.key_enc, updated_at = now()`, [t, String(id), p.base_url, p.model, p.key_enc]);
    },
    async delProvider(t, id) { return (await reg.query('DELETE FROM ai_providers WHERE scope_type=$1 AND scope_id=$2', [t, String(id)])).rowCount > 0; },
    async getGuildDb(g) { const r = (await reg.query('SELECT * FROM guild_db WHERE guild_id = $1', [String(g)])).rows[0]; return r ? { ...r, verified_at: ms(r.verified_at) } : null; },
    async setGuildDb(g, url_enc) {
      await ensureGuild(g);
      await reg.query(`INSERT INTO guild_db (guild_id, url_enc, verified_at) VALUES ($1,$2, now())
        ON CONFLICT (guild_id) DO UPDATE SET url_enc = EXCLUDED.url_enc, verified_at = now()`, [String(g), url_enc]);
      forget(g);
    },
    async delGuildDb(g) { const n = (await reg.query('DELETE FROM guild_db WHERE guild_id = $1', [String(g)])).rowCount; forget(g); return n > 0; },
    async verifyGuildDb(rawUrl) {                                                 // testa a conexão e já cria as tabelas no banco do servidor
      const pool = mk({ ...(await guildPoolOpts(rawUrl, guildDbStrict)), max: 1, connectionTimeoutMillis: 8000 }, 'teste');
      try { await pool.query('SELECT 1'); await pool.query(SQL('data.sql')); return { host: new URL(String(rawUrl).trim()).hostname }; }
      catch (e) { throw new Error(`não consegui usar esse banco: ${e.message}`); }
      finally { pool.end().catch(() => {}); }
    },
    async bumpUsage(g, limit) {
      if (!(limit > 0)) return { ok: false, used: 0 };
      const r = await reg.query(`INSERT INTO ai_usage (guild_id, day, calls) VALUES ($1, (now() AT TIME ZONE 'utc')::date, 1)
        ON CONFLICT (guild_id, day) DO UPDATE SET calls = ai_usage.calls + 1 WHERE ai_usage.calls < $2 RETURNING calls`, [String(g), limit]);
      if (r.rows.length) return { ok: true, used: r.rows[0].calls };
      const u = await reg.query(`SELECT calls FROM ai_usage WHERE guild_id = $1 AND day = (now() AT TIME ZONE 'utc')::date`, [String(g)]);
      return { ok: false, used: u.rows[0] ? u.rows[0].calls : limit };
    },

    // ---- mensagens
    async logMessage(r) {
      const g = String(r.guild_id), p = await data(g);
      const x = await p.query(`INSERT INTO messages (guild_id, channel_id, message_id, user_id, role, content, ts)
        VALUES ($1,$2,$3,$4,$5,$6, to_timestamp($7::bigint / 1000.0)) RETURNING id`,
      [g, String(r.channel_id), r.message_id ? String(r.message_id) : null, String(r.user_id), r.role || 'user', clean(r.content), r.ts || Date.now()]);
      return Number(x.rows[0].id);
    },
    async markMessage(g, mid, patch) {
      const p = await data(g);
      const r = await p.query(`UPDATE messages SET edited = COALESCE($3::boolean, edited), deleted = COALESCE($4::boolean, deleted)
        WHERE id = (SELECT id FROM messages WHERE guild_id = $1 AND message_id = $2 ORDER BY id DESC LIMIT 1)`,
      [String(g), String(mid), patch.edited == null ? null : !!patch.edited, patch.deleted == null ? null : !!patch.deleted]);
      return r.rowCount > 0;
    },
    async userMessages(g, u, { channel, role, since = 0, limit = 30, includeDeleted = false } = {}) {
      const p = await data(g);
      return (await p.query(`SELECT * FROM (SELECT ${MSG_COLS} FROM messages
        WHERE guild_id = $1 AND user_id = $2 AND ($3::text IS NULL OR channel_id = $3) AND ($4::text IS NULL OR role = $4)
          AND ts >= to_timestamp($5::bigint / 1000.0) AND ($6::boolean OR NOT deleted)
        ORDER BY ts DESC, id DESC LIMIT $7) t ORDER BY ts ASC, id ASC`,
      [String(g), String(u), channel ? String(channel) : null, role || null, since, includeDeleted, limit])).rows.map(msgRow);
    },
    async recentChannel(g, ch, n = 20) {
      const p = await data(g);
      return (await p.query(`SELECT * FROM (SELECT ${MSG_COLS} FROM messages WHERE guild_id = $1 AND channel_id = $2 AND NOT deleted
        ORDER BY ts DESC, id DESC LIMIT $3) t ORDER BY ts ASC, id ASC`, [String(g), String(ch), n])).rows.map(msgRow);
    },
    async searchMessages(g, u, q, k = 5) {
      const words = [...new Set((String(q).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length >= 3))].slice(0, 12);
      if (!words.length) return [];
      const p = await data(g);
      return (await p.query(`SELECT ${MSG_COLS} FROM messages
        WHERE guild_id = $1 AND ($2::text IS NULL OR user_id = $2) AND NOT deleted AND tsv @@ to_tsquery('portuguese', $3)
        ORDER BY ts_rank(tsv, to_tsquery('portuguese', $3)) DESC, ts DESC LIMIT $4`,
      [String(g), u ? String(u) : null, words.join(' | '), k])).rows.map(msgRow);
    },
    async purgeOld(g, days) {
      const p = await data(g);
      return (await p.query(`DELETE FROM messages WHERE guild_id = $1 AND ts < now() - make_interval(days => $2::int)`, [String(g), days])).rowCount;
    },
    async deleteUserData(g, u, { assistantOnly = false } = {}) {    // assistantOnly: só anotações e conversas com o assistente (canal "asst:"), nunca o log de moderação
      const p = await data(g), a = [String(g), String(u)];
      const m = await p.query(`DELETE FROM messages WHERE guild_id = $1 AND user_id = $2${assistantOnly ? " AND channel_id LIKE 'asst:%'" : ''}`, a);
      const f = await p.query('DELETE FROM facts WHERE guild_id = $1 AND user_id = $2', a);
      if (!assistantOnly) await p.query('DELETE FROM reminders WHERE guild_id = $1 AND user_id = $2', a);
      return { messages: m.rowCount, facts: f.rowCount };
    },

    // ---- fatos
    async addFact(g, u, text, cap = 25) {
      const t = clean(text).trim().slice(0, 200); if (!t) return null;
      const p = await data(g), a = [String(g), String(u)];
      const c = (await p.query('SELECT count(*)::int AS n, COALESCE(bool_or(lower(text) = lower($3)), false) AS dup FROM facts WHERE guild_id = $1 AND user_id = $2', [...a, t])).rows[0];
      if (c.dup) return null;
      if (c.n >= cap) return { full: true };
      const r = await p.query('INSERT INTO facts (guild_id, user_id, text) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *', [...a, t]);
      return r.rows[0] ? factRow(r.rows[0]) : null;
    },
    async listFacts(g, u) { const p = await data(g); return (await p.query('SELECT * FROM facts WHERE guild_id = $1 AND user_id = $2 ORDER BY id', [String(g), String(u)])).rows.map(factRow); },
    async delFact(g, u, id) { const p = await data(g); return (await p.query('DELETE FROM facts WHERE guild_id = $1 AND user_id = $2 AND id = $3::bigint', [String(g), String(u), String(id)])).rowCount > 0; },

    // ---- casos de moderação e eventos
    async createCase(c) {
      const g = String(c.guild_id), cl = await (await data(g)).connect();
      try {
        await cl.query('BEGIN');
        await cl.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`case:${g}`]);          // numeração sem colisão entre moderadores simultâneos
        const r = await cl.query(`INSERT INTO mod_cases (guild_id, case_no, action, target_id, moderator_id, reason, reason_source, evidence, expires_at)
          VALUES ($1, (SELECT COALESCE(MAX(case_no), 0) + 1 FROM mod_cases WHERE guild_id = $1), $2, $3, $4, $5, $6, $7::jsonb, to_timestamp($8::bigint / 1000.0)) RETURNING *`,
        [g, c.action, String(c.target_id), String(c.moderator_id), clean(c.reason), c.reason_source || 'moderator', JSON.stringify(c.evidence || []), c.expires_at || null]);
        await cl.query('COMMIT');
        return caseRow(r.rows[0]);
      } catch (e) { await cl.query('ROLLBACK').catch(() => {}); throw e; } finally { cl.release(); }
    },
    async listCases(g, { target, limit = 10 } = {}) {
      const p = await data(g);
      return (await p.query('SELECT * FROM mod_cases WHERE guild_id = $1 AND ($2::text IS NULL OR target_id = $2) ORDER BY case_no DESC LIMIT $3', [String(g), target ? String(target) : null, limit])).rows.map(caseRow);
    },
    async getCase(g, no) { const p = await data(g); const r = (await p.query('SELECT * FROM mod_cases WHERE guild_id = $1 AND case_no = $2', [String(g), no])).rows[0]; return r ? caseRow(r) : null; },
    async revertCase(g, no) { const p = await data(g); return (await p.query('UPDATE mod_cases SET reverted_at = now() WHERE guild_id = $1 AND case_no = $2 AND reverted_at IS NULL', [String(g), no])).rowCount > 0; },
    async logEvent(e) {                                                            // nunca derruba quem chamou: o log é secundário
      try {
        const g = String(e.guild_id || 'dm'), p = await data(g);
        await p.query('INSERT INTO events (guild_id, kind, actor_id, target_id, payload) VALUES ($1,$2,$3,$4,$5::jsonb)',
          [g, String(e.kind), e.actor_id ? String(e.actor_id) : null, e.target_id ? String(e.target_id) : null, JSON.stringify(e.payload || {})]);
      } catch (err) { log('[pg] logEvent falhou:', err.message); }
    },

    // ---- comandos personalizados
    async listCommands(g) { const p = await data(g); return (await p.query('SELECT * FROM custom_commands WHERE guild_id = $1 ORDER BY name', [String(g)])).rows.map(cmdRow); },
    async getCommand(g, name) { const p = await data(g); const r = (await p.query('SELECT * FROM custom_commands WHERE guild_id = $1 AND name = $2', [String(g), name])).rows[0]; return r ? cmdRow(r) : null; },
    async upsertCommand(g, cmd) {
      const p = await data(g);
      return cmdRow((await p.query(`INSERT INTO custom_commands (guild_id, name, spec, created_by) VALUES ($1,$2,$3::jsonb,$4)
        ON CONFLICT (guild_id, name) DO UPDATE SET spec = EXCLUDED.spec, version = custom_commands.version + 1, enabled = false, tested_at = NULL, tested_version = NULL
        RETURNING *`, [String(g), cmd.name, JSON.stringify(cmd.spec), String(cmd.created_by)])).rows[0]);
    },
    async patchCommand(g, name, patch) {
      const sets = [], vals = [String(g), name];
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'tested_at') { vals.push(v); sets.push(`tested_at = to_timestamp($${vals.length}::bigint / 1000.0)`); }
        else if (k === 'spec') { vals.push(JSON.stringify(v)); sets.push(`spec = $${vals.length}::jsonb`); }
        else if (['webhook_url_enc', 'enabled', 'tested_version'].includes(k)) { vals.push(v); sets.push(`${k} = $${vals.length}`); }
      }
      if (!sets.length) return S.getCommand(g, name);
      const p = await data(g);
      const r = (await p.query(`UPDATE custom_commands SET ${sets.join(', ')} WHERE guild_id = $1 AND name = $2 RETURNING *`, vals)).rows[0];
      return r ? cmdRow(r) : null;
    },
    async delCommand(g, name) { const p = await data(g); return (await p.query('DELETE FROM custom_commands WHERE guild_id = $1 AND name = $2', [String(g), name])).rowCount > 0; }
  };
  return S;
}

module.exports = { createPgStore, guildPoolOpts };
