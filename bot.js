'use strict';

/* Assistente pessoal no Discord -> Lucitaaasys Unified Gateway.
 * Foco: DM só com o dono (OWNER_ID). Memória permanente, lembretes, recados ao ficar online.
 * Servidores: opcional (SERVER_MODE=on), ainda assim só o dono é atendido.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  Client, GatewayIntentBits, Partials, ChannelType, SlashCommandBuilder, REST, Routes
} = require('discord.js');
const { clip, splitMessage, fmtLocal } = require('./src/shared/lib');
const { loadEnvFile } = require('./src/core/env');
const { buildCommandRegistry } = require('./src/core/command-registry');
const { createMemory } = require('./src/personal/memory');
const { createSelf, scrub } = require('./src/personal/self');
const { createBackup } = require('./src/personal/backup');
const { createChat } = require('./src/personal/chat');
const { createVault } = require('./src/personal/crypto');
const { createStore } = require('./src/storage/store');
const { createPrivateStore } = require('./src/storage/private-store');
const { createMod } = require('./src/moderation/mod');
const { createAssistant } = require('./src/assistant/assistant');
const { createOnboarding } = require('./src/configuration/onboarding');

// ------------------------------------------------------------ config
loadEnvFile(path.join(__dirname, '.env'));

function gatewayKeyFallback() {
  try {
    const m = /^GATEWAY_KEY=(.+)$/m.exec(fs.readFileSync(path.join(os.homedir(), '.ecolucitaaa', 'gateway', 'keys.env'), 'utf8'));
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch { return ''; }
}
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const flag = (v, d) => (v === undefined || v === '' ? d : /^(1|on|true|sim|yes)$/i.test(String(v)));

const CFG = {
  token: process.env.DISCORD_TOKEN || '',
  owner: (process.env.OWNER_ID || '').trim(),
  base: (process.env.LUCITA_BASE_URL || '').trim().replace(/\/+$/, ''),
  key: process.env.LUCITA_API_KEY || gatewayKeyFallback(),
  model: process.env.LUCITA_MODEL || 'LUCITA_NEXUS',
  system: process.env.SYSTEM_PROMPT ||
    'Você é a Lucita, assistente pessoal particular do seu dono, conversando por DM no Discord. ' +
    'Seja calorosa, direta e natural, em português do Brasil, sem enrolação.',
  tz: process.env.TZ_LOCAL || 'America/Sao_Paulo',
  turns: num(process.env.HISTORY_TURNS, 12),
  maxTokens: num(process.env.MAX_TOKENS, 1500),
  timeoutMs: num(process.env.TIMEOUT_MS, 120000),
  dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
  privateSqlEnabled: flag(process.env.PRIVATE_SQL_ENABLED, false),
  privateDatabaseUrl: process.env.PRIVATE_DATABASE_URL || '',
  privateSqlAllowedUsers: [...new Set(String(process.env.PRIVATE_SQL_ALLOWED_USERS || '').split(',').map(x => x.trim()).filter(Boolean))],
  servers: flag(process.env.SERVER_MODE, false),
  memberLog: flag(process.env.MEMBER_LOG, false),
  watch: flag(process.env.ONLINE_WATCH, true),
  greeting: flag(process.env.ONLINE_GREETING, true),
  greetCooldownMin: num(process.env.ONLINE_COOLDOWN_MIN, 60),
  awayMs: num(process.env.ONLINE_MIN_AWAY_MIN, 15) * 60000,     // ausência mínima para a Lucita puxar assunto
  settleMs: num(process.env.ONLINE_SETTLE_SEC, 20) * 1000,      // espera o status "assentar" (ignora abre-e-fecha rápido)
  selfAware: flag(process.env.SELF_AWARE, true)          // lê o próprio código o tempo todo (SELF_AWARE=0 desliga)
};
if (!CFG.token) { console.error('[erro] DISCORD_TOKEN ausente no .env'); process.exit(1); }
if (!/^\d{15,25}$/.test(CFG.owner)) { console.error('[erro] OWNER_ID ausente/inválido no .env (seu ID numérico do Discord)'); process.exit(1); }
if (!CFG.base) { console.error('[erro] LUCITA_BASE_URL ausente no .env; informe o endereço do seu gateway.'); process.exit(78); }
try {
  const gatewayUrl = new URL(CFG.base);
  if (!['http:', 'https:'].includes(gatewayUrl.protocol)) throw new Error('protocolo inválido');
} catch {
  console.error('[erro] LUCITA_BASE_URL inválida; use uma URL http:// ou https:// válida.');
  process.exit(78);
}
if (!CFG.key) { console.error('[erro] Sem chave do gateway (LUCITA_API_KEY ou GATEWAY_KEY em keys.env)'); process.exit(78); }
if (CFG.privateSqlEnabled && !CFG.privateDatabaseUrl) {
  console.error('[erro] PRIVATE_SQL_ENABLED está ativo, mas PRIVATE_DATABASE_URL não foi definido.');
  process.exit(78);
}
if (CFG.privateSqlEnabled && CFG.privateSqlAllowedUsers.some(id => !/^\d{15,25}$/.test(id))) {
  console.error('[erro] PRIVATE_SQL_ALLOWED_USERS contém um ID Discord inválido.');
  process.exit(78);
}
if (CFG.privateSqlEnabled && process.env.DATABASE_URL) {
  try {
    const privateDb = new URL(CFG.privateDatabaseUrl), publicDb = new URL(process.env.DATABASE_URL);
    if (privateDb.hostname.toLowerCase() === publicDb.hostname.toLowerCase() && (privateDb.port || '5432') === (publicDb.port || '5432') && privateDb.pathname.slice(1) === publicDb.pathname.slice(1)) {
      console.error('[erro] PRIVATE_DATABASE_URL precisa apontar para um banco separado de DATABASE_URL.');
      process.exit(78);
    }
  } catch (e) {
    console.error('[erro] Não consegui validar a separação entre PRIVATE_DATABASE_URL e DATABASE_URL:', e.message);
    process.exit(78);
  }
}

const log = (...a) => console.log(new Date().toISOString(), ...a);
const mem = createMemory({ dir: CFG.dataDir, tz: CFG.tz, turns: CFG.turns, log });
// Aviso de código alterado em disco: espera 60s sem novas mudanças (para não avisar a cada salvamento) e avisa uma vez.
let codeNoteTimer = null, codeNoted = '';
const self = createSelf({
  root: __dirname, dataDir: CFG.dataDir, tz: CFG.tz, log, enabled: CFG.selfAware,
  onChange: (_changed, drift) => {
    clearTimeout(codeNoteTimer);
    if (!drift.length) { codeNoted = ''; return; }
    codeNoteTimer = setTimeout(() => {
      const key = drift.join(',');
      if (key === codeNoted || !client.isReady()) return;
      codeNoted = key;
      sendOwner(`🛠️ Meu código mudou em disco (${drift.join(', ')}), mas ainda estou rodando a versão antiga. Use /reiniciar quando quiser aplicar.\n-# aviso automático`)
        .catch(e => log('[self] não consegui avisar da mudança:', e.message));
    }, 60000);
    codeNoteTimer.unref();
  }
});
const backup = createBackup({ dataDir: CFG.dataDir, tz: CFG.tz, keep: num(process.env.BACKUP_KEEP, 7), log });
const NO_PINGS ={ parse: [], repliedUser: false };
const EPHEMERAL = 64;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------ gateway
// Só lê message.content. Campos como reasoning_content/reasoning são ignorados de propósito.
async function askGateway(messages, { model = CFG.model, signal } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal && signal.aborted) throw Object.assign(new Error('cancelado'), { name: 'AbortError' });
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), CFG.timeoutMs);
    try {
      const res = await fetch(`${CFG.base}/chat/completions`, {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${CFG.key}` },
        body: JSON.stringify({ model, messages, stream: false, max_tokens: CFG.maxTokens })
      });
      if (res.status === 429 || res.status === 503) {
        lastErr = new Error(`gateway ocupado (HTTP ${res.status})`);
        await sleep(Math.min(15, Number(res.headers.get('retry-after')) || 3 * (attempt + 1)) * 1000);
        continue;
      }
      const body = await res.text();
      let data = null; try { data = JSON.parse(body); } catch { /* não-JSON */ }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(data && data.error && (data.error.message || data.error)) || body.slice(0, 200)}`);
      let out = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (Array.isArray(out)) out = out.map(p => (typeof p === 'string' ? p : p && p.type === 'text' ? p.text : '')).join('');
      out = String(out || '').trim();
      if (!out) throw new Error('o modelo devolveu uma resposta vazia');
      return out;
    } catch (e) {
      if (signal && signal.aborted) throw e;                      // cancelado por quem chamou: sem tentar de novo
      lastErr = e.name === 'AbortError' ? new Error('tempo esgotado esperando o gateway') : e;
      if (attempt < 2 && /fetch failed|ECONN|ENOTFOUND|socket/i.test(String(e.message))) { await sleep(2000); continue; }
      break;
    } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); }
  }
  throw lastErr || new Error('falha desconhecida');
}

// ------------------------------------------------------------ conversa
const queues = new Map();
function enqueue(id, fn) {
  const next = (queues.get(id) || Promise.resolve()).catch(() => {}).then(fn);
  queues.set(id, next);
  next.finally(() => { if (queues.get(id) === next) queues.delete(id); }).catch(() => {});
  return next;
}
const footnote = notes => (notes.length ? `\n-# ${notes.join(' · ')}` : '');
function cleanText(m) { return m.content.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim(); }
const chat = createChat({
  mem, ask: askGateway, scrub, footnote, log, tz: CFG.tz, dataDir: CFG.dataDir, noPings: NO_PINGS,
  buildSystem: (q, ids) => mem.buildSystem(CFG.system, q, ids) + self.context(q),
  cleanText: m => cleanText(m)
});

