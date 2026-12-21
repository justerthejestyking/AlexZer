"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const types_1 = require("../types");
exports.events = [
    (0, types_1.on)(discord_js_1.Events.ChannelCreate, (bot, c) => { bot.unnsfw.onChannel(c); }),
    (0, types_1.on)(discord_js_1.Events.ChannelUpdate, (bot, _o, n) => { if (!n.isDMBased())
        bot.unnsfw.onChannel(n); }),
    /** Fallback for log-channel deletions the audit stream did not explain (a trusted delete releases the channel first). */
    (0, types_1.on)(discord_js_1.Events.ChannelDelete, (bot, c) => {
        if (c.isDMBased())
            return;
        const { guild, id } = c;
        bot.nuke.onGatewayDestruction(guild, 'channelDelete');
        if (!bot.vault.isVaultChannel(guild.id, id))
            return;
        setTimeout(() => { if (bot.vault.isVaultChannel(guild.id, id))
            void bot.vault.handleChannelDeleted(guild, id); }, 1200);
    }),
    (0, types_1.on)(discord_js_1.Events.GuildRoleDelete, (bot, r) => { bot.nuke.onGatewayDestruction(r.guild, 'roleDelete'); }),
    (0, types_1.on)(discord_js_1.Events.GuildBanAdd, (bot, b) => { bot.nuke.onGatewayDestruction(b.guild, 'ban'); }),
    /** If AlexZer's own role loses permissions, say so immediately instead of waiting for the periodic check. */
    (0, types_1.on)(discord_js_1.Events.GuildRoleUpdate, (bot, o, n) => { if (n.tags?.botId === bot.user?.id && o.permissions.bitfield !== n.permissions.bitfield)
        void bot.nuke.checkHealth(n.guild, true); }),
];
//# sourceMappingURL=channels.js.map