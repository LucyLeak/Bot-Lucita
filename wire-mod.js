'use strict';
/* Liga a moderação ao bot.js sem editar nada à mão.
 *   node wire-mod.js          → acrescenta um bloco no FIM do bot.js (faz backup em bot.js.bak; rodar de novo não duplica)
 *   node wire-mod.js --undo   → remove o bloco
 * O bloco nunca derruba o bot: se algo faltar (client, arquivo, chave), ele só escreve "[mod] ❌ ..." no log.
 * Se o seu bot.js não usa os nomes client / ask / log / dataDir no nível de cima do arquivo, o bloco avisa no log e a IA fica desligada.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const args = process.argv.slice(2);
const undo = args.includes('--undo');
const file = path.resolve(args.find(a => !a.startsWith('--')) || path.join(__dirname, 'bot.js'));
const START = '// ---- [lucita-mod] moderação (colocado por wire-mod.js; remova com: node wire-mod.js --undo) ----';
const END = '// ---- fim [lucita-mod] ----';

const BLOCK = `
${START}
try {
  if (typeof client === 'undefined') throw new Error('não achei a variável "client" no fim do bot.js (ela é criada dentro de uma função?)');
  const _log = typeof log === 'function' ? log : (...a) => console.log(...a);
  const _dir = typeof dataDir === 'string' ? dataDir : require('path').join(__dirname, 'data');
  const _ask = typeof ask === 'function' ? ask : null;
  if (!_ask) _log('[mod] aviso: não achei a função "ask" do modelo; motivos escritos por IA ficam desligados');
  const _vault = require('./src/personal/crypto').createVault(process.env.MASTER_KEY);
  const _store = require('./src/storage/store').createStore({ dir: _dir, vault: _vault, log: _log });
  const _owners = String(process.env.OWNER_IDS || process.env.OWNER_ID || process.env.DONO_ID || '').split(/[,\\s]+/).filter(Boolean);
  if (!_owners.length) _log('[mod] aviso: defina OWNER_ID=<seu id do Discord> no .env (sem isso você não altera plano/IA de moderação)');
  require('./src/moderation/mod').createMod({ store: _store, vault: _vault, ask: _ask, log: _log, ownerIds: _owners, dataDir: _dir }).attach(client);
} catch (e) { console.log('[mod] ❌ não liguei a moderação:', e.message); }
${END}
`;

const strip = s => s.replace(new RegExp(`\\n?${START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`), '\n');
const syntaxOk = f => spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });

if (!fs.existsSync(file)) { console.error(`não achei ${file}. Rode dentro da pasta do bot ou passe o caminho: node wire-mod.js /caminho/bot.js`); process.exit(1); }
const src = fs.readFileSync(file, 'utf8');
const has = src.includes(START);

if (undo) {
  if (!has) { console.log('nada para remover: a moderação não estava ligada.'); process.exit(0); }
  fs.writeFileSync(file, strip(src).replace(/\n+$/, '\n'));
  console.log('removido. Reinicie: Lucitaaabot restart');
  process.exit(0);
}

const base = path.dirname(file);
const need = ['src/moderation/mod.js', 'src/storage/store.js', 'src/storage/store-local.js', 'src/personal/crypto.js', 'src/shared/lib.js'].filter(f => !fs.existsSync(path.join(base, f)));
if (need.length) { console.error(`faltam na pasta do bot: ${need.join(', ')}. Copie e rode de novo.`); process.exit(1); }

if (!has) fs.copyFileSync(file, `${file}.bak`);          // o backup é sempre o arquivo ORIGINAL, nunca o já modificado
fs.writeFileSync(file, (has ? strip(src) : src).replace(/\n+$/, '\n') + BLOCK);
const chk = syntaxOk(file);
if (chk.status !== 0) {
  if (fs.existsSync(`${file}.bak`)) fs.copyFileSync(`${file}.bak`, file); else fs.writeFileSync(file, src);
  console.error('o bot.js ficaria com erro de sintaxe, então restaurei o original.\n' + (chk.stderr || '').split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}
console.log(`${has ? 'bloco atualizado' : 'moderação ligada'} em ${path.basename(file)} (backup: ${path.basename(file)}.bak).`);
console.log('Agora: Lucitaaabot restart   e depois   Lucitaaabot logs   (procure a linha "[mod] ligado")');