async function converse(ch, userText, { model } = {}) {
  return enqueue(ch, async () => {
    const { messages: win, ids } = mem.windowFor(ch);
    const system = mem.buildSystem(CFG.system, userText, ids) + self.context(userText);
    mem.logMsg(ch, 'user', clip(userText, 6000));          // a mensagem é guardada mesmo se o gateway falhar
    const raw = await askGateway([{ role: 'system', content: system }, ...win, { role: 'user', content: userText }], { model });
    const { text, notes } = mem.processReply(raw);
    if (!text) throw new Error('a resposta ficou vazia depois de filtrar o raciocínio, tente de novo');
    mem.logMsg(ch, 'assistant', text);
    return chat.flatten(text) + footnote(notes);
  });
}

async function readAttachments(msg) {
  let out = '';
  for (const a of msg.attachments.values()) {
    const name = a.name || 'arquivo', ct = a.contentType || '';
    const textual = /^text\//.test(ct) || /json|xml|yaml|javascript/.test(ct) || /\.(txt|md|csv|json|log|js|ts|py|html|css|xml|ya?ml|ini|sh)$/i.test(name);
    if (!textual || a.size > 300000) { out += `\n\n[Anexo não lido: ${name} (${ct || 'tipo desconhecido'})]`; continue; }
    try {
      const r = await fetch(a.url, { signal: AbortSignal.timeout(15000) });
      out += `\n\n[Anexo: ${name}]\n${(await r.text()).slice(0, 20000)}`;
    } catch { out += `\n\n[Anexo não lido: ${name}]`; }
  }
  return out;
}

