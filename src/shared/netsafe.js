'use strict';
/* HTTPS de saída seguro (webhooks, modelo/API de terceiros): só https, só IP público, sem redirecionar, com limite de tempo e de tamanho.
 * A checagem acontece no momento da conexão (lookup), então DNS que muda depois (rebinding) também é barrado. */
const https = require('https');
const dns = require('dns');
const net = require('net');

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::1' || x === '::') return true;
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(x);
    if (hex) { const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16); return isPrivateIp([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255].join('.')); }
    return /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('64:ff9b');
  }
  return true;
}

function guardedLookup(host, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  dns.lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) return cb(new Error('endereço interno/privado não permitido'));
    if (opts && opts.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}

function parseHttps(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw new Error('URL inválida'); }
  if (u.protocol !== 'https:') throw new Error('só URLs https:// são aceitas');
  if (u.username || u.password) throw new Error('URL com usuário/senha não é aceita');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivateIp(host)) throw new Error('endereço interno/privado não permitido');
  if (/^(localhost|.*\.local|.*\.internal|.*\.ts\.net)$/i.test(host)) throw new Error('endereço interno/privado não permitido');
  return u;
}

function safePost(rawUrl, { headers = {}, body = '', method = 'POST', timeoutMs = 8000, maxBytes = 262144 } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = parseHttps(rawUrl); } catch (e) { return reject(e); }
    const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = https.request({
      protocol: 'https:', hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, lookup: guardedLookup,
      headers: { 'content-type': 'application/json', 'content-length': payload.length, ...headers }, timeout: timeoutMs
    }, res => {
      const chunks = []; let n = 0;
      res.on('data', c => { n += c.length; if (n > maxBytes) { req.destroy(new Error('resposta grande demais')); return; } chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', reject);
    req.end(payload);
  });
}

module.exports = { isPrivateIp, parseHttps, safePost };
