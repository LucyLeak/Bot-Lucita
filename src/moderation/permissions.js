'use strict';

const { PermissionFlagsBits: PF } = require('discord.js');

const COMMAND_PERMISSIONS = {
  ban: [PF.BanMembers],
  unban: [PF.BanMembers],
  kick: [PF.KickMembers],
  timeout: [PF.ModerateMembers],
  untimeout: [PF.ModerateMembers],
  warn: [PF.ModerateMembers, PF.ManageMessages],
  note: [PF.ModerateMembers, PF.ManageMessages],
  purge: [PF.ManageMessages],
  casos: [PF.BanMembers, PF.KickMembers, PF.ModerateMembers, PF.ManageMessages],
  caso: [PF.BanMembers, PF.KickMembers, PF.ModerateMembers, PF.ManageMessages],
  botstatus: [PF.BanMembers, PF.KickMembers, PF.ModerateMembers, PF.ManageMessages]
};

function createPermissions({ store, ownerIds = [] }) {
  const owners = new Set(ownerIds.map(String));

  async function memberFor(i) {
    if (i.member && i.member.roles && i.member.roles.cache) return i.member;
    return i.guild.members.fetch(i.user.id).catch(() => null);
  }

  async function levelOf(i) {
    if (owners.has(i.user.id)) return 'owner';
    if (i.guild.ownerId === i.user.id || (i.memberPermissions &&
      (i.memberPermissions.has(PF.Administrator) || i.memberPermissions.has(PF.ManageGuild)))) return 'admin';

    const member = await memberFor(i);
    let level = null;
    for (const staff of await store.listStaff(i.guildId)) {
      const hit = staff.subject_type === 'user'
        ? staff.subject_id === i.user.id
        : !!member && member.roles.cache.has(staff.subject_id);
      if (hit) {
        if (staff.level === 'admin') return 'admin';
        level = 'mod';
      }
    }
    if (!level && i.memberPermissions && i.memberPermissions.any([
      PF.BanMembers, PF.KickMembers, PF.ModerateMembers, PF.ManageMessages
    ])) level = 'mod';
    return level;
  }

  function canConfigure(i) {
    return owners.has(i.user.id) || i.guild.ownerId === i.user.id ||
      !!(i.memberPermissions && (i.memberPermissions.has(PF.Administrator) || i.memberPermissions.has(PF.ManageGuild)));
  }

  async function hasCommandPermission(i, commandName, level) {
    if (level === 'owner' || i.guild.ownerId === i.user.id ||
      (i.memberPermissions && (i.memberPermissions.has(PF.Administrator) || i.memberPermissions.has(PF.ManageGuild)))) return true;

    const member = await memberFor(i);
    for (const staff of await store.listStaff(i.guildId)) {
      const hit = staff.subject_type === 'user'
        ? staff.subject_id === i.user.id
        : !!member && member.roles.cache.has(staff.subject_id);
      if (hit) return true; // inclusão manual no painel é uma autorização explícita de moderação
    }

    const required = COMMAND_PERMISSIONS[commandName];
    return !!required && !!i.memberPermissions && i.memberPermissions.any(required);
  }

  return { levelOf, canConfigure, hasCommandPermission, memberFor, COMMAND_PERMISSIONS };
}

module.exports = { createPermissions, COMMAND_PERMISSIONS };