// ------------------------------------------------------------ cliente
const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages, GatewayIntentBits.DirectMessageTyping];
if (CFG.servers) intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageTyping);
if (CFG.servers && CFG.memberLog) intents.push(GatewayIntentBits.GuildMembers);
if (CFG.watch) intents.push(GatewayIntentBits.GuildPresences);
const client = new Client({ intents, partials: [Partials.Channel, Partials.Message], allowedMentions: NO_PINGS });

// Moderação / gerenciamento de servidor (mod.js). A IA que escreve motivos usa o MESMO gateway/modelo deste bot (askGateway).
// register:false = os comandos entram no registro único lá embaixo (senão o put() deste arquivo os apagaria).
const vault = createVault(process.env.MASTER_KEY);
const store = createStore({ dir: CFG.dataDir, vault, log });
const privateStore = CFG.privateSqlEnabled ? createPrivateStore({
  url: CFG.privateDatabaseUrl, ownerId: CFG.owner, allowedUserIds: CFG.privateSqlAllowedUsers, log
}) : null;
let privateSqlReady = false;
const mod = createMod({ store, vault, ask: askGateway, log, ownerIds: [CFG.owner], dataDir: CFG.dataDir, register: false, memberLog: CFG.servers && CFG.memberLog,
  aiModel: (process.env.LUCITA_MOD_MODEL || '').trim() });   // LUCITA_MOD_MODEL: modelo simples só para motivos de moderação (opcional)
mod.attach(client);
// Assistente dos OUTROS servidores/membros: usa a IA e o banco de cada servidor (nunca os seus); você segue no fluxo pessoal abaixo.
const assistant = createAssistant({ store, vault, log, ownerId: CFG.owner });
assistant.attach(client);
const onboarding = createOnboarding({ store, mod, log });
onboarding.attach(client);

