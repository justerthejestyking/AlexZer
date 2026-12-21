"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReactionRoleService = void 0;
const discord_js_1 = require("discord.js");
const access_1 = require("../../core/access");
const logger_1 = require("../../core/logger");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('reactionroles');
/** Reaction roles + button-role panels. Roles with dangerous permissions can never be handed out this way. */
class ReactionRoleService {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    /** null = assignable, otherwise the reason it is not. */
    problem(role) {
        const me = role.guild.members.me;
        if (role.id === role.guild.id)
            return 'The @everyone role cannot be used.';
        if (role.managed)
            return 'That role is managed by an integration.';
        if ((0, access_1.hasDangerous)(role.permissions.bitfield))
            return 'That role has dangerous permissions, so it cannot be self-assigned.';
        if (me && me.roles.highest.comparePositionTo(role) <= 0)
            return 'That role is above my highest role. Move my role higher.';
        return null;
    }
    async onReaction(reaction, user, add) {
        if (user.bot)
            return;
        try {
            if (reaction.partial)
                await reaction.fetch();
            const guild = reaction.message.guild;
            if (!guild)
                return;
            const key = reaction.emoji.id ?? reaction.emoji.name ?? '';
            const row = this.bot.db.get('SELECT role_id FROM reaction_roles WHERE message_id = ? AND emoji = ?', reaction.message.id, key);
            if (!row)
                return;
            const role = guild.roles.cache.get(row.role_id);
            const member = await guild.members.fetch(user.id).catch(() => null);
            if (!role || !member || this.problem(role))
                return;
            if (add)
                await member.roles.add(role, 'Reaction role');
            else
                await member.roles.remove(role, 'Reaction role');
        }
        catch (err) {
            log.debug(`reaction role failed: ${(0, util_1.errMsg)(err)}`);
        }
    }
    async handle(_bot, i, parts) {
        if (!i.inCachedGuild() || !i.isButton())
            return;
        const role = i.guild.roles.cache.get(parts[2]);
        if (!role) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'That role no longer exists.')], flags: discord_js_1.MessageFlags.Ephemeral });
            return;
        }
        const bad = this.problem(role);
        if (bad) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, bad)], flags: discord_js_1.MessageFlags.Ephemeral });
            return;
        }
        const has = i.member.roles.cache.has(role.id);
        await (has ? i.member.roles.remove(role, 'Role panel') : i.member.roles.add(role, 'Role panel'));
        await i.reply({ embeds: [ui_1.ui.ok(this.bot, has ? `Removed <@&${role.id}>.` : `You now have <@&${role.id}>.`)], flags: discord_js_1.MessageFlags.Ephemeral });
    }
}
exports.ReactionRoleService = ReactionRoleService;
//# sourceMappingURL=service.js.map