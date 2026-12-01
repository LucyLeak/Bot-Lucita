'use strict';

const {
  Events, AuditLogEvent, PermissionFlagsBits: PF,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType
} = require('discord.js');

const EPH = 64;
const NO_PINGS = { parse: [], repliedUser: false };
const PREFIX = 'lucita:onboarding';

function createOnboarding({ store, mod, log = () => {} }) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  async function memberCanConfigure(guild, userId) {
    if (guild.ownerId === userId) return true;
    const member = await guild.members.fetch(userId).catch(() => null);
    return !!member && (member.permissions.has(PF.Administrator) || member.permissions.has(PF.ManageGuild));
  }

  async function manageableGuilds(client, userId) {
    const found = [];
    for (const guild of client.guilds.cache.values()) {
      if (await memberCanConfigure(guild, userId)) found.push(guild);
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function findInviter(guild, client) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 10 });
        const entry = [...logs.entries.values()]
          .filter(x => x.target && x.target.id === client.user.id && x.executor)
          .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
          .find(x => Date.now() - x.createdTimestamp < 10 * 60 * 1000);
        if (entry && entry.executor) return entry.executor;
      } catch (e) {
        log('[onboarding] não consegui consultar Audit Log de ' + guild.id + ': ' + e.message);
        return null;
      }
      if (attempt < 2) await sleep(1200);
    }
    return null;
  }

  async function setupChannel(guild) {
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me) return null;
    const candidates = [];
    if (guild.systemChannel) candidates.push(guild.systemChannel);
    for (const ch of guild.channels.cache.values()) {
      if ((ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) && !candidates.includes(ch)) candidates.push(ch);
    }
    for (const ch of candidates) {
      if (!ch.isTextBased() || typeof ch.send !== 'function') continue;
      const perms = ch.permissionsFor(me);
      if (perms && perms.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks])) return ch;
    }
    return null;
  }

  async function sendPanelToGuild(client, guildId, userId, channelId = null) {
    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw new Error('Não encontrei esse servidor entre os servidores em que estou.');
    if (!await memberCanConfigure(guild, userId)) throw new Error('Você não tem mais permissão para configurar esse servidor.');
    const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : await setupChannel(guild);
    if (channel && (!channel.isTextBased() || typeof channel.send !== 'function')) throw new Error('O canal selecionado não é um canal de texto.');
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const permissions = me && channel ? channel.permissionsFor(me) : null;
    if (channel && (!permissions || !permissions.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks]))) throw new Error('Não tenho permissão para enviar o painel nesse canal.');
    if (!channel) throw new Error('Não encontrei um canal em que eu possa enviar o painel. Verifique minhas permissões de visualizar, enviar mensagens e incorporar links.');
    const panel = await mod.configPayload(guild, userId);
    const message = await channel.send({
      content: 'Painel de configuração da Lucita. Somente o proprietário do servidor ou alguém com Administrador/Gerenciar servidor poderá alterar as opções.',
      ...panel,
      allowedMentions: NO_PINGS
    });
    return { guild, channel, message };
  }

  async function sendChannelPicker(client, guildId, userId) {
    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw new Error('Não encontrei esse servidor.');
    if (!await memberCanConfigure(guild, userId)) throw new Error('Você não tem mais permissão para configurar esse servidor.');
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me) throw new Error('Não consegui verificar minhas permissões no servidor.');
    await guild.channels.fetch().catch(() => {});
    const channels = [...guild.channels.cache.values()].filter(ch => {
      if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) return false;
      const p = ch.permissionsFor(me);
      return p && p.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks]);
    }).slice(0, 25);
    if (!channels.length) throw new Error('Não encontrei canais em que eu possa enviar o painel.');
    const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + ':channel:' + guild.id + ':' + userId)
      .setPlaceholder('Escolha o canal para receber o painel')
      .addOptions(channels.map(ch => ({ label: ('#' + ch.name).slice(0, 100), value: ch.id, description: 'Enviar a configuração neste canal' })));
    const user = await client.users.fetch(userId);
    await user.send({ content: 'Escolha onde a Lucita deve publicar o painel de configuração de **' + guild.name + '**.', components: [new ActionRowBuilder().addComponents(menu)], allowedMentions: NO_PINGS });
  }

  async function notifyInviter(client, guild, inviter) {
    const manageable = await manageableGuilds(client, inviter.id);
    const target = manageable.some(g => g.id === guild.id) ? guild : null;
    const components = [];
    if (target) {
      components.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(PREFIX + ':send:' + guild.id + ':' + inviter.id)
          .setLabel('Escolher canal neste servidor').setStyle(ButtonStyle.Primary)
      ));
    }
    if (manageable.length > 1) {
      const options = manageable.slice(0, 25).map(g => ({ label: g.name.slice(0, 100), value: g.id, description: 'Abrir configuração deste servidor' }));
      components.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(PREFIX + ':choose:' + inviter.id)
          .setPlaceholder('Escolher outro servidor que você administra').addOptions(options)
      ));
    }
    const suffix = manageable.length > 25 ? '\nA lista mostra os primeiros 25 servidores administráveis.' : '';
    await inviter.send({
      content: 'Oi! A Lucita acabou de entrar em **' + guild.name + '**.\n\nNo painel você configura as respostas da assistência, o provedor de IA (URL HTTPS, modelo e chave), o banco opcional do servidor, a equipe de moderação e os registros. Por padrão, as respostas ficam desligadas e a IA só funciona depois que o servidor cadastrar seu próprio provedor. Não existe plano básico/IA. Sem banco próprio, as conversas ficam temporariamente em memória por até 30 minutos.\n\nPrimeiro escolha o servidor e depois o canal em que devo publicar o painel.' + suffix,
      components,
      allowedMentions: NO_PINGS
    });
    return manageable.length;
  }

  async function fallbackInGuild(guild, reason) {
    const channel = await setupChannel(guild);
    if (!channel) {
      log('[onboarding] sem canal para fallback em ' + guild.id + ' (' + reason + ')');
      return false;
    }
    await channel.send({
      content: 'Olá! A Lucita foi adicionada a este servidor. Não consegui enviar a configuração por mensagem privada. Um administrador pode iniciar o painel usando **/config**. A configuração exige Administrador ou Gerenciar servidor.',
      allowedMentions: NO_PINGS
    });
    return true;
  }

  async function onGuildCreate(client, guild) {
    let current = await store.getGuild(guild.id);
    if (current && current.settings && current.settings.onboarding && current.settings.onboarding.attemptedAt) return;
    current = current || await store.upsertGuild(guild.id, { owner_id: guild.ownerId });
    const settings = { ...(current.settings || {}), onboarding: { attemptedAt: Date.now(), status: 'started' } };
    await store.upsertGuild(guild.id, { owner_id: guild.ownerId, settings });

    const inviter = await findInviter(guild, client);
    if (!inviter || !await memberCanConfigure(guild, inviter.id)) {
      const posted = await fallbackInGuild(guild, inviter ? 'inviter-not-admin' : 'audit-log-unavailable');
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          attemptedAt: Date.now(), inviterId: inviter ? inviter.id : null,
          status: posted ? 'fallback-posted' : 'fallback-failed'
        } }
      });
      return;
    }

    try {
      const count = await notifyInviter(client, guild, inviter);
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          attemptedAt: Date.now(), inviterId: inviter.id, status: 'dm-sent', manageableGuilds: count
        } }
      });
      log('[onboarding] DM enviada ao responsável pela entrada de ' + guild.id);
    } catch (e) {
      log('[onboarding] DM falhou para ' + inviter.id + ': ' + e.message);
      let posted = false;
      try { posted = await fallbackInGuild(guild, 'dm-failed'); } catch (fallbackError) {
        log('[onboarding] fallback falhou em ' + guild.id + ': ' + fallbackError.message);
      }
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          attemptedAt: Date.now(), inviterId: inviter.id, status: posted ? 'dm-failed-fallback-posted' : 'dm-failed'
        } }
      });
    }
  }

  async function handleInteraction(i, client) {
    if (!i.customId || !i.customId.startsWith(PREFIX + ':')) return false;
    try {
      const parts = i.customId.split(':');
      const action = parts[2];
      const expectedUser = action === 'choose' ? parts[3] : parts[4];
      if (i.user.id !== expectedUser) {
        await i.reply({ content: 'Este controle pertence à pessoa que adicionou o bot.', flags: EPH });
        return true;
      }
      await i.deferReply({ flags: EPH });
      const guildId = action === 'send' ? parts[3] : action === 'choose' ? (i.isStringSelectMenu() ? i.values[0] : '') : parts[3];
      if (!/^\d{15,25}$/.test(guildId)) throw new Error('Servidor inválido.');
      if (action === 'send' || action === 'choose') {
        await sendChannelPicker(client, guildId, i.user.id);
        await i.editReply({ content: 'Enviei uma seleção de canais na sua DM. Escolha onde publicar o painel.' });
        return true;
      }
      if (action !== 'channel' || !i.isStringSelectMenu()) throw new Error('Ação de onboarding desconhecida.');
      const result = await sendPanelToGuild(client, guildId, i.user.id, i.values[0]);
      const url = 'https://discord.com/channels/' + result.guild.id + '/' + result.channel.id + '/' + result.message.id;
      await i.editReply({ content: 'Painel enviado para **' + result.guild.name + '** em #' + result.channel.name + '. [Abrir painel](' + url + ')' });
    } catch (e) {
      await i.editReply({ content: 'Não consegui enviar o painel: ' + String(e.message || e).slice(0, 250) }).catch(() => {});
    }
    return true;
  }

  function attach(client) {
    const ready0 = Promise.resolve().then(() => store.init && store.init());
    ready0.catch(e => log('[onboarding] armazenamento não iniciou: ' + e.message));
    client.on(Events.GuildCreate, guild => {
      ready0.then(() => onGuildCreate(client, guild)).catch(e => log('[onboarding] guildCreate falhou: ' + e.message));
    });
    client.on(Events.InteractionCreate, i => {
      handleInteraction(i, client).catch(e => log('[onboarding] interação falhou: ' + e.message));
    });
    log('[onboarding] fluxo de entrada de servidores ligado');
  }

  return { attach, handleInteraction };
}

module.exports = { createOnboarding };