let dmCache = null;
async function getDM() {
  if (dmCache) return dmCache;
  dmCache = await (await client.users.fetch(CFG.owner)).createDM();
  if (mem.state.dm !== dmCache.id) { mem.state.dm = dmCache.id; mem.saveState(); }
  return dmCache;
}
async function sendOwner(text, { paced = false } = {}) {
  try {
    const dm = await getDM();
    const parts = chat.splitBubbles(text);
    for (let i = 0; i < parts.length; i++) {
      if (paced && i) { await dm.sendTyping().catch(() => {}); await sleep(Math.min(3000, 450 + parts[i].length * 25)); }
      for (const c of splitMessage(parts[i])) await dm.send({ content: c, allowedMentions: NO_PINGS });
    }
    mem.logMsg(dm.id, 'assistant', text.replace(/\n-# .*$/s, ''));
  } catch (e) { dmCache = null; throw e; }
}

client.on('messageCreate', async msg => {
  try {
    if (msg.author.bot || !client.user || msg.author.id !== CFG.owner) return;   // privado: só o dono
    lastOwnerMsgAt = Date.now();
    const isDM = msg.channel.type === ChannelType.DM;
    if (!isDM) {
      if (!CFG.servers) return;
      let replied = false;
      if (msg.reference && msg.reference.messageId) {
        const ref = await msg.channel.messages.fetch(msg.reference.messageId).catch(() => null);
        replied = !!ref && ref.author.id === client.user.id;
      }
      if (!msg.mentions.users.has(client.user.id) && !replied) return;
    }
    const text = cleanText(msg);
    const extra = await readAttachments(msg);
    if (!(text + extra).trim()) return;
    const prefix = isDM ? '' : `${msg.member ? msg.member.displayName : msg.author.username}: `;
    await chat.onMessage(msg, { text, extra, prefix });     // agrupa, espera, responde (chat.js)
  } catch (e) {
    log('[msg] erro:', e.message);
  }
});

client.on('messageUpdate', (_old, cur) => { if (cur) chat.onEdit(cur).catch(e => log('[msg] erro ao editar:', e.message)); });
client.on('messageDelete', m => { try { chat.onDelete(m); } catch (e) { log('[msg] erro ao apagar:', e.message); } });
client.on('typingStart', t => { if (t.user && t.user.id === CFG.owner && t.channel) chat.onTyping(t.channel.id); });

// ------------------------------------------------------------ presença / lembretes
// Volta = offline -> qualquer status, ou ausente -> online/não incomodar.
// O tempo fora é medido desde a última vez que você esteve ativo de verdade (online/não incomodar por mais que ONLINE_SETTLE_SEC),
// então abre-e-fecha rápido do app não zera a contagem nem gera saudação repetida.
let ownerStatus = 'offline';
let statusSince = Date.now();
let awaySince = mem.state.awaySince || Date.now();
let lastOwnerMsgAt = 0, settleTimer = null;
const STATUS_PT = { online: 'online', idle: 'ausente', dnd: 'não incomodar', offline: 'offline' };

function fmtGap(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} minuto${m === 1 ? '' : 's'}`;
  const h = Math.round(ms / 3600000);
  if (h < 48) return `${h} hora${h === 1 ? '' : 's'}`;
  return `${Math.round(ms / 86400000)} dias`;
}

async function generateGreeting(pend, gap, status) {
  const todo = pend.length
    ? `Recados pendentes (entregue todos, com fidelidade):\n${pend.map(r => `- ${r.text}`).join('\n')}`
    : 'Não há recados pendentes.';
  const system = mem.buildSystem(CFG.system, '') + self.context('') + '\n\n' + chat.styleBlock();
  const raw = await askGateway([
    { role: 'system', content: system },
    { role: 'user', content: `[evento automático, não é uma mensagem do dono] O dono voltou: ficou fora cerca de ${fmtGap(gap)} e agora está com status "${STATUS_PT[status] || status}". ` +
      'Escreva uma mensagem curta e natural (1 a 3 frases) de boas-vindas ajustada a esse tempo: poucos minutos, algo leve; horas, pergunte como foi; dias, mostre que sentiu falta sem exagerar. ' +
      (status === 'dnd' ? 'Como o status é "não incomodar", seja bem breve e discreta. ' : '') +
      'Mencione brevemente lembretes próximos da agenda, se houver. Não invente fatos.\n' + todo }
  ]);
  const { text, notes } = mem.processReply(raw);
  return text ? text + footnote(notes) : '';
}

let onlineBusy = false;
async function onOwnerOnline(gap, status) {
  if (onlineBusy) return;
  onlineBusy = true;
  try {
    const now = Date.now();
    const pend = mem.pendingOnline();
    const chatting = now - lastOwnerMsgAt < CFG.awayMs;           // já está conversando comigo: não precisa de boas-vindas
    const greetDue = CFG.greeting && gap >= CFG.awayMs && !chatting && now - (mem.state.lastGreet || 0) > CFG.greetCooldownMin * 60000;
    if (!pend.length && !greetDue) { log(`[online] voltou (${STATUS_PT[status]}) após ${fmtGap(gap)}: nada a enviar`); return; }
    let text = '', greeted = false;
    if (greetDue) {
      try { text = await generateGreeting(pend, gap, status); greeted = !!text; } catch (e) { log('[online] saudação falhou:', e.message); }
    }
    if (!text && pend.length) text = '📬 **Recados para você:**\n' + pend.map(r => `• ${r.text}`).join('\n');
    if (!text) return;
    await sendOwner(text, { paced: greeted });
    pend.forEach(r => mem.markDone(r.id));
    if (greeted) { mem.state.lastGreet = now; mem.saveState(); }
    log(`[online] mensagem enviada (${STATUS_PT[status]}, fora ${fmtGap(gap)}, ${pend.length} recado(s)${greeted ? ' + saudação' : ''})`);
  } finally { onlineBusy = false; }
}

function setOwnerStatus(next) {
  const prev = ownerStatus, now = Date.now();
  if (next === prev) return;
  const wasActive = prev === 'online' || prev === 'dnd';
  if (wasActive && (next === 'idle' || next === 'offline') && now - statusSince >= CFG.settleMs) awaySince = now;   // saiu de verdade
  ownerStatus = next; statusSince = now;
  mem.state.awaySince = awaySince; mem.saveState();
  if (next === 'offline') { clearTimeout(settleTimer); settleTimer = null; return; }   // foi embora antes de assentar
  const returned = prev === 'offline' || (prev === 'idle' && next !== 'idle');
  if (!returned || settleTimer) return;
  settleTimer = setTimeout(() => {
    settleTimer = null;
    if (ownerStatus === 'offline') return;
    const t = Date.now(), gap = t - awaySince;
    awaySince = t; mem.state.awaySince = t; mem.saveState();
    onOwnerOnline(gap, ownerStatus).catch(e => log('[online] erro:', e.message));
  }, CFG.settleMs);
}

client.on('presenceUpdate', (_old, cur) => {
  if (!cur || cur.userId !== CFG.owner) return;
  setOwnerStatus(cur.status || 'offline');
});

let ticking = false;
async function tick() {
  if (ticking || !client.isReady()) return;
  ticking = true;
  try {
    for (const r of mem.dueReminders()) {
      try {
        const late = Date.now() - r.due > 5 * 60000;
        await sendOwner(`⏰ **Lembrete:** ${r.text}${late ? `\n-# era para ${fmtLocal(r.due, CFG.tz)}` : ''}`);
        mem.markDone(r.id);
      } catch (e) { log(`[lembrete] falha ao enviar #${r.id}:`, e.message); break; }
    }
  } finally { ticking = false; }
}

