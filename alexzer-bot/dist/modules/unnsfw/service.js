"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UnNsfwService = exports.isNsfw = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const logger_1 = require("../../core/logger");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('unnsfw');
const isNsfw = (c) => 'nsfw' in c && c.nsfw === true;
exports.isNsfw = isNsfw;
/**
 * Auto un-NSFW: nuke bots flip channels to "age-restricted", locking everyone under 18 out. AlexZer reverts every flip
 * made by someone untrusted (from the audit log, with a gateway fallback) and counts mass flips as a nuke action.
 */
class UnNsfwService {
    bot;
    attributed = new cache_1.TTLCache(15_000, 500);
    constructor(bot) {
        this.bot = bot;
    }
    allowed(guildId, channelId) {
        const cfg = this.bot.settings.get(guildId).unNsfw;
        return !cfg.enabled || cfg.allowed.includes(channelId);
    }
    async onAudit(e, guild) {
        if (e.action !== discord_js_1.AuditLogEvent.ChannelUpdate && e.action !== discord_js_1.AuditLogEvent.ChannelCreate)
            return;
        const flip = e.changes.find((c) => c.key === 'nsfw');
        if (!flip || flip.new !== true || !e.targetId)
            return;
        this.attributed.set(e.targetId, true);
        if (e.executorId === this.bot.user?.id || this.allowed(guild.id, e.targetId))
            return;
        if (e.executorId && (await this.bot.access.trusted(guild, e.executorId)))
            return;
        await this.revert(guild, e.targetId, e.executorId);
    }
    /** Fallback for servers where the audit-log stream is unavailable: judge by the snapshot after a short delay. */
    onChannel(c) {
        if (!(0, exports.isNsfw)(c) || this.allowed(c.guild.id, c.id))
            return;
        setTimeout(() => {
            if (this.attributed.has(c.id))
                return;
            const snap = this.bot.recovery.getSnapshot(c.guild.id)?.channels.find((x) => x.id === c.id);
            if (snap?.nsfw)
                return;
            void this.revert(c.guild, c.id, null);
        }, 2500);
    }
    async revert(guild, channelId, executorId) {
        const ch = guild.channels.cache.get(channelId);
        if (!ch || !(0, exports.isNsfw)(ch) || this.allowed(guild.id, channelId) || !('edit' in ch))
            return false;
        try {
            await ch.edit({ nsfw: false, reason: '[AlexZer] Auto un-NSFW: age restriction was enabled by an untrusted source' });
        }
        catch (err) {
            log.warn(`could not clear age restriction on ${channelId}: ${(0, util_1.errMsg)(err)}`);
            return false;
        }
        await this.bot.logs.alert(guild, 'security', {
            emoji: 'unnsfw', title: 'Age restriction removed', color: 'warning',
            desc: `<#${channelId}> was switched to age-restricted${executorId ? ` by <@${executorId}>` : ''}. AlexZer turned it back off so under-18 members keep access.`,
        });
        if (executorId)
            await this.bot.nuke.note(guild, executorId, 'nsfwFlip', 'age-restricted channels');
        return true;
    }
    /** Channels that are age-restricted right now and not on the allow-list. */
    scan(guild) {
        return [...guild.channels.cache.values()].filter((c) => (0, exports.isNsfw)(c) && !this.bot.settings.get(guild.id).unNsfw.allowed.includes(c.id));
    }
    async fixAll(guild) {
        let n = 0;
        for (const c of this.scan(guild))
            if (await this.bot.queue.add(() => this.revert(guild, c.id, null)))
                n++;
        return n;
    }
}
exports.UnNsfwService = UnNsfwService;
//# sourceMappingURL=service.js.map