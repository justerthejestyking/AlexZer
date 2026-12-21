import { Events } from 'discord.js';
import { on } from '../types';

export const events = [
  on(Events.ChannelCreate, (bot, c) => { bot.unnsfw.onChannel(c); }),
  on(Events.ChannelUpdate, (bot, _o, n) => { if (!n.isDMBased()) bot.unnsfw.onChannel(n); }),
  /** Fallback for log-channel deletions the audit stream did not explain (a trusted delete releases the channel first). */
  on(Events.ChannelDelete, (bot, c) => {
    if (c.isDMBased()) return;
    const { guild, id } = c;
    bot.nuke.onGatewayDestruction(guild, 'channelDelete');
    if (!bot.vault.isVaultChannel(guild.id, id)) return;
    setTimeout(() => { if (bot.vault.isVaultChannel(guild.id, id)) void bot.vault.handleChannelDeleted(guild, id); }, 1200);
  }),
  on(Events.GuildRoleDelete, (bot, r) => { bot.nuke.onGatewayDestruction(r.guild, 'roleDelete'); }),
  on(Events.GuildBanAdd, (bot, b) => { bot.nuke.onGatewayDestruction(b.guild, 'ban'); }),
  /** If AlexZer's own role loses permissions, say so immediately instead of waiting for the periodic check. */
  on(Events.GuildRoleUpdate, (bot, o, n) => { if (n.tags?.botId === bot.user?.id && o.permissions.bitfield !== n.permissions.bitfield) void bot.nuke.checkHealth(n.guild, true); }),
];
