'use strict';
/* Backup automático da memória: copia data/ (mensagens, fatos, lembretes, estado) a cada 24h e guarda os últimos N. */

const fs = require('fs');
const path = require('path');
const { fmtLocal } = require('../shared/lib');

const FILES = [
  'messages.jsonl', 'facts.json', 'reminders.json', 'state.json', 'self.json',
  'profile.json', 'hub.json', 'hub-messages.jsonl', 'hub-events.jsonl'
];
const NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}$/;

function createBackup({ dataDir, tz, keep = 7, everyH = 24, log = () => {} }) {
  const root = path.join(dataDir, 'backups');
  const list = () => { try { return fs.readdirSync(root).filter(d => NAME.test(d)).sort(); } catch { return []; } };
  const lastAt = () => {
    const l = list();
    try { return l.length ? fs.statSync(path.join(root, l[l.length - 1])).mtimeMs : 0; } catch { return 0; }
  };

  function run() {
    const name = new Date().toISOString().slice(0, 16).replace(':', '-');
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    let n = 0;
    for (const f of FILES) {
      const src = path.join(dataDir, f);
      try { if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(dir, f)); n++; } }
      catch (e) { log(`[backup] não copiei ${f}:`, e.message); }
    }
    if (!n) { fs.rmSync(dir, { recursive: true, force: true }); return null; }
    for (const old of list().slice(0, -keep)) fs.rmSync(path.join(root, old), { recursive: true, force: true });
    log(`[backup] ${name}: ${n} arquivo(s), guardando os últimos ${keep}`);
    return name;
  }

  function maybe() {
    if (Date.now() - lastAt() < everyH * 3600000) return null;
    try { return run(); } catch (e) { log('[backup] falhou:', e.message); return null; }
  }

  let timer = null;
  function start() {
    if (timer) return;
    maybe();
    timer = setInterval(maybe, 3600000);   // confere de hora em hora
    timer.unref();
  }

  const brief = () => { const t = lastAt(); return t ? `último em ${fmtLocal(t, tz)} • ${list().length} guardado(s)` : 'nenhum ainda'; };
  return { start, brief, run };
}

module.exports = { createBackup };
