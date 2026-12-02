'use strict';
/* Smoke test: carrega os módulos reais e renderiza as páginas do painel /config
 * com um mock mínimo de guild + store, sem conectar ao Discord. */
const assert = require('assert');

const { createMod } = require('../src/moderation/mod');
const { createAssistant } = require('../src/assistant/assistant');
const { createOnboarding } = require('../src/configuration/onboarding');
const { PermissionFlagsBits: PF } = require('discord.js');

// ---- mock de store (interface usada pelo painel)
const guilds = new Map();
const events = [];
const mockStore = {
  kind: 'local',
  async init() {},
  async getGuild(id) { return guilds.get(id) || null; },
  async upsertGuild(id, patch = {}) {
    const cur = guilds.get(id) || { id, owner_id: '1', reply_mode: false, log_messages: true, log_channel: null, retention_days: 90, mod_ai: false, mod_ai_quota: 0, settings: {}, created_at: Date.now() };
    const next = { ...cur, ...patch, settings: { ...(cur.settings || {}), ...(patch.settings || {}) } };
    guilds.set(id, next);
    return next;
  },
  async listStaff() { return []; },
  async setStaff() {},
  async delStaff() { return false; },
  async logEvent(e) { events.push(e); },
  async listGuilds() { return [...guilds.values()]; },
  async purgeOld() { return 0; },
  async getProvider() { return null; },
  async getGuildDb() { return null; }
};

// ---- mock de guild (só o que o painel usa)
function mockGuild(id, name, ownerId) {
  return {
    id, name, ownerId,
    members: {
      me: null,
      cache: new Map(),
      fetchMe: async () => null,
      fetch: async () => null
    },
    roles: { cache: new Map() },
    channels: { cache: new Map() }
  };
}

(async () => {
  const mod = createMod({ store: mockStore, register: false, ownerIds: ['42'], log: () => {} });
  const assistant = createAssistant({ store: mockStore, log: () => {} });
  const onboarding = createOnboarding({ store: mockStore, mod, log: () => {} });

  // 1. definições de comandos: sem /setup, /ia, /banco, /sql; com /config e /privacidade
  const names = mod.definitions().map(c => c.name).concat(assistant.commandsJSON().map(c => c.name));
  console.log('comandos registrados:', names.join(', '));
  for (const gone of ['setup', 'ia', 'banco', 'sql']) assert(!names.includes(gone), 'comando removido ainda presente: ' + gone);
  assert(names.includes('config') && names.includes('privacidade'), 'faltou config/privacidade');

  // permissões padrão do Discord alinhadas
  const defs = Object.fromEntries(mod.definitions().map(c => [c.name, c]));
  assert(String(defs.ban.toJSON().default_member_permissions) === String(PF.BanMembers), 'ban deveria exigir BanMembers');
  assert(String(defs.kick.toJSON().default_member_permissions) === String(PF.KickMembers), 'kick deveria exigir KickMembers');
  assert(String(defs.purge.toJSON().default_member_permissions) === String(PF.ManageMessages), 'purge deveria exigir ManageMessages');
  assert(String(defs.timeout.toJSON().default_member_permissions) === String(PF.ModerateMembers), 'timeout deveria exigir ModerateMembers');
  assert(String(defs.config.toJSON().default_member_permissions) === String(PF.ManageGuild), 'config deveria exigir ManageGuild');

  // 2. painel home sem personalização
  const g = mockGuild('900000000000000001', 'Servidor Teste', '100000000000000001');
  let payload = await mod.configPayload(g, '42');
  let embedData = payload.embeds[0].toJSON();
  assert(embedData.title.includes('Lucita'), 'título home deveria ter nome padrão: ' + embedData.title);
  assert(embedData.title.includes('Servidor Teste'), 'título home deveria ter nome da guild');
  const flat = JSON.stringify(payload.components.map(r => r.toJSON()));
  assert(flat.includes('page:customization'), 'home deveria ter botão Personalização');

  // 3. página de personalização vazia
  payload = await mod.configPayload(g, '42', 'customization');
  embedData = payload.embeds[0].toJSON();
  assert(embedData.title.includes('Personalização'), 'página de personalização deveria existir');
  const buttons = JSON.stringify(payload.components.map(r => r.toJSON()));
  assert(buttons.includes('customization-open'), 'deveria ter botão de editar identidade');
  assert(buttons.includes('customization-reset'), 'deveria ter botão de reset');
  console.log('página Personalização OK (campos:', embedData.fields.map(f => f.name).join(' | '), ')');

  // 4. simula personalização salva no store e re-renderiza
  await mockStore.upsertGuild(g.id, { settings: { customization: { nickname: 'Aurora', description: 'Assistente técnica do servidor, direta e simpática.', avatarUrl: 'https://cdn.exemplo.com/aurora.png' } } });
  payload = await mod.configPayload(g, '42', 'customization');
  embedData = payload.embeds[0].toJSON();
  const byField = Object.fromEntries(embedData.fields.map(f => [f.name, f.value]));
  assert(byField['Nome local'] === 'Aurora', 'nome local não apareceu');
  assert(byField['Descrição local'].includes('Assistente técnica'), 'descrição não apareceu');
  assert(embedData.thumbnail && embedData.thumbnail.url.includes('aurora.png'), 'thumbnail da foto não apareceu');

  // home com identidade
  payload = await mod.configPayload(g, '42', 'home');
  embedData = payload.embeds[0].toJSON();
  assert(embedData.title.startsWith('Aurora'), 'título home deveria usar nome local: ' + embedData.title);
  assert(embedData.author && embedData.author.icon_url.includes('aurora.png'), 'autor com foto local não apareceu');

  // 5. onboarding carrega e expõe o handler
  assert(typeof onboarding.handleInteraction === 'function', 'onboarding sem handleInteraction');
  console.log('onboarding carrega OK');

  console.log('\n=== SMOKE TEST CONCLUÍDO SEM ERROS ===');
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