// ------------------------------------------------------------ slash commands
const personalCommands = [
  new SlashCommandBuilder().setName('memoria').setDescription('Sua memória de longo prazo')
    .addSubcommand(s => s.setName('listar').setDescription('Lista os fatos guardados'))
    .addSubcommand(s => s.setName('buscar').setDescription('Busca em fatos e conversas antigas')
      .addStringOption(o => o.setName('texto').setDescription('O que procurar').setRequired(true)))
    .addSubcommand(s => s.setName('adicionar').setDescription('Guarda um fato manualmente')
      .addStringOption(o => o.setName('texto').setDescription('O fato').setRequired(true).setMaxLength(500)))
    .addSubcommand(s => s.setName('esquecer').setDescription('Apaga um fato pelo número')
      .addIntegerOption(o => o.setName('id').setDescription('Número do fato').setRequired(true))),
  new SlashCommandBuilder().setName('lembretes').setDescription('Lembretes e recados pendentes')
    .addSubcommand(s => s.setName('listar').setDescription('Mostra o que está pendente'))
    .addSubcommand(s => s.setName('cancelar').setDescription('Cancela pelo número')
      .addIntegerOption(o => o.setName('id').setDescription('Número').setRequired(true))),
  new SlashCommandBuilder().setName('limpar').setDescription('Começa um assunto novo (a memória permanente continua)'),
  new SlashCommandBuilder().setName('pesquisar').setDescription('Responde pesquisando na web (Adaptive Research)')
    .addStringOption(o => o.setName('pergunta').setDescription('O que pesquisar').setRequired(true).setMaxLength(1500)),
  new SlashCommandBuilder().setName('modelo').setDescription('Mostra ou troca o modelo')
    .addStringOption(o => o.setName('novo').setDescription('Novo nome de modelo')),
  new SlashCommandBuilder().setName('status').setDescription('Gateway, memória e presença'),
  new SlashCommandBuilder().setName('reiniciar').setDescription('Reinicia o bot para aplicar mudanças no código'),
  new SlashCommandBuilder().setName('ajuda').setDescription('Lista o que eu sei fazer'),
  new SlashCommandBuilder().setName('perfil').setDescription('O que aprendi sobre como você escreve'),
  new SlashCommandBuilder().setName('sql').setDescription('Armazenamento SQL privado')
    .addSubcommand(s => s.setName('status').setDescription('Verifica o armazenamento privado e sua autorização'))
]; 
const commands = buildCommandRegistry({
  personal: personalCommands.map(c => c.toJSON()),
  moderation: mod.commandsJSON(),
  assistant: assistant.commandsJSON()
}, log);

