'use strict';

const {
  Events, AuditLogEvent, PermissionFlagsBits: PF,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelType, EmbedBuilder
} = require('discord.js');

const PREFIX = 'lucita:onboarding';
const NO_PINGS = { parse: [], repliedUser: false };
const EPH = 64;

function createOnboarding({ store, mod, log = () => {} }) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const sendingGuilds = new Set();

  async function memberFor(guild, userId) {
    return guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
  }

  async function memberCanConfigure(guild, userId) {
    if (guild.ownerId === userId) return true;
    const member = await memberFor(guild, userId);
    return !!member && (member.permissions.has(PF.Administrator) || member.permissions.has(PF.ManageGuild));
  }

  async function manageableGuilds(client, userId, focusGuildId) {
    const guilds = [...client.guilds.cache.values()];
    // A guild recém-adicionada é verificada via fetch se necessário. Nas demais,
    // use somente cache para não disparar uma consulta REST por servidor na DM.
    const checks = await Promise.all(guilds.map(async guild => {
      if (guild.ownerId === userId) return { guild, allowed: true };
      const cached = guild.members.cache.get(userId);
      if (cached) {
        return { guild, allowed: cached.permissions.has(PF.Administrator) || cached.permissions.has(PF.ManageGuild) };
      }
      if (guild.id === focusGuildId) return { guild, allowed: await memberCanConfigure(guild, userId) };
      return { guild, allowed: false };
    }));
    return checks.filter(x => x.allowed).map(x => x.guild).sort((a, b) => a.name.localeCompare(b.name));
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
    for (const channel of guild.channels.cache.values()) {
      if ((channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement) && !candidates.includes(channel)) candidates.push(channel);
    }
    for (const channel of candidates) {
      if (!channel.isTextBased() || typeof channel.send !== 'function') continue;
      const perms = channel.permissionsFor(me);
      if (perms && perms.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks])) return channel;
    }
    return null;
  }

  async function availableChannels(guild, userId) {
    const [member, me] = await Promise.all([
      memberFor(guild, userId),
      Promise.resolve(guild.members.me || guild.members.fetchMe().catch(() => null))
    ]);
    if (!member) throw new Error('Não consegui confirmar sua participação neste servidor.');
    if (!me) throw new Error('Não consegui verificar minhas permissões neste servidor.');
    const candidates = [];
    if (guild.systemChannel) candidates.push(guild.systemChannel);
    for (const channel of guild.channels.cache.values()) {
      if ((channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement) && !candidates.includes(channel)) candidates.push(channel);
    }
    return candidates.filter(channel => {
      if (!channel.isTextBased() || typeof channel.send !== 'function') return false;
      const botPerms = channel.permissionsFor(me);
      const userPerms = channel.permissionsFor(member);
      return botPerms && botPerms.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks]) &&
        userPerms && userPerms.has(PF.ViewChannel);
    }).slice(0, 25);
  }

  function wizardPayload(guild) {
    const embed = new EmbedBuilder().setTitle('Lucita · Configuração inicial')
      .setColor(0x5865f2)
      .setDescription(
        'Bem-vinda! Este assistente é enviado uma única vez após a entrada da Lucita. Abra as áreas abaixo para configurar o servidor e finalize quando terminar.\n\n' +
        '**Configuração padrão:** respostas da assistência desligadas; limite de 30 respostas por pessoa/hora; IA própria do servidor ainda não configurada; banco PostgreSQL próprio opcional. ' +
        'Não existem planos Básico/IA. A URL, o modelo e a chave da IA são definidos pelo proprietário do servidor. A proprietária da Lucita precisa configurar MASTER_KEY na instalação para habilitar os formulários que armazenam credenciais. Sem banco próprio, a memória da assistência é temporária.'
      )
      .addFields(
        { name: 'Geral', value: 'Ative ou desative respostas e registros.', inline: true },
        { name: 'Assistência', value: 'Configure IA, banco e limite de uso.', inline: true },
        { name: 'Moderação', value: 'Confira permissões e recursos de moderação.', inline: true },
        { name: 'Registros', value: 'Escolha o canal de logs.', inline: true },
        { name: 'Personalização', value: 'Nome, foto e descrição do bot neste servidor.', inline: true }
      )
      .setFooter({ text: 'Depois de concluir, use /config para fazer alterações futuras.' });
    const make = (id, label) => new ButtonBuilder().setCustomId(PREFIX + ':open:' + id).setLabel(label).setStyle(ButtonStyle.Secondary);
    return {
      embeds: [embed],
      components: [
        new ActionRowBuilder().addComponents(make('general', 'Geral'), make('assistant', 'Assistência')),
        new ActionRowBuilder().addComponents(make('moderation', 'Moderação'), make('logs', 'Registros'), make('customization', 'Personalização')),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(PREFIX + ':complete').setLabel('Concluir configuração').setStyle(ButtonStyle.Success)
        )
      ],
      allowedMentions: NO_PINGS
    };
  }

  async function sendPanelToGuild(client, guildId, channelId, userId) {
    if (sendingGuilds.has(guildId)) throw new Error('Já estou enviando a configuração inicial deste servidor. Evite selecionar o canal novamente.');
    sendingGuilds.add(guildId);
    try {
      const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
      if (!guild) throw new Error('Não encontrei esse servidor entre os servidores em que estou.');
      if (!await memberCanConfigure(guild, userId)) throw new Error('Você não tem mais permissão para configurar esse servidor.');
      const current = await store.getGuild(guild.id);
      const onboarding = current && current.settings && current.settings.onboarding || {};
      if (onboarding.completedAt) {
        throw new Error('A configuração inicial deste servidor já foi concluída. Use /config para alterar opções.');
      }
      if (onboarding.messageId && onboarding.channelId) {
        const existingUrl = 'https://discord.com/channels/' + guild.id + '/' + onboarding.channelId + '/' + onboarding.messageId;
        throw new Error('O assistente inicial já foi enviado. Abra a mensagem existente: ' + existingUrl + '. Para continuar, use /config.');
      }
      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
        throw new Error('O canal selecionado não existe ou não é um canal de texto.');
      }
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      const member = await memberFor(guild, userId);
      const botPerms = me && channel.permissionsFor(me);
      const userPerms = member && channel.permissionsFor(member);
      if (!botPerms || !botPerms.has([PF.ViewChannel, PF.SendMessages, PF.EmbedLinks])) {
        throw new Error('Não tenho permissão para visualizar, enviar mensagens e incorporar links nesse canal.');
      }
      if (!userPerms || !userPerms.has(PF.ViewChannel)) {
        throw new Error('Você não tem acesso ao canal selecionado.');
      }
      const message = await channel.send({ content: 'Configuração inicial da Lucita para **' + guild.name + '**.', ...wizardPayload(guild) });
      const latest = await store.getGuild(guild.id);
      const old = latest && latest.settings && latest.settings.onboarding || {};
      await store.upsertGuild(guild.id, {
        owner_id: guild.ownerId,
        settings: { ...(latest && latest.settings || {}), onboarding: {
          ...old, status: 'setup-sent', channelId: channel.id, messageId: message.id, sentAt: Date.now()
        } }
      });
      return { guild, channel, message };
    } finally {
      sendingGuilds.delete(guildId);
    }
  }

  async function notifyInviter(client, guild, inviter) {
    const manageable = await manageableGuilds(client, inviter.id, guild.id);
    if (!manageable.some(x => x.id === guild.id)) {
      throw new Error('Quem adicionou a Lucita não tem permissão para administrar o servidor.');
    }
    // Sempre deixa o servidor recém-adicionado visível, mesmo que a pessoa administre mais de 25 servidores.
    const ordered = [guild, ...manageable.filter(g => g.id !== guild.id)];
    const options = ordered.slice(0, 25).map(g => ({
      label: g.name.slice(0, 100),
      value: g.id,
      description: g.id === guild.id ? 'Servidor onde a Lucita acabou de entrar' : 'Outro servidor que você administra'
    }));
    const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + ':guild:' + inviter.id)
      .setPlaceholder('1. Escolha o servidor')
      .addOptions(options);
    const suffix = manageable.length > 25 ? '\nA lista mostra os primeiros 25 servidores administráveis.' : '';
    await inviter.send({
      content:
        'Oi! A Lucita acabou de entrar em **' + guild.name + '**.\n\n' +
        'Vou enviar o assistente de configuração no servidor e no canal que você escolher. A configuração inicial começa com respostas desligadas, assistência sem provedor próprio, limite padrão de 30 respostas por pessoa/hora e banco próprio opcional.\n\n' +
        'A IA não tem planos Básico/IA: o proprietário do servidor define a URL HTTPS, o modelo e a chave da API no painel. A chave é armazenada criptografada quando a instalação tem MASTER_KEY configurada. Sem banco próprio, a memória da assistência fica temporária. Administradores podem ajustar opções gerais, mas somente o proprietário configura IA e banco.\n\n' +
        'Selecione primeiro o servidor e depois o canal onde o painel deve aparecer. ' +
        'Também é possível personalizar o nome, a foto e a descrição do bot neste servidor em Personalização (o nome vira o apelido do bot; a conta global não muda).' + suffix,
      components: [new ActionRowBuilder().addComponents(menu)],
      allowedMentions: NO_PINGS
    });
    return manageable.length;
  }

  async function fallbackInGuild(guild) {
    const channel = await setupChannel(guild);
    if (!channel) {
      log('[onboarding] sem canal para fallback em ' + guild.id);
      return false;
    }
    await channel.send({
      content: 'Olá! A Lucita foi adicionada a este servidor. Não consegui enviar a mensagem privada de configuração. O proprietário ou alguém com Gerenciar servidor pode abrir o painel com /config.',
      allowedMentions: NO_PINGS
    });
    return true;
  }

  async function onGuildCreate(client, guild) {
    let current = await store.getGuild(guild.id);
    const oldOnboarding = current && current.settings && current.settings.onboarding || {};
    if (oldOnboarding.completedAt || oldOnboarding.attemptedAt) return;
    current = current || await store.upsertGuild(guild.id, { owner_id: guild.ownerId });
    await store.upsertGuild(guild.id, {
      owner_id: guild.ownerId,
      settings: { ...(current.settings || {}), onboarding: { ...oldOnboarding, attemptedAt: Date.now(), status: 'started' } }
    });

    const inviter = await findInviter(guild, client);
    if (!inviter || !await memberCanConfigure(guild, inviter.id)) {
      await fallbackInGuild(guild).catch(e => log('[onboarding] fallback falhou em ' + guild.id + ': ' + e.message));
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          ...((latest && latest.settings && latest.settings.onboarding) || {}),
          status: inviter ? 'inviter-not-admin' : 'audit-log-unavailable'
        } }
      });
      return;
    }

    try {
      const count = await notifyInviter(client, guild, inviter);
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          ...((latest && latest.settings && latest.settings.onboarding) || {}),
          inviterId: inviter.id, status: 'dm-sent', manageableGuilds: count
        } }
      });
      log('[onboarding] DM enviada para quem adicionou o bot em ' + guild.id);
    } catch (e) {
      log('[onboarding] DM falhou para ' + inviter.id + ': ' + e.message);
      await fallbackInGuild(guild).catch(fallbackError => log('[onboarding] fallback falhou em ' + guild.id + ': ' + fallbackError.message));
      const latest = await store.getGuild(guild.id);
      await store.upsertGuild(guild.id, {
        settings: { ...(latest && latest.settings || {}), onboarding: {
          ...((latest && latest.settings && latest.settings.onboarding) || {}),
          inviterId: inviter.id, status: 'dm-failed'
        } }
      });
    }
  }

  async function handleInteraction(i, client) {
    if (!i.customId || !i.customId.startsWith(PREFIX + ':')) return false;
    const parts = i.customId.split(':').slice(2);
    const action = parts[0];
    const expectedUser = action === 'complete' ? null : action === 'open' ? null : parts[1];

    if ((action === 'guild' || action === 'channel') && i.user.id !== expectedUser) {
      await i.reply({ content: 'Este controle pertence à pessoa que iniciou a configuração.', flags: EPH }).catch(() => {});
      return true;
    }

    try {
      if (action === 'guild' && i.isStringSelectMenu()) {
        await i.deferReply();
        const guildId = i.values[0];
        if (!/^\d{15,25}$/.test(guildId)) throw new Error('Servidor inválido.');
        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        if (!guild || !await memberCanConfigure(guild, i.user.id)) throw new Error('Você não tem permissão para configurar esse servidor.');
        const channels = await availableChannels(guild, i.user.id);
        if (!channels.length) throw new Error('Não encontrei canais em que você e a Lucita tenham as permissões necessárias.');
        const options = channels.map(channel => ({
          label: ('#' + channel.name).slice(0, 100),
          value: guild.id + '|' + channel.id,
          description: channel.type === ChannelType.GuildAnnouncement ? 'Canal de anúncios' : 'Canal de texto'
        }));
        const menu = new StringSelectMenuBuilder().setCustomId(PREFIX + ':channel:' + i.user.id)
          .setPlaceholder('2. Escolha o canal para receber o painel')
          .addOptions(options);
        await i.editReply({
          content: 'Servidor escolhido: **' + guild.name + '**.\nAgora selecione o canal onde a configuração inicial será publicada. Só aparecem canais aos quais você tem acesso e onde a Lucita consegue enviar o painel.',
          components: [new ActionRowBuilder().addComponents(menu)]
        });
        return true;
      }

      if (action === 'channel' && i.isStringSelectMenu()) {
        await i.deferReply();
        const selected = String(i.values[0] || '').split('|');
        const guildId = selected[0], channelId = selected[1];
        if (!/^\d{15,25}$/.test(guildId) || !/^\d{15,25}$/.test(channelId)) throw new Error('Servidor ou canal inválido.');
        const result = await sendPanelToGuild(client, guildId, channelId, i.user.id);
        const url = 'https://discord.com/channels/' + result.guild.id + '/' + result.channel.id + '/' + result.message.id;
        await i.editReply({ content: 'Painel enviado para **' + result.guild.name + '** em #' + result.channel.name + '. [Abrir configuração](' + url + ')' });
        return true;
      }

      if (action === 'open' && i.isButton()) {
        if (!i.inGuild() || !i.guild) throw new Error('Abra esta opção dentro do servidor.');
        if (!await memberCanConfigure(i.guild, i.user.id)) throw new Error('Você não tem mais permissão para configurar este servidor.');
        const page = parts[1];
        if (!['general', 'assistant', 'moderation', 'logs', 'customization'].includes(page)) throw new Error('Área de configuração inválida.');
        const panel = await mod.configPayload(i.guild, i.user.id, page);
        await i.reply({ ...panel, flags: EPH, allowedMentions: NO_PINGS });
        return true;
      }

      if (action === 'complete' && i.isButton()) {
        if (!i.inGuild() || !i.guild || !await memberCanConfigure(i.guild, i.user.id)) {
          await i.reply({ content: 'Somente o proprietário ou um administrador autorizado pode concluir a configuração.', flags: EPH });
          return true;
        }
        const current = await store.getGuild(i.guildId);
        const settings = { ...(current && current.settings || {}), onboarding: {
          ...((current && current.settings && current.settings.onboarding) || {}),
          completedAt: Date.now(), status: 'completed'
        } };
        await store.upsertGuild(i.guildId, { settings });
        await store.logEvent({ guild_id: i.guildId, kind: 'setup.complete', actor_id: i.user.id });
        await i.update({
          content: '✅ Configuração inicial concluída. Para alterar opções no futuro, use /config. Este assistente não será enviado novamente.',
          embeds: [], components: [], allowedMentions: NO_PINGS
        });
        return true;
      }
    } catch (e) {
      const message = String(e.message || e).slice(0, 250);
      if (i.deferred || i.replied) await i.editReply({ content: 'Não consegui concluir essa etapa: ' + message, components: [] }).catch(() => {});
      else await i.reply({ content: 'Não consegui concluir essa etapa: ' + message, flags: EPH }).catch(() => {});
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
