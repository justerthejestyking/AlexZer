"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AntiAltService = void 0;
const logger_1 = require("../../core/logger");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('antialt');
const DAY = 86_400_000;
/**
 * Anti-alt: young accounts (timed out until old enough, or removed), blocked usernames, and ban evasion
 * (a banned member's avatar or name coming back on a new account). No IP or device tracking: privacy-safe.
 */
class AntiAltService {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    /** Returns true when the member was removed. */
    async onJoin(m) {
        const cfg = this.bot.settings.get(m.guild.id).antiAlt;
        if (!cfg.enabled || m.user.bot || cfg.allowIds.includes(m.id))
            return false;
        const age = Date.now() - m.user.createdTimestamp;
        const min = cfg.minAgeDays * DAY;
        const name = (0, util_1.foldText)(m.user.username, false);
        const why = [];
        if (age < min)
            why.push(`Account is ${(0, util_1.formatDuration)(age)} old (minimum ${cfg.minAgeDays} days)`);
        const blocked = cfg.blockedNames.find((w) => w && name.includes((0, util_1.foldText)(w, false)));
        if (blocked)
            why.push(`Username contains blocked text "${blocked}"`);
        if (cfg.banEvasion) {
            const hit = this.bot.db.get('SELECT user_id, avatar FROM ban_prints WHERE guild_id = ? AND user_id != ? AND ((avatar IS NOT NULL AND avatar = ?) OR name = ?) LIMIT 1', m.guild.id, m.id, m.user.avatar, name);
            if (hit)
                why.push(`Looks like banned member <@${hit.user_id}> (${hit.avatar && hit.avatar === m.user.avatar ? 'same avatar' : 'same username'})`);
        }
        if (!why.length)
            return false;
        const me = this.bot.user?.id ?? '0';
        const reason = why.join('; ');
        let outcome = cfg.action;
        try {
            switch (cfg.action) {
                case 'timeout': {
                    const ms = Math.max(age < min ? min - age : 0, 3_600_000);
                    await this.bot.mod.timeout(m, ms, me, reason, true);
                    outcome = `timed out for ${(0, util_1.formatDuration)(Math.min(ms, 28 * DAY))}`;
                    break;
                }
                case 'kick':
                    await this.bot.mod.kick(m, me, reason, true);
                    outcome = 'kicked';
                    break;
                case 'ban':
                    await this.bot.mod.ban(m.guild, m.user, me, reason, { dm: false });
                    outcome = 'banned';
                    break;
                case 'quarantine':
                    await this.bot.mod.quarantine(m, me, reason);
                    outcome = 'quarantined';
                    break;
                default: outcome = 'logged only';
            }
        }
        catch (err) {
            outcome = `action failed (${(0, util_1.errMsg)(err)})`;
            log.warn(`anti-alt action failed in ${m.guild.id}: ${(0, util_1.errMsg)(err)}`);
        }
        void this.bot.logs.alert(m.guild, 'security', { emoji: 'alt', title: 'Suspicious account caught', color: 'warning', thumb: m.user.displayAvatarURL({ size: 128 }), desc: `<@${m.id}> \`${m.user.tag}\`\n${reason}`, fields: [{ name: 'Result', value: outcome }] });
        return cfg.action === 'kick' || cfg.action === 'ban';
    }
}
exports.AntiAltService = AntiAltService;
//# sourceMappingURL=service.js.map