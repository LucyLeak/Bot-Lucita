'use strict';
/* Armazenamento local (JSON/JSONL) com a MESMA interface do store-pg.js. Serve para rodar sem banco e para testes.
 * Tudo é por guild_id (+ user_id): nada de um servidor aparece em outro. */
const fs = require('fs');
const path = require('path');
const { tokenize } = require('../shared/lib');

function createLocalStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const F = n => path.join(dir, n);
  const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const S = Object.assign({ guilds: {}, staff: [], providers: [], guildDb: {}, usage: {}, facts: [], reminders: [], cases: [], commands: [], nextId: 1 }, readJ(F('hub.json'), {}));
  const save = () => { const t = F('hub.json.tmp'); fs.writeFileSync(t, JSON.stringify(S)); fs.renameSync(t, F('hub.json')); };
  const nid = () => S.nextId++;

  const MSGS = [];
  try {
    for (const line of fs.readFileSync(F('hub-messages.jsonl'), 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const r = JSON.parse(line);
        if (r.op) { const t = MSGS[r.ref]; if (t) Object.assign(t, r.patch); } else { r.id = MSGS.length; MSGS.push(r); }
      } catch { /* linha truncada */ }
    }
  } catch { /* primeiro uso */ }
  const appendMsg = o => fs.appendFileSync(F('hub-messages.jsonl'), JSON.stringify(o) + '\n');
  const rewriteMsgs = () => { fs.writeFileSync(F('hub-messages.jsonl'), MSGS.map(m => JSON.stringify(m)).join('\n') + (MSGS.length ? '\n' : '')); };
  const same = (a, b) => String(a) === String(b);

  return {
    kind: 'local', async init() {}, async close() {},

    // ---- registro
    async getGuild(id) { return S.guilds[id] ? { ...S.guilds[id] } : null; },
    async upsertGuild(id, patch = {}) {
      const g = S.guilds[id] = Object.assign({ id, owner_id: '', tier: 'basic', reply_mode: false, mod_ai: false, mod_ai_quota: 200,
        log_channel: null, retention_days: 90, log_messages: true, settings: {}, created_at: Date.now() }, S.guilds[id], patch);
      save(); return { ...g };
    },
    async listGuilds() { return Object.values(S.guilds).map(g => ({ ...g })); },
    async listStaff(g) { return S.staff.filter(s => s.guild_id === g).map(s => ({ ...s })); },
    async setStaff(g, type, sid, level) {
      S.staff = S.staff.filter(s => !(s.guild_id === g && s.subject_type === type && s.subject_id === sid));
      S.staff.push({ guild_id: g, subject_type: type, subject_id: sid, level }); save();
    },
    async delStaff(g, type, sid) {
      const n = S.staff.length;
      S.staff = S.staff.filter(s => !(s.guild_id === g && s.subject_type === type && s.subject_id === sid)); save();
      return S.staff.length < n;
    },
    async getProvider(t, id) { const p = S.providers.find(x => x.scope_type === t && x.scope_id === id); return p ? { ...p } : null; },
    async setProvider(t, id, p) {
      S.providers = S.providers.filter(x => !(x.scope_type === t && x.scope_id === id));
      S.providers.push({ scope_type: t, scope_id: id, base_url: p.base_url, model: p.model, key_enc: p.key_enc, updated_at: Date.now() }); save();
    },
    async delProvider(t, id) { const n = S.providers.length; S.providers = S.providers.filter(x => !(x.scope_type === t && x.scope_id === id)); save(); return S.providers.length < n; },
    async getGuildDb(g) { return S.guildDb[g] ? { guild_id: g, ...S.guildDb[g] } : null; },
    async setGuildDb(g, url_enc) { S.guildDb[g] = { url_enc, verified_at: Date.now() }; save(); },
    async delGuildDb(g) { const had = !!S.guildDb[g]; delete S.guildDb[g]; save(); return had; },
    async bumpUsage(g, limit) {
      const day = new Date().toISOString().slice(0, 10), k = `${g}|${day}`, used = S.usage[k] || 0;
      if (used >= limit) return { ok: false, used };
      for (const old of Object.keys(S.usage)) if (!old.endsWith(day)) delete S.usage[old];
      S.usage[k] = used + 1; save(); return { ok: true, used: used + 1 };
    },

    // ---- mensagens
    async logMessage(r) {
      const rec = { id: MSGS.length, guild_id: String(r.guild_id), channel_id: String(r.channel_id), message_id: r.message_id ? String(r.message_id) : null,
        user_id: String(r.user_id), role: r.role || 'user', content: String(r.content), ts: r.ts || Date.now(), edited: false, deleted: false };
      MSGS.push(rec); appendMsg(rec); return rec.id;
    },
    async markMessage(g, mid, patch) {
      for (let i = MSGS.length - 1; i >= 0; i--) {
        const m = MSGS[i];
        if (same(m.guild_id, g) && same(m.message_id, mid)) { Object.assign(m, patch); appendMsg({ op: 1, ref: m.id, patch }); return true; }
      }
      return false;
    },
    async userMessages(g, u, { channel, role, since = 0, limit = 30, includeDeleted = false } = {}) {
      return MSGS.filter(m => same(m.guild_id, g) && same(m.user_id, u) && (!channel || same(m.channel_id, channel)) && (!role || m.role === role) &&
        m.ts >= since && (includeDeleted || !m.deleted)).slice(-limit).map(m => ({ ...m }));
    },
    async recentChannel(g, ch, n = 20) { return MSGS.filter(m => same(m.guild_id, g) && same(m.channel_id, ch) && !m.deleted).slice(-n).map(m => ({ ...m })); },
    async searchMessages(g, u, q, k = 5) {
      const qt = new Set(tokenize(q)); if (!qt.size) return [];
      return MSGS.filter(m => same(m.guild_id, g) && (!u || same(m.user_id, u)) && !m.deleted)
        .map(m => ({ m, s: tokenize(m.content).filter(t => qt.has(t)).length })).filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s || b.m.ts - a.m.ts).slice(0, k).map(x => ({ ...x.m }));
    },
    async purgeOld(g, days) {
      const cut = Date.now() - days * 86400000, keep = MSGS.filter(m => !(same(m.guild_id, g) && m.ts < cut)), n = MSGS.length - keep.length;
      if (n) { MSGS.length = 0; keep.forEach((m, i) => { m.id = i; MSGS.push(m); }); rewriteMsgs(); }
      return n;
    },
    async deleteUserData(g, u, { assistantOnly = false } = {}) {     // assistantOnly: só anotações e conversas com o assistente (canal "asst:"), nunca o log de moderação
      const mine = m => same(m.guild_id, g) && same(m.user_id, u) && (!assistantOnly || String(m.channel_id).startsWith('asst:'));
      const before = MSGS.length, keep = MSGS.filter(m => !mine(m));
      MSGS.length = 0; keep.forEach((m, i) => { m.id = i; MSGS.push(m); }); rewriteMsgs();
      const f = S.facts.length; S.facts = S.facts.filter(x => !(same(x.guild_id, g) && same(x.user_id, u)));
      if (!assistantOnly) S.reminders = S.reminders.filter(x => !(same(x.guild_id, g) && same(x.user_id, u)));
      save();
      return { messages: before - keep.length, facts: f - S.facts.length };
    },

    // ---- fatos (memória por pessoa e servidor)
    async addFact(g, u, text, cap = 25) {
      const t = String(text).trim().slice(0, 200); if (!t) return null;
      const mine = S.facts.filter(f => same(f.guild_id, g) && same(f.user_id, u));
      if (mine.some(f => f.text.toLowerCase() === t.toLowerCase())) return null;
      if (mine.length >= cap) return { full: true };
      const f = { id: nid(), guild_id: String(g), user_id: String(u), text: t, ts: Date.now() }; S.facts.push(f); save(); return { ...f };
    },
    async listFacts(g, u) { return S.facts.filter(f => same(f.guild_id, g) && same(f.user_id, u)).map(f => ({ ...f })); },
    async delFact(g, u, id) { const n = S.facts.length; S.facts = S.facts.filter(f => !(same(f.guild_id, g) && same(f.user_id, u) && f.id === id)); save(); return S.facts.length < n; },

    // ---- casos de moderação e eventos
    async createCase(c) {
      const no = S.cases.filter(x => same(x.guild_id, c.guild_id)).reduce((m, x) => Math.max(m, x.case_no), 0) + 1;
      const rec = { id: nid(), guild_id: String(c.guild_id), case_no: no, action: c.action, target_id: String(c.target_id), moderator_id: String(c.moderator_id),
        reason: c.reason, reason_source: c.reason_source || 'moderator', evidence: c.evidence || [], expires_at: c.expires_at || null, reverted_at: null, created_at: Date.now() };
      S.cases.push(rec); save(); return { ...rec };
    },
    async listCases(g, { target, limit = 10 } = {}) { return S.cases.filter(c => same(c.guild_id, g) && (!target || same(c.target_id, target))).slice(-limit).reverse().map(c => ({ ...c })); },
    async getCase(g, no) { const c = S.cases.find(x => same(x.guild_id, g) && x.case_no === no); return c ? { ...c } : null; },
    async revertCase(g, no) { const c = S.cases.find(x => same(x.guild_id, g) && x.case_no === no); if (!c || c.reverted_at) return false; c.reverted_at = Date.now(); save(); return true; },
    async logEvent(e) { fs.appendFileSync(F('hub-events.jsonl'), JSON.stringify({ ts: Date.now(), ...e }) + '\n'); },

    // ---- comandos personalizados
    async listCommands(g) { return S.commands.filter(c => same(c.guild_id, g)).map(c => ({ ...c })); },
    async getCommand(g, name) { const c = S.commands.find(x => same(x.guild_id, g) && x.name === name); return c ? { ...c } : null; },
    async upsertCommand(g, cmd) {
      const old = S.commands.find(x => same(x.guild_id, g) && x.name === cmd.name);
      if (old) { Object.assign(old, { spec: cmd.spec, version: old.version + 1, enabled: false, tested_at: null, tested_version: null }); save(); return { ...old }; }
      const c = { id: nid(), guild_id: String(g), name: cmd.name, spec: cmd.spec, webhook_url_enc: null, enabled: false, tested_at: null, tested_version: null, created_by: String(cmd.created_by), version: 1 };
      S.commands.push(c); save(); return { ...c };
    },
    async patchCommand(g, name, patch) { const c = S.commands.find(x => same(x.guild_id, g) && x.name === name); if (!c) return null; Object.assign(c, patch); save(); return { ...c }; },
    async delCommand(g, name) { const n = S.commands.length; S.commands = S.commands.filter(x => !(same(x.guild_id, g) && x.name === name)); save(); return S.commands.length < n; }
  };
}
module.exports = { createLocalStore };