async function replyLong(i, text) {
  const chunks = splitMessage(text || '(vazio)');
  await i.editReply({ content: chunks[0], allowedMentions: NO_PINGS });
  for (const c of chunks.slice(1)) await i.followUp({ content: c, allowedMentions: NO_PINGS });
}

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand()) return;
  if (mod.owns(i.commandName) || assistant.owns(i.commandName)) return;   // moderação e assistente dos servidores têm seus próprios handlers
  if (i.commandName === 'sql') {
    if (!privateStore || !privateSqlReady || !privateStore.isAuthorized(i.user.id)) {
      return void i.reply({ content: '🔒 O armazenamento SQL privado está desativado ou você não está na lista de pessoas autorizadas.', flags: EPHEMERAL }).catch(() => {});
    }
  } else if (i.user.id !== CFG.owner) {
    return void i.reply({ content: 'Este é um assistente pessoal privado.', flags: EPHEMERAL }).catch(() => {});
  }
  try {
    await i.deferReply();
    const ch = i.channelId, cmd = i.commandName;
    const sub = i.options.getSubcommand(false);
    if (cmd === 'sql') {
      if (sub !== 'status' || !privateStore || !privateSqlReady) return void await i.editReply('Armazenamento SQL privado indisponível; a memória está usando o modo local.');
      const status = await privateStore.status(i.user.id);
      return void await i.editReply('🗄️ PostgreSQL privado conectado. Seu usuário está autorizado. Os dados da assistência pessoal permanecem isolados do armazenamento dos servidores.');
    }

    if (cmd === 'perfil') return void await replyLong(i, chat.profileText());
    if (cmd === 'ajuda') {
      return void await replyLong(i, '**O que eu sei fazer:**\n' + commands.map(c => {
        const subs = (c.options || []).filter(o => o.type === 1).map(o => o.name);
        return `/${c.name}${subs.length ? ` (${subs.join(' · ')})` : ''} — ${c.description}`;
      }).join('\n') + '\n\nFora os comandos, é só conversar comigo por aqui.');
    }
    if (cmd === 'reiniciar') {
      // o start.sh religa o bot sozinho depois de qualquer saída; chamar ./start.sh restart mataria a própria sessão do tmux
      if (!process.env.TMUX) return void await i.editReply('⚠️ Não estou rodando pelo ./start.sh (tmux), então não voltaria sozinha. Reinicie manualmente.');
      mem.state.restartedAt = Date.now(); mem.saveState();
      await i.editReply('🔄 Reiniciando… volto em alguns segundos.');
      setTimeout(() => {
        shutdown('RESTART').catch(e => { log('[restart] falha no encerramento:', e.message); process.exit(1); });
      }, 800);
      return;
    }
    if (cmd === 'limpar') { mem.clearContext(ch); chat.reset(ch); return void await i.editReply('🧹 Assunto novo. A memória permanente continua guardada.'); }
    if (cmd === 'modelo') {
      const novo = i.options.getString('novo');
      if (novo) CFG.model = novo.trim();
      return void await i.editReply(novo ? `✅ Modelo agora: \`${CFG.model}\` (volta ao padrão se o bot reiniciar)` : `Modelo atual: \`${CFG.model}\``);
    }
    if (cmd === 'status') {
      const t0 = Date.now();
      const r = await fetch(`${CFG.base.replace(/\/v1$/, '')}/healthz`, { signal: AbortSignal.timeout(8000) }).catch(e => ({ ok: false, status: e.message }));
      const c = mem.counts();
      return void await i.editReply(`${r.ok ? `🟢 Gateway online (${Date.now() - t0}ms)` : `🔴 Gateway não respondeu (${r.status})`}\n` +
        `Modelo: \`${CFG.model}\` • ${c.messages} mensagens e ${c.facts} fatos guardados • ${c.pending} pendente(s)\n` +
        `Você: ${ownerStatus} • vigia de presença: ${CFG.watch ? 'ligado' : 'desligado'}\n` +
        `Autoconhecimento: ${self.brief()}\nBackup da memória: ${backup.brief()}\nConversa: ${chat.brief()}`);
    }
    if (cmd === 'pesquisar') return void await replyLong(i, await converse(ch, i.options.getString('pergunta', true), { model: `${CFG.model}:research` }));

    if (cmd === 'memoria') {
      if (sub === 'listar') {
        const f = mem.listFacts();
        return void await replyLong(i, f.length ? '**Fatos guardados:**\n' + f.map(x => `#${x.id} · ${x.text}`).join('\n') : 'Ainda não guardei nenhum fato.');
      }
      if (sub === 'buscar') {
        const r = mem.searchAll(i.options.getString('texto', true));
        const out = [];
        if (r.facts.length) out.push('**Fatos:**\n' + r.facts.map(x => `#${x.id} · ${x.text}`).join('\n'));
        if (r.msgs.length) out.push('**Conversas:**\n' + r.msgs.map(m => `[${fmtLocal(m.t, CFG.tz, true)}] ${m.role === 'user' ? 'Você' : 'Eu'}: ${clip(m.text, 300).replace(/\n+/g, ' ')}`).join('\n'));
        return void await replyLong(i, out.join('\n\n') || 'Não achei nada sobre isso.');
      }
      if (sub === 'adicionar') { const f = mem.addFact(i.options.getString('texto', true)); return void await i.editReply(f ? `🧠 Guardado (#${f.id}).` : 'Isso já estava na memória.'); }
      if (sub === 'esquecer') return void await i.editReply(mem.delFact(i.options.getInteger('id', true)) ? '🗑️ Esquecido.' : 'Não achei esse número.');
    }
    if (cmd === 'lembretes') {
      if (sub === 'listar') {
        const p = mem.pending();
        return void await replyLong(i, p.length ? p.map(r => `#${r.id} · ${r.kind === 'time' ? `⏰ ${fmtLocal(r.due, CFG.tz)}` : '📬 ao ficar online'} · ${r.text}`).join('\n') : 'Nada pendente.');
      }
      if (sub === 'cancelar') return void await i.editReply(mem.cancelRem(i.options.getInteger('id', true)) ? '✅ Cancelado.' : 'Não achei esse número pendente.');
    }
  } catch (e) {
    log('[slash] erro:', e.message);
    const content = `⚠️ ${clip(e.message, 300)}`;
    (i.deferred || i.replied ? i.editReply(content) : i.reply({ content, flags: EPHEMERAL })).catch(() => {});
  }
});

