'use strict';
/* Funções puras (sem Discord): texto, raciocínio, busca BM25, fuso horário. */

const clip = (v, n) => { const s = String(v == null ? '' : v); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function splitMessage(text, max = 1900) {
  const parts = [];
  let rest = String(text);
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max);
    if (cut < max * 0.5) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest) parts.push(rest);
  let open = false;
  return parts.map((p, i) => {
    let s = (open ? '```\n' : '') + p;
    if (((p.match(/```/g) || []).length) % 2 === 1) open = !open;
    if (open && i < parts.length - 1) s += '\n```';
    return s;
  });
}

// ---- raciocínio: nunca pode vazar para o Discord
const THINK_TAGS = 'think|thinking|thought|reasoning|reflection|scratchpad|antthinking|raciocinio|raciocínio|pensamento';
function stripReasoning(input) {
  let t = String(input == null ? '' : input);
  t = t.replace(new RegExp(`<(${THINK_TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi'), '');
  const close = new RegExp(`<\\/(?:${THINK_TAGS})\\s*>`, 'gi');
  let last = -1, m;
  while ((m = close.exec(t))) last = m.index + m[0].length;
  if (last >= 0) t = t.slice(last);                       // fechou sem abrir: descarta tudo antes
  t = t.replace(new RegExp(`<(?:${THINK_TAGS})\\b[^>]*>[\\s\\S]*$`, 'i'), ''); // abriu sem fechar
  return t.trim();
}

// ---- busca BM25
const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const STOP = new Set(norm(
  'para com uma que por dos das nao mais como mas foi ele ela voce isso esse essa este esta aqui tem ter sao era seu sua meu minha ' +
  'muito tambem quando onde qual quais sobre entre depois ainda entao pra pro vou vai pode quero fazer algo estou estava the and'
).split(' '));
const tokenize = s => (norm(s).match(/[a-z0-9]+/g) || []).filter(t => t.length >= 3 && !STOP.has(t));

class BM25 {
  constructor(minScore = 1.0) { this.post = new Map(); this.len = new Map(); this.total = 0; this.n = 0; this.minScore = minScore; }
  add(id, text) {
    const toks = tokenize(text);
    this.len.set(id, toks.length); this.total += toks.length; this.n++;
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    for (const [t, c] of tf) { let p = this.post.get(t); if (!p) { p = []; this.post.set(t, p); } p.push([id, c]); }
  }
  search(query, k = 5, skip) {
    const qt = [...new Set(tokenize(query))];
    if (!qt.length || !this.n) return [];
    const avg = this.total / this.n || 1, sc = new Map();
    for (const t of qt) {
      const p = this.post.get(t); if (!p) continue;
      const idf = Math.log(1 + (this.n - p.length + 0.5) / (p.length + 0.5));
      for (const [id, c] of p) {
        if (skip && skip.has(id)) continue;
        const dl = this.len.get(id) || 1;
        sc.set(id, (sc.get(id) || 0) + idf * (c * 2.2) / (c + 1.2 * (0.25 + 0.75 * dl / avg)));
      }
    }
    return [...sc].filter(([, s]) => s >= this.minScore).sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, score]) => ({ id, score }));
  }
}

// ---- fuso horário
const tzParts = (ms, tz, opts, loc = 'en-US') =>
  new Intl.DateTimeFormat(loc, { timeZone: tz, hourCycle: 'h23', ...opts }).formatToParts(new Date(ms)).reduce((a, p) => (a[p.type] = p.value, a), {});

function tzOffsetMs(ms, tz) {
  const p = tzParts(ms, tz, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
function zonedToMs(str, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(str).trim());
  if (!m) return null;
  const asUTC = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let off = tzOffsetMs(asUTC, tz), ms = asUTC - off;
  const off2 = tzOffsetMs(ms, tz);
  if (off2 !== off) ms = asUTC - off2;
  return Number.isFinite(ms) ? ms : null;
}
function fmtLocal(ms, tz, withYear = false) {
  const p = tzParts(ms, tz, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }, 'pt-BR');
  return `${p.day}/${p.month}${withYear ? '/' + p.year : ''} ${p.hour}:${p.minute}`;
}
function nowLocal(tz, ms = Date.now()) {
  const p = tzParts(ms, tz, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }, 'pt-BR');
  return `${p.weekday}, ${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

module.exports = { clip, splitMessage, stripReasoning, norm, tokenize, BM25, zonedToMs, fmtLocal, nowLocal };
