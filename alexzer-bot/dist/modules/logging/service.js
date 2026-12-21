"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LogService = exports.LOG_CATEGORIES = void 0;
const discord_js_1 = require("discord.js");
const logger_1 = require("../../core/logger");
const ratelimit_1 = require("../../core/ratelimit");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const access_1 = require("../../core/access");
const log = (0, logger_1.createLogger)('logs');
exports.LOG_CATEGORIES = {
    mod: { label: 'Moderation', emoji: 'ban', blurb: 'Bans, kicks, timeouts and warnings', channel: 'mod-logs' },
    security: { label: 'Security', emoji: 'shield', blurb: 'Anti-nuke, raid, spam, scam and alt alerts', channel: 'security-logs' },
    message: { label: 'Messages', emoji: 'logs', blurb: 'Deleted and edited messages', channel: 'message-logs' },
    member: { label: 'Members', emoji: 'user', blurb: 'Joins, leaves and role changes', channel: 'member-logs' },
    server: { label: 'Server', emoji: 'crown', blurb: 'Channel, role and server changes', channel: 'server-logs' },
    voice: { label: 'Voice', emoji: 'ping', blurb: 'Voice channel activity', channel: 'voice-logs' },
    ticket: { label: 'Tickets', emoji: 'ticket', blurb: 'Ticket opens, closes and transcripts', channel: 'ticket-logs' },
};
const A = discord_js_1.AuditLogEvent;
const AUDIT_STYLE = {
    [A.GuildUpdate]: { cat: 'server', title: 'Server updated', emoji: 'crown', color: 'info' },
    [A.ChannelCreate]: { cat: 'server', title: 'Channel created', emoji: 'channel', color: 'success' },
    [A.ChannelUpdate]: { cat: 'server', title: 'Channel updated', emoji: 'channel', color: 'info' },
    [A.ChannelDelete]: { cat: 'server', title: 'Channel deleted', emoji: 'trash', color: 'danger' },
    [A.ChannelOverwriteCreate]: { cat: 'server', title: 'Channel permissions added', emoji: 'lock', color: 'warning' },
    [A.ChannelOverwriteUpdate]: { cat: 'server', title: 'Channel permissions changed', emoji: 'lock', color: 'warning' },
    [A.ChannelOverwriteDelete]: { cat: 'server', title: 'Channel permissions removed', emoji: 'lock', color: 'warning' },
    [A.RoleCreate]: { cat: 'server', title: 'Role created', emoji: 'role', color: 'success' },
    [A.RoleUpdate]: { cat: 'server', title: 'Role updated', emoji: 'role', color: 'info' },
    [A.RoleDelete]: { cat: 'server', title: 'Role deleted', emoji: 'trash', color: 'danger' },
    [A.WebhookCreate]: { cat: 'server', title: 'Webhook created', emoji: 'bolt', color: 'warning' },
    [A.WebhookUpdate]: { cat: 'server', title: 'Webhook updated', emoji: 'bolt', color: 'warning' },
    [A.WebhookDelete]: { cat: 'server', title: 'Webhook deleted', emoji: 'bolt', color: 'info' },
    [A.EmojiCreate]: { cat: 'server', title: 'Emoji created', emoji: 'sparkle', color: 'success' },
    [A.EmojiUpdate]: { cat: 'server', title: 'Emoji updated', emoji: 'sparkle', color: 'info' },
    [A.EmojiDelete]: { cat: 'server', title: 'Emoji deleted', emoji: 'sparkle', color: 'danger' },
    [A.AutoModerationRuleCreate]: { cat: 'server', title: 'AutoMod rule created', emoji: 'automod', color: 'info' },
    [A.AutoModerationRuleUpdate]: { cat: 'server', title: 'AutoMod rule updated', emoji: 'automod', color: 'info' },
    [A.AutoModerationRuleDelete]: { cat: 'server', title: 'AutoMod rule deleted', emoji: 'automod', color: 'warning' },
    [A.MemberBanAdd]: { cat: 'mod', title: 'Member banned', emoji: 'ban', color: 'danger' },
    [A.MemberBanRemove]: { cat: 'mod', title: 'Member unbanned', emoji: 'unlock', color: 'success' },
    [A.MemberKick]: { cat: 'mod', title: 'Member kicked', emoji: 'kick', color: 'mod' },
    [A.MemberPrune]: { cat: 'mod', title: 'Members pruned', emoji: 'kick', color: 'danger' },
    [A.MemberUpdate]: { cat: 'mod', title: 'Member updated', emoji: 'user', color: 'info' },
    [A.MemberRoleUpdate]: { cat: 'member', title: 'Member roles changed', emoji: 'role', color: 'info' },
    [A.BotAdd]: { cat: 'security', title: 'Bot added', emoji: 'warning', color: 'warning' },
};
const fmtVal = (v) => (v === undefined || v === null ? 'none' : (0, util_1.clip)(typeof v === 'object' ? JSON.stringify(v) : String(v), 60));
function fmtChange(c) {
    try {
        if (c.key === 'permissions' || c.key === 'allow' || c.key === 'deny') {
            const o = BigInt(String(c.old ?? 0));
            const n = BigInt(String(c.new ?? 0));
            const add = (0, access_1.permNames)(n & ~o);
            const rem = (0, access_1.permNames)(o & ~n);
            return `**${c.key}**: ${add.length ? `+ ${add.join(', ')}` : ''} ${rem.length ? `- ${rem.join(', ')}` : ''}`.trim();
        }
        if (c.key === '$add' || c.key === '$remove') {
            const roles = (c.new ?? []).map((r) => `<@&${r.id}>`).join(' ');
            return `**${c.key === '$add' ? 'roles added' : 'roles removed'}**: ${roles}`;
        }
        if (c.key === 'communication_disabled_until')
            return `**timeout**: ${c.new ? (0, util_1.ts)(Date.parse(String(c.new))) : 'removed'}`;
    }
    catch {
        /* fall through to the generic formatter */
    }
    return `**${c.key}**: ${fmtVal(c.old)} → ${fmtVal(c.new)}`;
}
class LogService {
    bot;
    constructor(bot) {
        this.bot = bot;
    }
    isIgnored(guildId, channelId) {
        return this.bot.settings.get(guildId).logging.ignoredChannels.includes(channelId) || this.bot.vault.isVaultChannel(guildId, channelId);
    }
    bursts = new Map();
    bucket = new ratelimit_1.TokenBucket(8, 0.5);
    held = new Map();
    /**
     * Archive first (so nothing is lost if Discord or the channel fails), then deliver.
     * `coalesce`: the first event of a kind is posted instantly, identical follow-ups inside the window are folded into one
     * "x N" summary, so a nuker mass-creating channels cannot flood the logs (and trip rate limits) on top of the attack.
     */
    async send(guild, category, embed, files = [], coalesce) {
        if (coalesce) {
            const k = `${guild.id}:${category}:${coalesce.key}`;
            const b = this.bursts.get(k);
            if (b) {
                b.count++;
                if (coalesce.sample && b.sample.length < 10)
                    b.sample.push(coalesce.sample);
                return null;
            }
            this.bursts.set(k, { count: 0, sample: [], first: embed });
            setTimeout(() => this.flushBurst(k, guild, category), coalesce.ms ?? 4000).unref();
        }
        return this.deliver(guild, category, embed, files);
    }
    flushBurst(k, guild, category) {
        const b = this.bursts.get(k);
        this.bursts.delete(k);
        if (!b?.count)
            return;
        const e = discord_js_1.EmbedBuilder.from(b.first.toJSON());
        e.setTitle((0, util_1.clip)(`${b.first.data.title ?? 'Event'} (+${b.count} more)`, 256));
        e.setDescription((0, util_1.clip)(`${b.count} similar events in a few seconds were folded into this entry to keep the log readable.${b.sample.length ? `\nExamples: ${b.sample.map((x) => `\`${x}\``).join(', ')}` : ''}`, 2000));
        e.setFields([]);
        void this.deliver(guild, category, e, []);
    }
    async deliver(guild, category, embed, files) {
        const cfg = this.bot.settings.get(guild.id);
        if (!cfg.logging.enabled)
            return null;
        const channelId = cfg.logging.channels[category];
        if (!channelId)
            return null;
        const rowId = cfg.vault.enabled ? this.bot.vault.archive(guild.id, category, channelId, embed, files) : 0;
        const ch = guild.channels.cache.get(channelId);
        if (!ch || !ch.isSendable()) {
            if (cfg.vault.enabled)
                this.bot.vault.requestHeal(guild);
            return null;
        }
        if (!this.bucket.take(channelId).ok) {
            this.held.set(channelId, (this.held.get(channelId) ?? 0) + 1); // still archived in the vault, just not posted
            return null;
        }
        try {
            const n = this.held.get(channelId) ?? 0;
            if (n) {
                this.held.delete(channelId);
                void this.bot.keyed.run(`log:${channelId}`, () => ch.send({ embeds: [(0, ui_1.card)(this.bot, { emoji: 'info', title: 'Burst held back', color: 'neutral', thumb: false, desc: `${n} log entries during a burst were not posted to avoid flooding. They are kept in the vault archive.` })] }), 250).catch(() => undefined);
            }
            const msg = await this.bot.keyed.run(`log:${channelId}`, () => ch.send({ embeds: [embed], files }), 250);
            if (rowId)
                this.bot.vault.setMessage(rowId, msg.id);
            return msg;
        }
        catch (err) {
            log.debug(`log delivery failed in ${guild.id}/${category}: ${(0, util_1.errMsg)(err)}`);
            if (cfg.vault.enabled)
                this.bot.vault.requestHeal(guild);
            return null;
        }
    }
    alert(guild, category, o) {
        return this.send(guild, category, (0, ui_1.card)(this.bot, { color: 'security', ...o }), o.files, { key: `alert:${o.title ?? ''}`, ms: 5000 });
    }
    async messageDelete(m) {
        if (!m.guild || m.author?.bot || this.isIgnored(m.guild.id, m.channelId))
            return;
        const files = [...m.attachments.values()].map((a) => a.name).slice(0, 8);
        await this.send(m.guild, 'message', (0, ui_1.card)(this.bot, {
            emoji: 'trash', title: 'Message deleted', color: 'danger', thumb: false,
            desc: m.content ? (0, util_1.clip)(m.content, 1800) : '*Content was not cached.*',
            fields: [
                { name: 'Author', value: m.author ? `<@${m.author.id}> \`${m.author.id}\`` : 'Unknown', inline: true },
                { name: 'Channel', value: `<#${m.channelId}>`, inline: true },
                ...(files.length ? [{ name: 'Attachments', value: files.join('\n') }] : []),
            ],
        }), [], { key: `del:${m.channelId}`, ms: 3000 });
    }
    async messageUpdate(oldM, newM) {
        if (!newM.guild || newM.author?.bot || this.isIgnored(newM.guild.id, newM.channelId))
            return;
        if (oldM.content === newM.content || newM.content == null)
            return;
        await this.send(newM.guild, 'message', (0, ui_1.card)(this.bot, {
            emoji: 'logs', title: 'Message edited', color: 'info', thumb: false, desc: `[Jump to message](${newM.url})`,
            fields: [
                { name: 'Before', value: oldM.content ? (0, util_1.clip)(oldM.content, 1000) : '*not cached*' },
                { name: 'After', value: (0, util_1.clip)(newM.content, 1000) },
                { name: 'Author', value: newM.author ? `<@${newM.author.id}>` : 'Unknown', inline: true },
                { name: 'Channel', value: `<#${newM.channelId}>`, inline: true },
            ],
        }));
    }
    async bulkDelete(messages, guild, channelId) {
        if (this.isIgnored(guild.id, channelId))
            return;
        const lines = [...messages.values()]
            .sort((a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0))
            .map((m) => `[${m.createdAt?.toISOString() ?? '?'}] ${m.author?.tag ?? 'unknown'} (${m.author?.id ?? '?'}): ${m.content ?? '(not cached)'}`);
        await this.send(guild, 'message', (0, ui_1.card)(this.bot, {
            emoji: 'trash', title: 'Bulk delete', color: 'danger', thumb: false,
            desc: `${(0, util_1.plural)(messages.size, 'message')} deleted in <#${channelId}>. Full list attached.`,
        }), [new discord_js_1.AttachmentBuilder(Buffer.from(lines.join('\n') || 'no cached messages', 'utf8'), { name: 'bulk-delete.txt' })]);
    }
    async memberJoin(m) {
        await this.send(m.guild, 'member', (0, ui_1.card)(this.bot, {
            emoji: 'user', title: m.user.bot ? 'Bot joined' : 'Member joined', color: 'success', thumb: m.user.displayAvatarURL({ size: 128 }),
            desc: `<@${m.id}> \`${m.user.tag}\``,
            fields: [
                { name: 'Account created', value: (0, util_1.ts)(m.user.createdTimestamp), inline: true },
                { name: 'Members', value: m.guild.memberCount.toLocaleString('en-US'), inline: true },
            ],
        }), [], { key: 'join', ms: 3000, sample: m.user.tag });
    }
    async memberLeave(m) {
        const roles = m.roles?.cache.filter((r) => r.id !== m.guild.id).map((r) => `<@&${r.id}>`).join(' ');
        await this.send(m.guild, 'member', (0, ui_1.card)(this.bot, {
            emoji: 'kick', title: 'Member left', color: 'warning', thumb: m.user.displayAvatarURL({ size: 128 }),
            desc: `<@${m.id}> \`${m.user.tag}\``,
            fields: [
                { name: 'Joined', value: m.joinedTimestamp ? (0, util_1.ts)(m.joinedTimestamp) : 'unknown', inline: true },
                { name: 'Roles', value: roles || 'none', inline: true },
            ],
        }), [], { key: 'leave', ms: 3000, sample: m.user.tag });
    }
    async memberUpdate(o, n) {
        if (o.partial || o.nickname === n.nickname)
            return;
        await this.send(n.guild, 'member', (0, ui_1.card)(this.bot, {
            emoji: 'user', title: 'Nickname changed', color: 'info', thumb: false, desc: `<@${n.id}>`,
            fields: [{ name: 'Before', value: o.nickname ?? '*none*', inline: true }, { name: 'After', value: n.nickname ?? '*none*', inline: true }],
        }));
    }
    async voice(o, n) {
        if (o.channelId === n.channelId || !n.guild || n.member?.user.bot)
            return;
        const text = !o.channelId ? `joined <#${n.channelId}>` : !n.channelId ? `left <#${o.channelId}>` : `moved <#${o.channelId}> → <#${n.channelId}>`;
        await this.send(n.guild, 'voice', (0, ui_1.card)(this.bot, { emoji: 'ping', title: 'Voice activity', color: 'info', thumb: false, desc: `<@${n.id}> ${text}` }));
    }
    /** Mirrors human-made server/mod changes (with the executor) into the right log channel. */
    async audit(e, guild) {
        if (e.executorId === this.bot.user?.id)
            return;
        const s = AUDIT_STYLE[e.action];
        if (!s)
            return;
        const changes = e.changes.slice(0, 8).map(fmtChange).join('\n');
        await this.send(guild, s.cat, (0, ui_1.card)(this.bot, {
            emoji: s.emoji, title: s.title, color: s.color, thumb: false,
            desc: changes || undefined,
            fields: [
                { name: 'By', value: e.executorId ? `<@${e.executorId}>` : 'Unknown', inline: true },
                { name: 'Target', value: e.targetId ? `\`${e.targetId}\`` : 'n/a', inline: true },
                ...(e.reason ? [{ name: 'Reason', value: (0, util_1.clip)(e.reason, 500) }] : []),
            ],
        }), [], { key: `audit:${e.action}:${e.executorId}`, ms: 3000, sample: e.targetId ?? undefined });
    }
}
exports.LogService = LogService;
//# sourceMappingURL=service.js.map