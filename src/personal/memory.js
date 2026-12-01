'use strict';
/* Memória permanente: log de TUDO (messages.jsonl), fatos, lembretes/recados e estado. */

const fs = require('fs');
const path = require('path');
const { clip, BM25, zonedToMs, fmtLocal, nowLocal, stripReasoning, norm } = require('../shared/lib');

const RULES = `REGRAS DE RESPOSTA:
- Responda somente com a resposta final. Nunca mostre raciocínio, rascunho, análise passo a passo nem tags de pensamento.
- Trate a memória abaixo como lembrança natural sua. Se algo não estiver nela, diga que não lembra em vez de inventar.
- Ações ocultas: o dono nunca vê estas tags. Coloque-as no final da resposta e nunca as mencione.
  <mem>fato duradouro sobre o dono</mem> guarda preferências, pessoas, rotinas, projetos, decisões e datas importantes.
  <lembrete em="AAAA-MM-DDTHH:MM">texto</lembrete> avisa numa data e hora (horário local; calcule a partir de "Agora").
  <recado>texto</recado> entrega a mensagem na próxima vez que o dono ficar online.
- Use as tags só quando fizer sentido ou quando o dono pedir, e confirme em linguagem natural o que registrou.`;

function createMemory({ dir, tz, turns = 12, factsBudget = 3500, memBudget = 3500, log = () => {} }) {
  fs.mkdirSync(dir, { recursive: true });
  const FILE = {
    msgs: path.join(dir, 'messages.jsonl'), facts: path.join(dir, 'facts.json'),
    rems: path.join(dir, 'reminders.json'), state: path.join(dir, 'state.json')
  };
  const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJSON = (f, v) => { const t = `${f}.tmp`; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, f); };

  const DEFAULT_STATE = { nextFact: 1, nextRem: 1, lastGreet: 0, cutoff: {} };
  const state = Object.assign({}, DEFAULT_STATE, readJSON(FILE.state, {}));
  let persistence = null, persistenceUserId = '', persistenceQueue = Promise.resolve(), persistenceError = null;
  function schedulePersistence(method, value) {
    if (!persistence) return;
    const copy = value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
    persistenceQueue = persistenceQueue.then(async () => {
      if (persistenceError) {
        // O snapshot atual já contém todas as alterações locais, inclusive a operação que
        // acabou de entrar na fila. Não execute depois o payload antigo: ele pode reverter
        // uma edição/remoção mais recente.
        await persistence.replaceMemory(persistenceUserId, localSnapshot());
        persistenceError = null;
        log('[private-sql] sincronização completa recuperou alterações locais pendentes');
        return;
      }
      await persistence[method](persistenceUserId, copy);
    }).catch(e => {
      persistenceError = e;
      log('[private-sql] falha ao persistir ' + method + ': ' + e.message);
    });
  }
  const saveState = () => { writeJSON(FILE.state, state); schedulePersistence('saveState', state); };

  // ---------- mensagens (nada é apagado)
  const MSGS = [], recent = new Map();
  let msgIdx = new BM25();
  function ingest(rec) {
    rec.id = MSGS.length; MSGS.push(rec); msgIdx.add(rec.id, rec.text);
    const a = recent.get(rec.ch) || []; a.push(rec);
    if (a.length > 400) a.splice(0, a.length - 200);
    recent.set(rec.ch, a);
    return rec;
  }
  try {
    for (const line of fs.readFileSync(FILE.msgs, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const r = JSON.parse(line);
        if (r && r.op) {                                   // edição/exclusão registrada depois (o log em si nunca é reescrito)
          const t = MSGS[r.ref];
          if (t) { if (r.op === 'del') t.deleted = true; else if (r.op === 'edit' && r.text) t.text = r.text; }
        } else if (r && r.text) ingest(r);
      } catch { /* linha truncada */ }
    }
  } catch { /* primeiro uso */ }

  function logMsg(ch, role, text) {
    const rec = ingest({ t: Date.now(), ch, role, text });
    fs.appendFileSync(FILE.msgs, JSON.stringify({ t: rec.t, ch, role, text }) + '\n');
    schedulePersistence('saveMessage', rec);
    return rec;
  }
  function opMsg(op, rec, text) {
    if (!rec || rec.id == null) return;
    if (op === 'del') rec.deleted = true; else rec.text = text;
    try { fs.appendFileSync(FILE.msgs, JSON.stringify({ t: Date.now(), op, ref: rec.id, text }) + '\n'); } catch { /* sem disco: vale só até reiniciar */ }
    schedulePersistence('saveMessage', rec);
  }
  const lastMessages = (ch, n, role) => (recent.get(ch) || []).filter(m => !m.deleted && (!role || m.role === role)).slice(-n).map(m => m.text);
  function windowFor(ch) {
    const cut = state.cutoff[ch] || 0;
    const a = (recent.get(ch) || []).filter(m => m.t > cut && !m.deleted).slice(-turns * 2);
    const messages = [], ids = new Set();
    for (const m of a) {
      ids.add(m.id);
      const last = messages[messages.length - 1];
      if (last && last.role === m.role) last.content += `\n\n${m.text}`;
      else messages.push({ role: m.role, content: m.text });
    }
    return { messages, ids };
  }
  function clearContext(ch) { state.cutoff[ch] = Date.now(); saveState(); }

  // ---------- fatos
  let FACTS = readJSON(FILE.facts, []), factIdx = new BM25();
  const rebuildFacts = () => { factIdx = new BM25(); FACTS.forEach(f => factIdx.add(f.id, f.text)); };
  rebuildFacts();
  function addFact(text) {
    const t = clip(String(text).trim(), 500);
    if (!t) return null;
    const key = norm(t).replace(/\s+/g, ' ');
    if (FACTS.some(f => norm(f.text).replace(/\s+/g, ' ') === key)) return null;
    const f = { id: state.nextFact++, t: Date.now(), text: t };
    FACTS.push(f); factIdx.add(f.id, f.text);
    writeJSON(FILE.facts, FACTS); saveState(); schedulePersistence('saveFact', f);
    return f;
  }
  function delFact(id) {
    const n = FACTS.length; FACTS = FACTS.filter(f => f.id !== id);
    if (FACTS.length === n) return false;
    rebuildFacts(); writeJSON(FILE.facts, FACTS); schedulePersistence('deleteFact', id); return true;
  }

  // ---------- lembretes (kind: 'time') e recados (kind: 'online')
  const REMS = readJSON(FILE.rems, []);
  const saveRems = () => writeJSON(FILE.rems, REMS);
  function addRem(kind, text, due = null) {
    const r = { id: state.nextRem++, kind, due, text: clip(String(text).trim(), 800), done: false, created: Date.now() };
    REMS.push(r); saveRems(); saveState(); schedulePersistence('saveReminder', r);
    return r;
  }
  const pending = () => REMS.filter(r => !r.done);
  const dueReminders = (now = Date.now()) => REMS.filter(r => !r.done && r.kind === 'time' && r.due <= now);
  const pendingOnline = () => REMS.filter(r => !r.done && r.kind === 'online');
  function markDone(id) { const r = REMS.find(x => x.id === id); if (r) { r.done = true; saveRems(); schedulePersistence('saveReminder', r); } return !!r; }
  function cancelRem(id) { const r = REMS.find(x => x.id === id && !x.done); if (!r) return false; r.done = true; saveRems(); schedulePersistence('saveReminder', r); return true; }

  // ---------- montagem do contexto
  function pickFacts(query) {
    const total = FACTS.reduce((n, f) => n + f.text.length + 10, 0);
    if (total <= factsBudget) return FACTS;
    const byId = new Map(FACTS.map(f => [f.id, f]));
    const order = [...factIdx.search(query, 40).map(h => h.id), ...FACTS.map(f => f.id).reverse()];
    const chosen = new Set(); let used = 0;
    for (const id of order) {
      const f = byId.get(id); if (!f || chosen.has(id)) continue;
      if (used + f.text.length + 10 > factsBudget) break;
      used += f.text.length + 10; chosen.add(id);
    }
    return FACTS.filter(f => chosen.has(f.id));
  }
  function pickMemories(query, skip) {
    const hits = msgIdx.search(query, 8, skip);
    const picked = new Set(); let used = 0;
    outer: for (const { id } of hits) {
      for (const j of [id, id + 1]) {
        const m = MSGS[j];
        if (!m || m.deleted || picked.has(j) || skip.has(j) || (j !== id && m.ch !== MSGS[id].ch)) continue;
        const len = Math.min(m.text.length, 350) + 30;
        if (used + len > memBudget) break outer;
        used += len; picked.add(j);
      }
    }
    return [...picked].sort((a, b) => a - b).map(j => {
      const m = MSGS[j];
      return `[${fmtLocal(m.t, tz, true)}] ${m.role === 'user' ? 'Dono' : 'Eu'}: ${clip(m.text, 350).replace(/\n+/g, ' ')}`;
    }).join('\n');
  }
  function buildSystem(base, query, skip = new Set()) {
    const parts = [base, `Agora: ${nowLocal(tz)} (${tz}).`, RULES];
    const facts = pickFacts(query || '');
    if (facts.length) parts.push('O QUE VOCÊ SABE SOBRE O DONO (memória de longo prazo):\n' + facts.map(f => `- ${f.text}`).join('\n'));
    const mem = query ? pickMemories(query, skip) : '';
    if (mem) parts.push('LEMBRANÇAS DE CONVERSAS ANTIGAS (use só se ajudarem):\n' + mem);
    const ag = pending().slice(0, 20);
    if (ag.length) parts.push('AGENDA E RECADOS PENDENTES:\n' + ag.map(r => r.kind === 'time' ? `- ${fmtLocal(r.due, tz)}: ${r.text}` : `- (ao ficar online) ${r.text}`).join('\n'));
    return parts.join('\n\n');
  }

  // ---------- resposta do modelo: tira raciocínio e executa as tags ocultas
  function processReply(raw) {
    let t = stripReasoning(raw);
    const notes = [];
    t = t.replace(/<mem>([\s\S]*?)<\/mem>/gi, (_, x) => { const f = addFact(x); if (f) notes.push(`🧠 memória #${f.id}`); return ''; });
    t = t.replace(/<recado>([\s\S]*?)<\/recado>/gi, (_, x) => {
      if (!x.trim()) return ''; const r = addRem('online', x); notes.push(`📬 recado #${r.id}`); return '';
    });
    t = t.replace(/<lembrete\s+em\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/lembrete>/gi, (_, em, x) => {
      const due = zonedToMs(em, tz);
      if (!due || due < Date.now() - 60000 || !x.trim()) { notes.push('⚠️ lembrete ignorado (data inválida)'); return ''; }
      const r = addRem('time', x, due); notes.push(`⏰ lembrete #${r.id} · ${fmtLocal(due, tz)}`); return '';
    });
    t = t.replace(/<(?:mem|recado|lembrete)\b[^>]*>[\s\S]*$/i, '').replace(/<\/(?:mem|recado|lembrete)>/gi, '').trim();
    if (!t && notes.length) t = 'Feito ✅';
    return { text: t, notes };
  }


  function localSnapshot() {
    return {
      state: { ...state },
      messages: MSGS.map(m => ({ id: m.id, t: m.t, ch: m.ch, role: m.role, text: m.text, deleted: !!m.deleted })),
      facts: FACTS.map(f => ({ ...f })),
      reminders: REMS.map(r => ({ ...r }))
    };
  }

  function restoreSnapshot(snapshot) {
    MSGS.length = 0; recent.clear(); msgIdx = new BM25();
    for (const m of snapshot.messages || []) ingest({ t: Number(m.t), ch: String(m.ch), role: String(m.role), text: String(m.text), deleted: !!m.deleted });
    FACTS = (snapshot.facts || []).map(f => ({ ...f })); rebuildFacts();
    REMS.length = 0; (snapshot.reminders || []).forEach(r => REMS.push({ ...r }));
    Object.keys(state).forEach(k => delete state[k]);
    Object.assign(state, DEFAULT_STATE, snapshot.state || {});
  }

  function stableValue(value) {
    if (Array.isArray(value)) return value.map(stableValue);
    if (value && typeof value === 'object') {
      return Object.keys(value).sort().reduce((out, key) => {
        out[key] = stableValue(value[key]);
        return out;
      }, {});
    }
    return value;
  }

  function normalizedSnapshot(snapshot) {
    const s = snapshot || {};
    return {
      state: stableValue(Object.assign({}, DEFAULT_STATE, s.state || {})),
      messages: (s.messages || []).map(m => ({
        id: Number(m.id), t: Number(m.t), ch: String(m.ch || ''),
        role: String(m.role || ''), text: String(m.text || ''), deleted: !!m.deleted
      })).sort((a, b) => a.id - b.id),
      facts: (s.facts || []).map(f => ({
        id: Number(f.id), t: Number(f.t), text: String(f.text || '')
      })).sort((a, b) => a.id - b.id),
      reminders: (s.reminders || []).map(r => ({
        id: Number(r.id), kind: String(r.kind || ''), due: r.due == null ? null : Number(r.due),
        text: String(r.text || ''), done: !!r.done, created: Number(r.created)
      })).sort((a, b) => a.id - b.id)
    };
  }

  function snapshotHasData(snapshot) {
    const s = normalizedSnapshot(snapshot);
    return !!(s.messages.length || s.facts.length || s.reminders.length ||
      JSON.stringify(s.state) !== JSON.stringify(stableValue(DEFAULT_STATE)));
  }

  function snapshotsEqual(a, b) {
    return JSON.stringify(normalizedSnapshot(a)) === JSON.stringify(normalizedSnapshot(b));
  }

  function backupPersistenceConflict(local, remote) {
    const root = path.join(dir, 'backups', 'private-sql-conflicts');
    fs.mkdirSync(root, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid;
    const target = path.join(root, stamp);
    fs.mkdirSync(target, { recursive: false });
    fs.writeFileSync(path.join(target, 'local.json'), JSON.stringify(local, null, 2), { flag: 'wx' });
    fs.writeFileSync(path.join(target, 'postgresql.json'), JSON.stringify(remote, null, 2), { flag: 'wx' });
    return target;
  }

  function mirrorSnapshotToDisk() {
    const tmp = FILE.msgs + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, MSGS.map(m => JSON.stringify({ t: m.t, ch: m.ch, role: m.role, text: m.text, deleted: !!m.deleted })).join('\n') + (MSGS.length ? '\n' : ''));
    fs.renameSync(tmp, FILE.msgs);
    writeJSON(FILE.facts, FACTS);
    writeJSON(FILE.rems, REMS);
    writeJSON(FILE.state, state);
  }

  async function usePersistence(adapter, userId) {
    if (!adapter) return 'local';
    await adapter.init();
    const loaded = await adapter.loadMemory(String(userId));
    const local = localSnapshot();
    let source = 'migrated-local-to-postgresql';

    if (loaded) {
      const localHasData = snapshotHasData(local);
      const remoteHasData = snapshotHasData(loaded);
      if (localHasData && remoteHasData && !snapshotsEqual(local, loaded)) {
        const backupDir = backupPersistenceConflict(local, loaded);
        throw new Error('memória local e PostgreSQL divergentes; nenhuma cópia foi sobrescrita. Backups completos: ' + backupDir);
      }
      if (localHasData && !remoteHasData) {
        await adapter.replaceMemory(String(userId), local);
        log('[private-sql] memória local preservada e sincronizada; PostgreSQL continha apenas estado vazio');
      } else {
        restoreSnapshot(loaded);
        mirrorSnapshotToDisk();
        source = 'postgresql';
        log('[private-sql] memória carregada do PostgreSQL');
      }
    } else {
      await adapter.replaceMemory(String(userId), local);
      log('[private-sql] memória local inicial copiada para PostgreSQL');
    }

    persistence = adapter;
    persistenceUserId = String(userId);
    persistenceError = null;
    return source;
  }

  async function flushPersistence() {
    if (!persistence) return;
    await persistenceQueue;
    if (persistenceError) {
      await persistence.replaceMemory(persistenceUserId, localSnapshot());
      persistenceError = null;
      log('[private-sql] alterações locais pendentes sincronizadas no encerramento');
    }
  }

  function searchAll(q) {
    const f = factIdx.search(q, 5).map(h => FACTS.find(x => x.id === h.id)).filter(Boolean);
    const m = msgIdx.search(q, 5).map(h => MSGS[h.id]).filter(x => x && !x.deleted);
    return { facts: f, msgs: m };
  }

  return {
    state, saveState, tz, logMsg, windowFor, lastMessages, editMsg: (r, t) => opMsg('edit', r, t), dropMsg: r => opMsg('del', r), clearContext, buildSystem, processReply, searchAll,
    addFact, delFact, listFacts: () => FACTS.slice(), addRem, pending, dueReminders, pendingOnline, markDone, cancelRem,
    counts: () => ({ messages: MSGS.length, facts: FACTS.length, pending: pending().length }),
    usePersistence, flushPersistence
  };
}

module.exports = { createMemory };