// ------------------------------------------------------------ ciclo de vida
let started = false;
async function onReady() {
  if (started) return; started = true;
  self.start();   // começa a ler o próprio código e a vigiar mudanças em disco
  backup.start(); // backup diário da memória
  if (mem.state.restartedAt) {
    const recent = Date.now() - mem.state.restartedAt < 5 * 60000;
    delete mem.state.restartedAt; mem.saveState();
    if (recent) sendOwner('✅ Voltei! Reiniciei e já estou rodando o código atual.').catch(e => log('[aviso] não consegui avisar que voltei:', e.message));
  }
  log(`[ok] logado como ${client.user.tag} • modelo ${CFG.model} • ${CFG.base}`);
  const c = mem.counts();
  log(`[ok] memória: ${c.messages} mensagens, ${c.facts} fatos, ${c.pending} pendente(s)`);
  try {
    await new REST({ version: '10' }).setToken(CFG.token).put(Routes.applicationCommands(client.user.id), { body: commands });
    log('[ok] slash commands registrados');
  } catch (e) { log('[aviso] falha ao registrar slash commands:', e.message); }
  for (const g of client.guilds.cache.values()) {
    const p = g.presences && g.presences.cache.get(CFG.owner);
    if (p) { ownerStatus = p.status; statusSince = Date.now(); break; }
  }
  if (process.env.LUCITA_FALLBACK) {
    sendOwner('⚠️ **Presence Intent desligado** no portal do Discord: não consigo ver quando você fica online (recados e saudação ficam parados). ' +
      'Para ligar: Developer Portal > seu app > Bot > Privileged Gateway Intents > Presence Intent, e reinicie o bot. ' +
      'Para não ver mais este aviso, coloque ONLINE_WATCH=0 no .env.').catch(e => log('[aviso] não consegui avisar na DM:', e.message));
  }
  if (CFG.watch && !client.guilds.cache.size) log('[aviso] o bot não está em nenhum servidor: sem servidor em comum não há como ver quando você fica online');
  if (CFG.privateSqlEnabled && !privateSqlReady) {
    sendOwner('⚠️ O PostgreSQL privado está configurado, mas não foi ativado. Estou usando a memória local nesta sessão. Confira os logs [private-sql] e, se houver divergência, preserve os dois arquivos de backup antes de qualquer recuperação.')
      .catch(e => log('[aviso] não consegui avisar sobre o PostgreSQL privado:', e.message));
  }
  fetch(`${CFG.base}/models`, { headers: { authorization: `Bearer ${CFG.key}` }, signal: AbortSignal.timeout(10000) })
    .then(r => log(r.ok ? '[ok] gateway respondeu' : `[aviso] gateway respondeu HTTP ${r.status} (chave certa?)`))
    .catch(e => log('[aviso] gateway inacessível agora:', e.message));
  setInterval(() => tick().catch(e => log('[tick] erro:', e.message)), 30000);
  tick().catch(() => {});
}
client.once('clientReady', onReady);
client.once('ready', onReady);

