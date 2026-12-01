'use strict';
/* Autoconhecimento: o bot lê o próprio código-fonte sozinho, o tempo todo (sem comando).
 * - Ao subir, lê todos os arquivos .js/.json/.sh da pasta, monta um "mapa de si mesmo" e guarda o histórico.
 * - A cada 30s confere se algum arquivo mudou em disco e se relê sozinho (sem reiniciar).
 * - Em TODA resposta o mapa entra no contexto; trechos de código relevantes entram quando a conversa é sobre ela mesma.
 * - Segredos (tokens, chaves) são removidos antes de qualquer leitura; .env nunca é lido.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { BM25, norm, clip, fmtLocal } = require('../shared/lib');

const WANT = /\.(js|json|sh)$/i;
const SKIP = /^(package-lock\.json|\.env.*|keys\.env|.*\.log)$/i;
const MAX_FILE = 250000;

const SECRETS = [
  /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}/g,          // token do Discord
  /\b(?:sk|key|tok|ghp|gho|xox[a-z])[-_][A-Za-z0-9_-]{16,}/g,                // chaves comuns
  /^(\s*"?[A-Z][A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD)"?\s*[=:]\s*).+$/gm    // KEY=valor / "KEY": "valor"
];
// Neutraliza as tags ocultas e de raciocínio: se o modelo repetir um trecho de código, nada é executado por engano.
const TAGS = /<(\/?)(mem|recado|lembrete|think\w*|thought|reasoning|reflection|scratchpad|antthinking)/gi;

function redact(src) {
  let s = String(src);
  SECRETS.forEach((re, i) => { s = s.replace(re, i === 2 ? '$1[oculto]' : '[oculto]'); });
  return s.replace(TAGS, '‹$1$2');
}

// só os segredos (sem mexer em tags): usado também nas respostas que saem para o Discord
function scrub(src) {
  let s = String(src);
  SECRETS.forEach((re, i) => { s = s.replace(re, i === 2 ? '$1[oculto]' : '[oculto]'); });
  return s;
}

const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
const uniq = a => [...new Set(a)];
const all = (re, s, g = 1) => { const o = []; let m; re.lastIndex = 0; while ((m = re.exec(s))) o.push(m[g]); return o; };

function analyze(name, raw) {
  const src = redact(raw);
  const lines = src.split('\n');
  let header = '';
  const blk = /\/\*([\s\S]*?)\*\//.exec(src.slice(0, 900));
  if (blk) header = blk[1].split('\n').map(l => l.replace(/^\s*\*?\s?/, '').trim()).filter(Boolean).join(' ');
  else { const c = /^\/\/\s*(.+)$/m.exec(src.slice(0, 400)); if (c) header = c[1]; }
  const funcs = uniq([
    ...all(/^(?:async\s+)?function\s+(\w+)/gm, src),
    ...all(/^(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/gm, src),
    ...all(/^class\s+(\w+)/gm, src)
  ]);
  return { name, src, lines: lines.length, bytes: Buffer.byteLength(raw), hash: sha(raw), header: clip(header, 220), funcs };
}

function chunkFile(f, size = 45) {
  const L = f.src.split('\n'), out = [];
  let i = 0;
  while (i < L.length) {
    let end = Math.min(i + size, L.length);
    if (end < L.length) {                       // prefere cortar numa linha em branco ou separador de seção
      for (let j = end; j > i + size * 0.6; j--) if (!L[j].trim() || /^\/\/ -{4,}/.test(L[j])) { end = j; break; }
    }
    out.push({ file: f.name, from: i + 1, to: end, text: L.slice(i, end).join('\n') });
    i = end;
  }
  return out;
}

function createSelf({ root, dataDir, tz, log = () => {}, enabled = true, onChange = null, mapBudget = 3200, codeBudget = 4500, pollMs = 30000 }) {
  const STATE = path.join(dataDir, 'self.json');
  const bootAt = Date.now();
  let st = { hashes: {}, history: [], boots: 0 };
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(STATE, 'utf8'))); } catch { /* primeira vez */ }
  const save = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(`${STATE}.tmp`, JSON.stringify(st, null, 1)); fs.renameSync(`${STATE}.tmp`, STATE); } catch (e) { log('[self] não salvei self.json:', e.message); } };
  const note = text => { st.history.push({ t: Date.now(), text }); if (st.history.length > 40) st.history.splice(0, st.history.length - 40); };

  let files = [], chunks = [], index = new BM25(0.8), sig = '', loadedAt = 0;
  let bootHashes = null, extra = { commands: [], events: [], envs: [], deps: '' };
  let timer = null;

  function scan() {
    const out = [];
    const ignoredDirs = new Set(['.git', 'node_modules', 'data', 'coverage', 'dist', 'build']);
    function walk(dir) {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.isDirectory()) {
          if (!ignoredDirs.has(entry.name)) walk(path.join(dir, entry.name));
          continue;
        }
        if (!entry.isFile() || !WANT.test(entry.name) || SKIP.test(entry.name)) continue;
        const file = path.join(dir, entry.name);
        const name = path.relative(root, file).split(path.sep).join('/');
        try {
          const s = fs.statSync(file);
          if (s.size <= MAX_FILE) out.push({ name, file, key: `${s.mtimeMs}:${s.size}` });
        } catch { /* sumiu no meio */ }
      }
    }
    try { walk(root); } catch { return out; }
    return out;
  }

  function load(first = false) {
    const list = scan();
    const fresh = [];
    for (const it of list) {
      try { fresh.push(analyze(it.name, fs.readFileSync(it.file, 'utf8'))); } catch { /* ilegível: ignora */ }
    }
    // mudanças em relação à última leitura (ou ao que eu era na última vez que subi)
    const prev = first ? st.hashes : Object.fromEntries(files.map(f => [f.name, f.hash]));
    const now = Object.fromEntries(fresh.map(f => [f.name, f.hash]));
    const changed = [
      ...fresh.filter(f => prev[f.name] && prev[f.name] !== f.hash).map(f => `${f.name} mudou`),
      ...fresh.filter(f => Object.keys(prev).length && !prev[f.name]).map(f => `${f.name} apareceu`),
      ...Object.keys(prev).filter(n => !now[n]).map(n => `${n} sumiu`)
    ];
    if (first && !Object.keys(st.hashes).length) note('primeira vez que li meu próprio código');
    else if (changed.length) note(`${first ? 'desde a última vez que subi' : 'em tempo real'}: ${changed.join(', ')}`);
    files = fresh;
    if (first) bootHashes = now;
    st.hashes = now; save();

    chunks = files.flatMap(f => chunkFile(f));
    index = new BM25(0.8);
    chunks.forEach((c, i) => index.add(i, `${c.file} ${c.text}`));

    const joined = files.map(f => f.src).join('\n');
    const pkg = files.find(f => f.name === 'package.json');
    let deps = '';
    try { const p = JSON.parse(pkg ? pkg.src : '{}'); deps = Object.entries(p.dependencies || {}).map(([k, v]) => `${k} ${v}`).join(', ') + (p.engines && p.engines.node ? ` · node ${p.engines.node}` : ''); } catch { /* json quebrado */ }
    extra = {
      commands: all(/new SlashCommandBuilder\(\)\s*\.setName\('([^']+)'\)\s*\.setDescription\('([^']*)'\)/g, joined, 0)
        .map(s => /setName\('([^']+)'\)\s*\.setDescription\('([^']*)'\)/.exec(s)).filter(Boolean).map(m => `/${m[1]} (${m[2]})`),
      events: uniq(all(/client\.(?:on|once)\('(\w+)'/g, joined)),
      envs: uniq(all(/process\.env\.([A-Z][A-Z0-9_]+)/g, joined)).filter(e => !/TOKEN|KEY/.test(e)),
      deps
    };
    sig = list.map(i => `${i.name}:${i.key}`).join('|');
    loadedAt = Date.now();
    return changed;
  }

  const drift = () => files.filter(f => bootHashes && bootHashes[f.name] !== f.hash).map(f => f.name)
    .concat(Object.keys(bootHashes || {}).filter(n => !files.some(f => f.name === n)));

  function mapText() {
    const total = files.reduce((n, f) => n + f.lines, 0);
    const L = [`AUTOCONHECIMENTO — leio meu próprio código-fonte sozinha, o tempo todo (última leitura ${fmtLocal(loadedAt, tz)}; no ar desde ${fmtLocal(bootAt, tz)}; ${st.boots}ª vez que subo). É isto que eu sou:`];
    L.push(`Arquivos (${files.length}, ${total} linhas): ` + files.map(f => `${f.name} (${f.lines}l)`).join(', '));
    for (const f of files) if (f.name !== 'package.json') L.push(`• ${f.name}: ${f.header || 'sem descrição'}${f.funcs.length ? ` | funções: ${f.funcs.slice(0, 16).join(', ')}` : ''}`);
    if (extra.commands.length) L.push(`Meus comandos slash: ${extra.commands.join('; ')}`);
    if (extra.events.length) L.push(`Eventos do Discord que escuto: ${extra.events.join(', ')}`);
    if (extra.envs.length) L.push(`Configuro-me por variáveis do .env: ${extra.envs.join(', ')}`);
    if (extra.deps) L.push(`Dependências: ${extra.deps}`);
    const d = drift();
    if (d.length) L.push(`⚠️ O código em disco mudou depois que subi (${d.join(', ')}). O que estou executando agora ainda é a versão antiga até eu reiniciar.`);
    const h = st.history.slice(-5).map(x => `${fmtLocal(x.t, tz)} ${x.text}`);
    if (h.length) L.push('Minhas mudanças recentes: ' + h.join(' | '));
    return clip(L.join('\n'), mapBudget);
  }

  const WANTS_CODE = /codigo|fonte|source|arquivo|script|funcao|funcoes|bug|implement|programa|por dentro|funciona|como voce (e|foi|trabalha)|melhor|\.js\b|\.json\b|\bbot\b|memoria|lembrete|comando|recado|presenca|gateway|se conhec|quem voce e|o que voce (e|faz|sabe)/;

  function codeFor(query) {
    const q = norm(query || '');
    if (!q || !WANTS_CODE.test(q)) return '';
    const picked = new Map(); let used = 0;
    const take = (c, i) => {
      const len = c.text.length + 40;
      if (picked.has(i) || used + len > codeBudget) return false;
      picked.set(i, c); used += len; return true;
    };
    // arquivo citado pelo nome: traz o começo dele
    for (const f of files) {
      const baseName = path.posix.basename(f.name);
      if (q.includes(norm(f.name)) || q.includes(norm(baseName))) {
        chunks.forEach((c, i) => { if (c.file === f.name) take(c, i); });
      }
    }
    const aboutSelf = /self\.js|autoconhec|ler (o )?meu (proprio )?codigo|me conhec|se conhec/.test(q);   // self.js tem palavras-chave que poluem a busca
    for (const h of index.search(query, 10)) {
      if (aboutSelf || path.posix.basename(chunks[h.id].file) !== 'self.js') take(chunks[h.id], h.id);
    }
    if (!picked.size) return '';
    const body = [...picked].sort((a, b) => a[0] - b[0]).map(([, c]) => `--- ${c.file} (linhas ${c.from}-${c.to}) ---\n${c.text}`).join('\n');
    return `TRECHOS DO MEU PRÓPRIO CÓDIGO (relevantes para esta conversa):\n${body}`;
  }

  const GUIA = 'Use isto como conhecimento próprio, em primeira pessoa ("meu código", "eu faço isso em…"). Afirme só o que está aqui; se o trecho necessário não apareceu, diga que precisa olhar o arquivo em vez de inventar. ' +
    'Segredos são ocultados antes de eu ler. Não despeje código nem fale do meu código se o dono não perguntou. Trechos entre ‹ › com tags trocadas são só ilustração.';

  function context(query) {
    if (!enabled || !files.length) return '';
    const parts = [mapText()];
    const c = codeFor(query);
    if (c) parts.push(c);
    parts.push(GUIA);
    return '\n\n' + parts.join('\n\n');
  }

  function check() {
    const cur = scan().map(i => `${i.name}:${i.key}`).join('|');
    if (cur === sig) return;
    const ch = load(false);
    if (ch.length) {
      log(`[self] reli meu código: ${ch.join(', ')}${drift().length ? ' (reinicie para aplicar)' : ''}`);
      if (onChange) { try { onChange(ch, drift()); } catch (e) { log('[self] onChange falhou:', e.message); } }
    }
  }

  function start() {
    if (!enabled || timer) return;
    st.boots = (st.boots || 0) + 1;
    const ch = load(true);
    log(`[self] li meu próprio código: ${files.length} arquivos, ${files.reduce((n, f) => n + f.lines, 0)} linhas${ch.length ? ` • ${ch.join(', ')}` : ''}`);
    timer = setInterval(() => { try { check(); } catch (e) { log('[self] erro:', e.message); } }, pollMs);
    timer.unref();
  }

  const brief = () => enabled
    ? `${files.length} arquivos, ${files.reduce((n, f) => n + f.lines, 0)} linhas lidos${drift().length ? ` • ⚠️ mudou em disco: ${drift().join(', ')} (reinicie)` : ' • em dia com o disco'}`
    : 'desligado';

  return { start, context, brief, drift, reload: () => load(false) };
}

module.exports = { createSelf, redact, scrub };
