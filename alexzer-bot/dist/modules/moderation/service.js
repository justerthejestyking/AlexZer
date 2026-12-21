"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ModerationService = exports.CASE_STYLE = void 0;
const config_1 = require("../../core/config");
const logger_1 = require("../../core/logger");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('mod');
exports.CASE_STYLE = {
    ban: { label: 'Ban', emoji: 'ban', color: 'danger' },
    tempban: { label: 'Temp-ban', emoji: 'ban', color: 'danger' },
    softban: { label: 'Softban', emoji: 'ban', color: 'mod' },
    unban: { label: 'Unban', emoji: 'unlock', color: 'success' },
    kick: { label: 'Kick', emoji: 'kick', color: 'mod' },
    timeout: { label: 'Timeout', emoji: 'timeout', color: 'warning' },
    untimeout: { label: 'Timeout removed', emoji: 'unlock', color: 'success' },
    warn: { label: 'Warning', emoji: 'warn', color: 'warning' },
    quarantine: { label: 'Quarantine', emoji: 'lock', color: 'danger' },
    release: { label: 'Released', emoji: 'unlock', color: 'success' },
};
const MAX_TIMEOUT = 28 * 86_400_000;
class ModerationService {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    get db() {
        return this.bot.db;
    }
    get me() {
        return this.bot.user?.id ?? '0';
    }
    // ------------------------------------------------------------ case store
    createCase(guildId, type, userId, modId, reason, expiresAt, ref) {
        return this.db.tx(() => {
            const next = this.db.get('SELECT COALESCE(MAX(case_no), 0) + 1 AS n FROM cases WHERE guild_id = ?', guildId)?.n ?? 1;
            this.db.run('INSERT INTO cases (guild_id, case_no, type, user_id, mod_id, reason, created_at, expires_at, active, ref_case) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)', guildId, next, type, userId, modId, reason ?? null, Date.now(), expiresAt ?? null, ref ?? null);
            return this.getCase(guildId, next);
        });
    }
    getCase(guildId, no) {
        return this.db.get('SELECT * FROM cases WHERE guild_id = ? AND case_no = ?', guildId, no);
    }
    cases(guildId, userId, limit = 10) {
        return this.db.all('SELECT * FROM cases WHERE guild_id = ? AND user_id = ? ORDER BY case_no DESC LIMIT ?', guildId, userId, limit);
    }
    activeWarns(guildId, userId) {
        return this.db.all("SELECT * FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn' AND active = 1 ORDER BY case_no", guildId, userId);
    }
    caseEmbed(c) {
        const st = exports.CASE_STYLE[c.type];
        const fields = [
            { name: 'Member', value: `<@${c.user_id}>\n\`${c.user_id}\``, inline: true },
            { name: 'Moderator', value: c.mod_id === this.me ? `${config_1.config.brand} (automatic)` : `<@${c.mod_id}>`, inline: true },
            { name: 'Reason', value: (0, util_1.clip)(c.reason ?? 'No reason provided', 900) },
        ];
        if (c.expires_at)
            fields.push({ name: c.type === 'tempban' ? 'Unbans' : 'Ends', value: (0, util_1.ts)(c.expires_at), inline: true });
        if (c.ref_case)
            fields.push({ name: 'Related', value: `Case #${c.ref_case}`, inline: true });
        return (0, ui_1.card)(this.bot, { emoji: st.emoji, title: `Case #${c.case_no} • ${st.label}`, color: st.color, fields, footer: `${config_1.config.brand} • case ${c.case_no}` });
    }
    async publish(guild, c) {
        try {
            const msg = await this.bot.logs.send(guild, 'mod', this.caseEmbed(c));
            if (msg)
                this.db.run('UPDATE cases SET log_channel_id = ?, log_message_id = ? WHERE id = ?', msg.channelId, msg.id, c.id);
        }
        catch (err) {
            log.debug(`case publish failed: ${(0, util_1.errMsg)(err)}`);
        }
    }
    /** Edits the reason of a case and the original mod-log message in place (the vault archive is kept in sync). */
    async editReason(guild, c, reason) {
        this.db.run('UPDATE cases SET reason = ? WHERE id = ?', reason, c.id);
        if (!c.log_channel_id || !c.log_message_id)
            return;
        const ch = guild.channels.cache.get(c.log_channel_id);
        if (!ch || !('messages' in ch))
            return;
        const msg = await ch.messages.fetch(c.log_message_id).catch(() => null);
        if (!msg)
            return;
        const embed = this.caseEmbed({ ...c, reason });
        await msg.edit({ embeds: [embed] }).catch(() => undefined);
        this.bot.vault.updatePayload(msg.id, embed);
    }
    async dm(user, guild, type, reason, until) {
        if (!this.bot.settings.get(guild.id).moderation.dmOnAction)
            return false;
        const st = exports.CASE_STYLE[type];
        const embed = (0, ui_1.card)(this.bot, {
            emoji: st.emoji, title: `${st.label} in ${guild.name}`, color: st.color, thumb: false,
            desc: `**Reason:** ${(0, util_1.clip)(reason || 'No reason provided', 900)}${until ? `\n**Until:** ${(0, util_1.ts)(until, 'f')}` : ''}`,
        });
        return user.send({ embeds: [embed] }).then(() => true, () => false);
    }
    // ------------------------------------------------------------ actions
    async ban(guild, user, modId, reason, o = {}) {
        const until = o.durationMs ? Date.now() + o.durationMs : null;
        if (o.dm !== false)
            await this.dm(user, guild, o.durationMs ? 'tempban' : 'ban', reason, until);
        await guild.members.ban(user.id, { reason: (0, util_1.clip)(`[${modId}] ${reason}`, 400), deleteMessageSeconds: Math.min(o.deleteSeconds ?? 0, 604_800) });
        const c = this.createCase(guild.id, o.durationMs ? 'tempban' : 'ban', user.id, modId, reason, until);
        this.db.run('INSERT OR REPLACE INTO ban_prints (guild_id, user_id, name, avatar, created_at) VALUES (?, ?, ?, ?, ?)', guild.id, user.id, (0, util_1.foldText)(user.username, false), user.avatar, Date.now());
        void this.publish(guild, c);
        return c;
    }
    async softban(guild, user, modId, reason) {
        await guild.members.ban(user.id, { reason: (0, util_1.clip)(`[Softban] ${reason}`, 400), deleteMessageSeconds: 86_400 });
        await guild.members.unban(user.id, 'Softban: ban removed').catch(() => undefined);
        const c = this.createCase(guild.id, 'softban', user.id, modId, reason);
        void this.publish(guild, c);
        return c;
    }
    async unban(guild, userId, modId, reason, ref) {
        await guild.members.unban(userId, (0, util_1.clip)(reason, 400));
        this.db.run("UPDATE cases SET active = 0 WHERE guild_id = ? AND user_id = ? AND type = 'tempban' AND active = 1", guild.id, userId);
        const c = this.createCase(guild.id, 'unban', userId, modId, reason, null, ref);
        void this.publish(guild, c);
        return c;
    }
    async kick(member, modId, reason, dm = true) {
        if (dm)
            await this.dm(member.user, member.guild, 'kick', reason);
        await member.kick((0, util_1.clip)(`[${modId}] ${reason}`, 400));
        const c = this.createCase(member.guild.id, 'kick', member.id, modId, reason);
        void this.publish(member.guild, c);
        return c;
    }
    async timeout(member, ms, modId, reason, dm = true) {
        const dur = Math.min(ms, MAX_TIMEOUT);
        const until = Date.now() + dur;
        await Promise.all([member.timeout(dur, (0, util_1.clip)(`[${modId}] ${reason}`, 400)), dm ? this.dm(member.user, member.guild, 'timeout', reason, until) : Promise.resolve(false)]);
        const c = this.createCase(member.guild.id, 'timeout', member.id, modId, reason, until);
        void this.publish(member.guild, c);
        return c;
    }
    async untimeout(member, modId, reason) {
        await member.timeout(null, (0, util_1.clip)(`[${modId}] ${reason}`, 400));
        const c = this.createCase(member.guild.id, 'untimeout', member.id, modId, reason);
        void this.publish(member.guild, c);
        return c;
    }
    async warn(member, modId, reason) {
        const guild = member.guild;
        const c = this.createCase(guild.id, 'warn', member.id, modId, reason);
        await this.dm(member.user, guild, 'warn', reason);
        void this.publish(guild, c);
        const count = this.activeWarns(guild.id, member.id).length;
        const rule = this.bot.settings.get(guild.id).moderation.warnThresholds.find((t) => t.warns === count);
        let auto;
        if (rule) {
            const why = `Reached ${count} active warnings`;
            try {
                if (rule.action === 'timeout')
                    auto = await this.timeout(member, rule.minutes * 60_000, this.me, why);
                else if (rule.action === 'kick')
                    auto = await this.kick(member, this.me, why);
                else
                    auto = await this.ban(guild, member.user, this.me, why);
                this.db.run('UPDATE cases SET ref_case = ? WHERE id = ?', c.case_no, auto.id);
            }
            catch (err) {
                log.warn(`warn-threshold action failed in ${guild.id}: ${(0, util_1.errMsg)(err)}`);
            }
        }
        return { case: c, count, auto };
    }
    async quarantine(member, modId, reason) {
        const guild = member.guild;
        const roleId = this.bot.settings.get(guild.id).roles.quarantine;
        if (!roleId || !guild.roles.cache.has(roleId))
            throw new Error('No quarantine role exists yet. Run /setup first.');
        const saved = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.id !== roleId).map((r) => r.id);
        const keep = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
        this.db.run('INSERT OR REPLACE INTO quarantine (guild_id, user_id, roles, created_at) VALUES (?, ?, ?, ?)', guild.id, member.id, JSON.stringify(saved), Date.now());
        await member.roles.set([...keep, roleId], (0, util_1.clip)(reason, 400));
        const c = this.createCase(guild.id, 'quarantine', member.id, modId, reason);
        void this.publish(guild, c);
        return c;
    }
    async release(member, modId, reason) {
        const guild = member.guild;
        const row = this.db.get('SELECT roles FROM quarantine WHERE guild_id = ? AND user_id = ?', guild.id, member.id);
        const restore = (row ? JSON.parse(row.roles) : []).filter((id) => guild.roles.cache.has(id));
        const keep = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
        await member.roles.set([...keep, ...restore], (0, util_1.clip)(reason, 400));
        this.db.run('DELETE FROM quarantine WHERE guild_id = ? AND user_id = ?', guild.id, member.id);
        const c = this.createCase(guild.id, 'release', member.id, modId, reason);
        void this.publish(guild, c);
        return c;
    }
    /** Used by the automated guards (spam, scam, automod, alt, raid). Returns the case, or null when nothing was possible. */
    async applyAction(guild, member, action, reason, minutes = 10, auto = true) {
        try {
            switch (action) {
                case 'delete': return null;
                case 'warn': return (await this.warn(member, this.me, reason)).case;
                case 'timeout': return member.moderatable ? await this.timeout(member, minutes * 60_000, this.me, reason) : null;
                case 'kick': return member.kickable ? await this.kick(member, this.me, reason, !auto) : null;
                case 'softban': return member.bannable ? await this.softban(guild, member.user, this.me, reason) : null;
                case 'ban': return member.bannable ? await this.ban(guild, member.user, this.me, reason, { deleteSeconds: 3600, dm: !auto }) : null;
            }
        }
        catch (err) {
            log.warn(`could not apply ${action} to ${member.id} in ${guild.id}: ${(0, util_1.errMsg)(err)}`);
            return null;
        }
    }
    /** Temp-bans that ran out. */
    async processExpiries() {
        const due = this.db.all("SELECT * FROM cases WHERE active = 1 AND type = 'tempban' AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 25", Date.now());
        for (const c of due) {
            const guild = this.bot.guilds.cache.get(c.guild_id);
            this.db.run('UPDATE cases SET active = 0 WHERE id = ?', c.id);
            if (!guild)
                continue;
            await this.unban(guild, c.user_id, this.me, 'Temporary ban expired', c.case_no).catch((err) => log.debug(`expiry unban skipped: ${(0, util_1.errMsg)(err)}`));
        }
    }
}
exports.ModerationService = ModerationService;
//# sourceMappingURL=service.js.map