client.on('error', e => log('[client] erro:', e.message));
client.on('shardError', e => log('[shard] erro:', e.message));
process.on('unhandledRejection', e => log('[unhandledRejection]', e && e.message ? e.message : e));
process.on('uncaughtException', e => {
  log('[uncaughtException]', e.stack || e.message);
  shutdown('UNCAUGHT_EXCEPTION', 1).catch(err => { log('[shutdown] erro fatal:', err.message); process.exit(1); });
});
let fallbackChild = null;
let shutdownPromise = null;
function shutdown(sig, exitCode = 0) {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    log(`[${sig}] encerrando`);
    if (fallbackChild) fallbackChild.kill(/^SIG/.test(sig) ? sig : 'SIGTERM');
    client.destroy();
    try { if (mem && typeof mem.flushPersistence === 'function') await mem.flushPersistence(); }
    catch (e) { log('[shutdown] falha ao sincronizar memória privada:', e.message); }
    try { if (privateStore) await privateStore.close(); }
    catch (e) { log('[shutdown] falha ao fechar PostgreSQL privado:', e.message); }
    try { if (store && typeof store.close === 'function') await store.close(); }
    catch (e) { log('[shutdown] falha ao fechar armazenamento multi-servidor:', e.message); }
    process.exit(exitCode);
  })();
  return shutdownPromise;
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {
  shutdown(sig).catch(e => { log('[shutdown] erro:', e.message); process.exit(1); });
});

async function loginBot() {
  if (privateStore) {
    try {
      const source = await mem.usePersistence(privateStore, CFG.owner);
      log('[private-sql] memória pessoal ativa em PostgreSQL (' + source + ')');
      privateSqlReady = true;
    } catch (e) {
      log('[private-sql] armazenamento privado indisponível; a assistência continuará no modo local:', e.message);
      await privateStore.close().catch(() => {});
    }
  }
  return client.login(CFG.token);
}

loginBot().catch(async e => {
  const msg = String((e && e.message) || e);
  if (/disallowed intents/i.test(msg)) {
    if (CFG.watch) {
      log('[aviso] O Discord recusou um privileged intent. Tentando subir sem o Presence Intent; se o erro persistir, confira também Message Content Intent e Server Members Intent.');
      log('[aviso] Para ligar: discord.com/developers/applications > seu app > Bot > Privileged Gateway Intents > Presence Intent.');
      client.destroy();
      try { if (privateStore) await privateStore.close(); } catch (closeError) { log('[private-sql] falha ao fechar antes do fallback:', closeError.message); }
      try { if (store) await store.close(); } catch (closeError) { log('[storage] falha ao fechar antes do fallback:', closeError.message); }
      fallbackChild = require('child_process').spawn(process.execPath, [__filename], {
        stdio: 'inherit', env: { ...process.env, ONLINE_WATCH: '0', LUCITA_FALLBACK: '1' }
      });
      fallbackChild.on('exit', code => process.exit(code == null ? 1 : code));
      return;
    }
    log('[erro] Intent privilegiado não permitido pelo Discord. Com SERVER_MODE=true, confira Message Content Intent; com MEMBER_LOG=true, confira também Server Members Intent. Desative apenas os recursos que não pretende usar.');
    process.exit(78);   // 78 = erro de configuração: o start.sh não reinicia
  }
  if (/token/i.test(msg)) { log('[erro] DISCORD_TOKEN inválido. Gere um novo em Bot > Reset Token.'); process.exit(78); }
  log('[erro] login falhou:', msg);
  process.exit(1);
});
