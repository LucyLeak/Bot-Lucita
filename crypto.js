'use strict';
/* Cofre de segredos (chaves de API, URLs de banco, webhooks): AES-256-GCM com MASTER_KEY do .env.
 * Formato guardado: base64(iv[12] | tag[16] | cifrado). Sem MASTER_KEY o cofre fica desligado e nada sensível é salvo. */
const crypto = require('crypto');

function parseKey(k) {
  if (!k) return null;
  const b = /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, 'hex') : Buffer.from(k, 'base64');
  if (b.length !== 32) throw new Error('MASTER_KEY precisa ter 32 bytes (64 caracteres hex ou base64). Gere com: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  return b;
}

function createVault(master) {
  const key = parseKey(master);
  const need = () => { if (!key) throw new Error('MASTER_KEY não configurada: não posso guardar segredos com segurança.'); };
  return {
    enabled: !!key,
    enc(plain) {
      need();
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
    },
    dec(b64) {
      need();
      const raw = Buffer.from(String(b64), 'base64');
      if (raw.length < 29) throw new Error('segredo corrompido');
      const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    }
  };
}
module.exports = { createVault };
