"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Access = exports.permNames = exports.hasDangerous = exports.DANGEROUS_PERMS = void 0;
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
exports.DANGEROUS_PERMS = discord_js_1.PermissionFlagsBits.Administrator | discord_js_1.PermissionFlagsBits.ManageGuild | discord_js_1.PermissionFlagsBits.ManageRoles | discord_js_1.PermissionFlagsBits.ManageChannels | discord_js_1.PermissionFlagsBits.BanMembers | discord_js_1.PermissionFlagsBits.KickMembers | discord_js_1.PermissionFlagsBits.ManageWebhooks | discord_js_1.PermissionFlagsBits.ModerateMembers;
const hasDangerous = (bits) => (bits & exports.DANGEROUS_PERMS) !== 0n;
exports.hasDangerous = hasDangerous;
const permNames = (bits) => new discord_js_1.PermissionsBitField(bits).toArray().map((n) => n.replace(/([a-z])([A-Z])/g, '$1 $2'));
exports.permNames = permNames;
class Access {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    isBotOwner(id) {
        return config_1.config.ownerIds.includes(id);
    }
    /** Server owner, bot owner(s) and AlexZer itself: never limited by anything. */
    isOwnerLevel(guild, userId) {
        return userId === guild.ownerId || userId === this.bot.user?.id || this.isBotOwner(userId);
    }
    /** Who may change protections: owner level + extra owners. */
    canConfigure(guild, userId) {
        return this.isOwnerLevel(guild, userId) || this.bot.settings.get(guild.id).extraOwners.includes(userId);
    }
    /** Per-command permit (user or role) granted with /permit. */
    permitted(guild, member, command) {
        const ids = this.bot.settings.get(guild.id).permits[command];
        return !!ids?.length && (ids.includes(member.id) || member.roles.cache.some((r) => ids.includes(r.id)));
    }
    /** Cheap checks only (owner, bot owners, self, trusted users). */
    quickTrusted(guild, userId) {
        if (userId === guild.ownerId || userId === this.bot.user?.id || this.isBotOwner(userId))
            return true;
        const s = this.bot.settings.get(guild.id);
        return s.trustedUsers.includes(userId) || s.extraOwners.includes(userId);
    }
    /** Full trust check including trusted roles (fetches the member if it is not cached). */
    async trusted(guild, userId) {
        if (this.quickTrusted(guild, userId))
            return true;
        const roles = this.bot.settings.get(guild.id).trustedRoles;
        if (!roles.length)
            return false;
        const m = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
        return !!m && m.roles.cache.some((r) => roles.includes(r.id));
    }
    /** Returns an error string when `actor` may not act on `target`, otherwise null. */
    hierarchy(guild, actor, target) {
        if (target.id === actor.id)
            return 'You cannot do that to yourself.';
        if (target.id === guild.ownerId)
            return 'You cannot target the server owner.';
        if (target.id === this.bot.user?.id)
            return 'Nice try. I will not do that to myself.';
        if (!this.isBotOwner(actor.id) && actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
            return 'That member has the same or a higher role than you.';
        }
        const me = guild.members.me;
        if (me && me.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
            return 'That member has the same or a higher role than me. Move my role higher in Server Settings.';
        }
        return null;
    }
    /** Staff = can manage messages / moderate (used to exempt people from message guards). */
    isStaff(member) {
        return member.permissions.has(discord_js_1.PermissionFlagsBits.Administrator) || member.permissions.has(discord_js_1.PermissionFlagsBits.ManageMessages) || member.permissions.has(discord_js_1.PermissionFlagsBits.ModerateMembers);
    }
}
exports.Access = Access;
//# sourceMappingURL=access.js.map