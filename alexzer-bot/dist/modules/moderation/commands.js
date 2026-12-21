"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.contextMenus = exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const perms_1 = require("../../core/perms");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const service_1 = require("./service");
const reasonOf = (ctx) => ctx.i.options.getString('reason') ?? 'No reason provided';
const reasonOpt = (o) => o.setName('reason').setDescription('Why').setMaxLength(300);
const userOpt = (desc) => (o) => o.setName('user').setDescription(desc).setRequired(true);
/** Resolves the target as a member and applies the role-hierarchy rules; returns an error string on failure. */
function target(ctx) {
    const m = ctx.i.options.getMember('user');
    if (!m)
        return 'That user is not in this server.';
    return ctx.bot.access.hierarchy(ctx.guild, ctx.member, m) ?? m;
}
const caseFields = (c, extra = []) => [
    { name: 'Member', value: `<@${c.user_id}>`, inline: true },
    { name: 'Moderator', value: `<@${c.mod_id}>`, inline: true },
    { name: 'Case', value: `#${c.case_no}`, inline: true },
    { name: 'Reason', value: (0, util_1.clip)(c.reason ?? 'No reason provided', 400) },
    ...extra,
];
const ban = {
    data: (0, builders_1.slash)('ban', 'Ban a member, optionally only for a while')
        .addUserOption(userOpt('Who to ban')).addStringOption(reasonOpt)
        .addStringOption((o) => o.setName('duration').setDescription('Temporary ban, e.g. 7d or 12h').setMaxLength(12))
        .addIntegerOption((o) => o.setName('delete_days').setDescription('Also delete their messages from the last N days').setMinValue(0).setMaxValue(7)),
    meta: { category: 'moderation', emoji: 'ban', color: 'danger', perms: perms_1.P.BanMembers, botPerms: perms_1.P.BanMembers, cooldown: 2, usage: ['/ban user:@user reason:raiding', '/ban user:@user duration:7d'] },
    async execute(ctx) {
        const user = ctx.i.options.getUser('user', true);
        const raw = ctx.i.options.getString('duration');
        const dur = raw ? (0, util_1.parseDuration)(raw) : null;
        if (raw && !dur)
            return ctx.fail('Duration must look like `30m`, `12h` or `7d`.');
        const member = ctx.i.options.getMember('user');
        if (member) {
            const err = ctx.bot.access.hierarchy(ctx.guild, ctx.member, member);
            if (err)
                return ctx.fail(err);
        }
        else if (user.id === ctx.i.user.id)
            return ctx.fail('You cannot ban yourself.');
        if (!ctx.bot.nuke.staffAllowed(ctx.guild, ctx.member.id, 'memberBan'))
            return ctx.fail('You hit the ban limit for this period. Ask the server owner to raise it or wait a little.');
        await ctx.defer();
        const c = await ctx.bot.mod.ban(ctx.guild, user, ctx.i.user.id, reasonOf(ctx), { deleteSeconds: (ctx.i.options.getInteger('delete_days') ?? 0) * 86_400, durationMs: dur ?? undefined });
        return ctx.card({ title: dur ? 'Member temp-banned' : 'Member banned', desc: `**${user.tag}** is gone.`, fields: caseFields(c, c.expires_at ? [{ name: 'Unbans', value: (0, util_1.ts)(c.expires_at), inline: true }] : []) });
    },
};
const unban = {
    data: (0, builders_1.slash)('unban', 'Lift a ban').addStringOption((o) => o.setName('user_id').setDescription('ID of the banned user').setRequired(true)).addStringOption(reasonOpt),
    meta: { category: 'moderation', emoji: 'unlock', color: 'success', perms: perms_1.P.BanMembers, botPerms: perms_1.P.BanMembers, usage: ['/unban user_id:123456789012345678'] },
    async execute(ctx) {
        const id = ctx.i.options.getString('user_id', true).trim();
        if (!util_1.SNOWFLAKE.test(id))
            return ctx.fail('That is not a valid user ID.');
        await ctx.defer();
        try {
            const c = await ctx.bot.mod.unban(ctx.guild, id, ctx.i.user.id, reasonOf(ctx));
            return ctx.card({ title: 'Member unbanned', fields: caseFields(c) });
        }
        catch (err) {
            return ctx.fail(/Unknown Ban|10026/.test((0, util_1.errMsg)(err)) ? 'That user is not banned.' : `Could not unban: ${(0, util_1.errMsg)(err)}`);
        }
    },
};
const kick = {
    data: (0, builders_1.slash)('kick', 'Kick a member').addUserOption(userOpt('Who to kick')).addStringOption(reasonOpt),
    meta: { category: 'moderation', emoji: 'kick', color: 'mod', perms: perms_1.P.KickMembers, botPerms: perms_1.P.KickMembers, usage: ['/kick user:@user reason:spam'] },
    async execute(ctx) {
        const m = target(ctx);
        if (typeof m === 'string')
            return ctx.fail(m);
        if (!ctx.bot.nuke.staffAllowed(ctx.guild, ctx.member.id, 'memberKick'))
            return ctx.fail('You hit the kick limit for this period.');
        await ctx.defer();
        const c = await ctx.bot.mod.kick(m, ctx.i.user.id, reasonOf(ctx));
        return ctx.card({ title: 'Member kicked', desc: `**${m.user.tag}** was kicked.`, fields: caseFields(c) });
    },
};
const timeout = {
    data: (0, builders_1.slash)('timeout', 'Mute a member for a while')
        .addUserOption(userOpt('Who to time out')).addStringOption((o) => o.setName('duration').setDescription('e.g. 10m, 2h, 1d (max 28d)').setRequired(true).setMaxLength(12)).addStringOption(reasonOpt),
    meta: { category: 'moderation', emoji: 'timeout', color: 'warning', perms: perms_1.P.ModerateMembers, botPerms: perms_1.P.ModerateMembers, usage: ['/timeout user:@user duration:30m reason:calm down'] },
    async execute(ctx) {
        const m = target(ctx);
        if (typeof m === 'string')
            return ctx.fail(m);
        const ms = (0, util_1.parseDuration)(ctx.i.options.getString('duration', true));
        if (!ms)
            return ctx.fail('Duration must look like `10m`, `2h` or `1d`.');
        await ctx.defer();
        const c = await ctx.bot.mod.timeout(m, ms, ctx.i.user.id, reasonOf(ctx));
        return ctx.card({ title: 'Member timed out', desc: `**${m.user.tag}** is muted for ${(0, util_1.formatDuration)(Math.min(ms, 28 * 86_400_000))}.`, fields: caseFields(c, c.expires_at ? [{ name: 'Ends', value: (0, util_1.ts)(c.expires_at), inline: true }] : []) });
    },
};
const untimeout = {
    data: (0, builders_1.slash)('untimeout', 'Remove a timeout').addUserOption(userOpt('Who')).addStringOption(reasonOpt),
    meta: { category: 'moderation', emoji: 'unlock', color: 'success', perms: perms_1.P.ModerateMembers, botPerms: perms_1.P.ModerateMembers, usage: ['/untimeout user:@user'] },
    async execute(ctx) {
        const m = ctx.i.options.getMember('user');
        if (!m)
            return ctx.fail('That user is not in this server.');
        await ctx.defer();
        const c = await ctx.bot.mod.untimeout(m, ctx.i.user.id, reasonOf(ctx));
        return ctx.card({ title: 'Timeout removed', fields: caseFields(c) });
    },
};
const warn = {
    data: (0, builders_1.slash)('warn', 'Warn a member (warnings can trigger automatic punishments)').addUserOption(userOpt('Who to warn')).addStringOption((o) => reasonOpt(o).setRequired(true)),
    meta: { category: 'moderation', emoji: 'warn', color: 'warning', perms: perms_1.P.ModerateMembers, usage: ['/warn user:@user reason:advertising'] },
    async execute(ctx) {
        const m = target(ctx);
        if (typeof m === 'string')
            return ctx.fail(m);
        await ctx.defer();
        const r = await ctx.bot.mod.warn(m, ctx.i.user.id, reasonOf(ctx));
        return ctx.card({
            title: 'Member warned', desc: `**${m.user.tag}** now has ${(0, util_1.plural)(r.count, 'active warning')}.${r.auto ? `\nAutomatic **${service_1.CASE_STYLE[r.auto.type].label.toLowerCase()}** triggered (case #${r.auto.case_no}).` : ''}`,
            fields: caseFields(r.case),
        });
    },
};
const warnings = {
    data: (0, builders_1.slash)('warnings', "Show a member's active warnings").addUserOption(userOpt('Whose warnings')),
    meta: { category: 'moderation', emoji: 'warn', color: 'warning', perms: perms_1.P.ModerateMembers, usage: ['/warnings user:@user'] },
    async execute(ctx) {
        const u = ctx.i.options.getUser('user', true);
        const list = ctx.bot.mod.activeWarns(ctx.guild.id, u.id);
        return ctx.card({ title: `${u.username}: ${(0, util_1.plural)(list.length, 'active warning')}`, desc: list.map((c) => `**#${c.case_no}** ${(0, util_1.ts)(c.created_at, 'd')} by <@${c.mod_id}>: ${(0, util_1.clip)(c.reason ?? 'No reason', 120)}`).join('\n') || 'A clean record.', thumb: u.displayAvatarURL({ size: 128 }), ephemeral: false });
    },
};
const clearwarns = {
    data: (0, builders_1.slash)('clearwarns', 'Clear warnings').addUserOption(userOpt('Whose warnings')).addIntegerOption((o) => o.setName('case').setDescription('Only this case number').setMinValue(1)),
    meta: { category: 'moderation', emoji: 'unlock', color: 'success', perms: perms_1.P.ModerateMembers, usage: ['/clearwarns user:@user', '/clearwarns user:@user case:12'] },
    async execute(ctx) {
        const u = ctx.i.options.getUser('user', true);
        const no = ctx.i.options.getInteger('case');
        const n = no
            ? ctx.bot.db.run("UPDATE cases SET active = 0 WHERE guild_id = ? AND user_id = ? AND case_no = ? AND type = 'warn' AND active = 1", ctx.guild.id, u.id, no).changes
            : ctx.bot.db.run("UPDATE cases SET active = 0 WHERE guild_id = ? AND user_id = ? AND type = 'warn' AND active = 1", ctx.guild.id, u.id).changes;
        return ctx.ok(n ? `Cleared ${(0, util_1.plural)(n, 'warning')} for **${u.tag}**.` : 'There was nothing to clear.', false);
    },
};
const caseCmd = (0, builders_1.group)('case', 'Look up and edit moderation cases', { category: 'moderation', emoji: 'logs', color: 'info', perms: perms_1.P.ModerateMembers, usage: ['/case view number:5', '/case reason number:5 text:updated reason'] }, [
    { name: 'view', description: 'Show one case', build: (s) => s.addIntegerOption((o) => o.setName('number').setDescription('Case number').setRequired(true).setMinValue(1)),
        async run(ctx) {
            const c = ctx.bot.mod.getCase(ctx.guild.id, ctx.i.options.getInteger('number', true));
            return c ? ctx.send({ embeds: [ctx.bot.mod.caseEmbed(c)], ephemeral: false }) : ctx.fail('No case with that number.');
        } },
    { name: 'reason', description: 'Edit the reason (also edits the log message)', build: (s) => s.addIntegerOption((o) => o.setName('number').setDescription('Case number').setRequired(true).setMinValue(1)).addStringOption((o) => o.setName('text').setDescription('New reason').setRequired(true).setMaxLength(300)),
        async run(ctx) {
            const c = ctx.bot.mod.getCase(ctx.guild.id, ctx.i.options.getInteger('number', true));
            if (!c)
                return ctx.fail('No case with that number.');
            await ctx.bot.mod.editReason(ctx.guild, c, ctx.i.options.getString('text', true));
            return ctx.ok(`Case #${c.case_no} updated.`);
        } },
    { name: 'history', description: "A member's recent cases", build: (s) => s.addUserOption(userOpt('Whose history')),
        async run(ctx) {
            const u = ctx.i.options.getUser('user', true);
            const list = ctx.bot.mod.cases(ctx.guild.id, u.id, 12);
            return ctx.card({ title: `${u.username}: case history`, thumb: u.displayAvatarURL({ size: 128 }), desc: list.map((c) => `**#${c.case_no}** ${service_1.CASE_STYLE[c.type].label} ${(0, util_1.ts)(c.created_at, 'd')}: ${(0, util_1.clip)(c.reason ?? 'No reason', 90)}`).join('\n') || 'No cases.' });
        } },
]);
const purge = {
    data: (0, builders_1.slash)('purge', 'Delete recent messages in bulk')
        .addIntegerOption((o) => o.setName('amount').setDescription('How many (2-100)').setRequired(true).setMinValue(2).setMaxValue(100))
        .addUserOption((o) => o.setName('user').setDescription('Only this member'))
        .addBooleanOption((o) => o.setName('bots').setDescription('Only bot messages')),
    meta: { category: 'moderation', emoji: 'trash', color: 'danger', perms: perms_1.P.ManageMessages, botPerms: perms_1.P.ManageMessages, cooldown: 5, usage: ['/purge amount:50', '/purge amount:30 user:@spammer'] },
    async execute(ctx) {
        const ch = ctx.i.channel;
        if (!ch || !('bulkDelete' in ch))
            return ctx.fail('I cannot purge this kind of channel.');
        if (ctx.bot.vault.isVaultChannel(ctx.guild.id, ch.id))
            return ctx.fail('This is a protected log channel. The Log Vault does not allow its messages to be deleted.');
        const n = ctx.i.options.getInteger('amount', true);
        const user = ctx.i.options.getUser('user');
        const bots = ctx.i.options.getBoolean('bots');
        await ctx.defer(true);
        const fetched = await ch.messages.fetch({ limit: 100 });
        const picked = [...fetched.values()].filter((m) => (!user || m.author.id === user.id) && (!bots || m.author.bot)).slice(0, n);
        if (picked.length < 2)
            return ctx.fail('Not enough matching messages from the last 14 days.');
        ctx.bot.msgs.markIntentional(picked.map((m) => m.id));
        const done = await ch.bulkDelete(picked, true);
        return ctx.ok(`Deleted ${(0, util_1.plural)(done.size, 'message')}.`);
    },
};
const slowmode = {
    data: (0, builders_1.slash)('slowmode', 'Set the slowmode of a channel').addIntegerOption((o) => o.setName('seconds').setDescription('0 turns it off (max 21600)').setRequired(true).setMinValue(0).setMaxValue(21_600))
        .addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(discord_js_1.ChannelType.GuildText, discord_js_1.ChannelType.GuildAnnouncement)),
    meta: { category: 'moderation', emoji: 'clock', color: 'info', perms: perms_1.P.ManageChannels, botPerms: perms_1.P.ManageChannels, usage: ['/slowmode seconds:10'] },
    async execute(ctx) {
        const ch = ctx.i.options.getChannel('channel') ?? ctx.i.channel;
        if (!ch || !('setRateLimitPerUser' in ch))
            return ctx.fail('That channel does not support slowmode.');
        const s = ctx.i.options.getInteger('seconds', true);
        await ch.setRateLimitPerUser(s, `Slowmode by ${ctx.i.user.tag}`);
        return ctx.ok(s ? `Slowmode in <#${ch.id}> is now **${s}s**.` : `Slowmode in <#${ch.id}> is off.`, false);
    },
};
const lock = {
    data: (0, builders_1.slash)('lock', 'Lock a channel so members cannot talk (restores exactly on unlock)')
        .addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(discord_js_1.ChannelType.GuildText, discord_js_1.ChannelType.GuildAnnouncement, discord_js_1.ChannelType.GuildForum))
        .addStringOption((o) => o.setName('duration').setDescription('Unlock automatically after, e.g. 30m').setMaxLength(12)).addStringOption(reasonOpt),
    meta: { category: 'moderation', emoji: 'lock', color: 'warning', perms: perms_1.P.ManageChannels, botPerms: perms_1.P.ManageChannels, usage: ['/lock', '/lock duration:15m reason:cooling off'] },
    async execute(ctx) {
        const ch = ctx.i.options.getChannel('channel') ?? ctx.i.channel;
        const raw = ctx.i.options.getString('duration');
        const ms = raw ? (0, util_1.parseDuration)(raw) : null;
        if (raw && !ms)
            return ctx.fail('Duration must look like `30m` or `2h`.');
        if (!ch || ctx.bot.vault.isVaultChannel(ctx.guild.id, ch.id))
            return ctx.fail('That channel cannot be locked.');
        const full = ctx.guild.channels.cache.get(ch.id);
        if (!full || !(await ctx.bot.antiraid.lock(full, ctx.i.user.id, reasonOf(ctx), ms ? Date.now() + ms : null)))
            return ctx.fail('That channel cannot be locked.');
        return ctx.ok(`<#${ch.id}> is locked${ms ? ` for ${(0, util_1.formatDuration)(ms)}` : ''}. Use /unlock to open it.`, false);
    },
};
const unlock = {
    data: (0, builders_1.slash)('unlock', 'Unlock a channel').addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(discord_js_1.ChannelType.GuildText, discord_js_1.ChannelType.GuildAnnouncement, discord_js_1.ChannelType.GuildForum)),
    meta: { category: 'moderation', emoji: 'unlock', color: 'success', perms: perms_1.P.ManageChannels, botPerms: perms_1.P.ManageChannels, usage: ['/unlock'] },
    async execute(ctx) {
        const ch = ctx.i.options.getChannel('channel') ?? ctx.i.channel;
        const full = ch ? ctx.guild.channels.cache.get(ch.id) : undefined;
        if (!full || !(await ctx.bot.antiraid.unlock(full)))
            return ctx.fail('That channel cannot be unlocked.');
        return ctx.ok(`<#${full.id}> is unlocked and its old permissions are back.`, false);
    },
};
const quarantine = (0, builders_1.group)('quarantine', 'Strip a member into the Quarantine role (and give everything back later)', { category: 'moderation', emoji: 'lock', color: 'danger', perms: perms_1.P.ManageRoles, botPerms: perms_1.P.ManageRoles, usage: ['/quarantine add user:@user', '/quarantine release user:@user'] }, [
    { name: 'add', description: 'Quarantine a member', build: (s) => s.addUserOption(userOpt('Who')).addStringOption(reasonOpt),
        async run(ctx) {
            const m = target(ctx);
            if (typeof m === 'string')
                return ctx.fail(m);
            await ctx.defer();
            try {
                const c = await ctx.bot.mod.quarantine(m, ctx.i.user.id, reasonOf(ctx));
                return ctx.card({ title: 'Member quarantined', fields: caseFields(c) });
            }
            catch (e) {
                return ctx.fail((0, util_1.errMsg)(e));
            }
        } },
    { name: 'release', description: 'Give a quarantined member their roles back', build: (s) => s.addUserOption(userOpt('Who')),
        async run(ctx) {
            const m = ctx.i.options.getMember('user');
            if (!m)
                return ctx.fail('That user is not in this server.');
            await ctx.defer();
            const c = await ctx.bot.mod.release(m, ctx.i.user.id, 'Released from quarantine');
            return ctx.card({ title: 'Member released', fields: caseFields(c) });
        } },
]);
exports.commands = [ban, unban, kick, timeout, untimeout, warn, warnings, clearwarns, caseCmd, purge, slowmode, lock, unlock, quarantine];
/** Right-click a member > Apps: one-tap moderation. Reasons can be added later with /case reason. */
const quick = (name, perms, run) => ({
    data: new discord_js_1.ContextMenuCommandBuilder().setName(name).setType(discord_js_1.ApplicationCommandType.User).setContexts(discord_js_1.InteractionContextType.Guild),
    perms,
    async execute(bot, i) {
        const m = i.targetMember;
        if (!m) {
            await i.reply({ embeds: [ui_1.ui.fail(bot, 'That user is not in this server.')], flags: 64 });
            return;
        }
        const err = bot.access.hierarchy(i.guild, i.member, m);
        if (err) {
            await i.reply({ embeds: [ui_1.ui.fail(bot, err)], flags: 64 });
            return;
        }
        await i.deferReply({ flags: 64 });
        await i.editReply({ embeds: [ui_1.ui.ok(bot, await run({ bot, i, m }))] });
    },
});
exports.contextMenus = [
    quick('Timeout 1 hour', perms_1.P.ModerateMembers, async ({ bot, i, m }) => { const c = await bot.mod.timeout(m, 3_600_000, i.user.id, 'Quick action'); return `**${m.user.tag}** timed out for 1 hour (case #${c.case_no}). Add a reason with \`/case reason\`.`; }),
    quick('Kick member', perms_1.P.KickMembers, async ({ bot, i, m }) => { if (!bot.nuke.staffAllowed(i.guild, i.user.id, 'memberKick'))
        return 'You hit the kick limit for this period.'; const c = await bot.mod.kick(m, i.user.id, 'Quick action'); return `**${m.user.tag}** kicked (case #${c.case_no}).`; }),
    quick('Ban member', perms_1.P.BanMembers, async ({ bot, i, m }) => { if (!bot.nuke.staffAllowed(i.guild, i.user.id, 'memberBan'))
        return 'You hit the ban limit for this period.'; const c = await bot.mod.ban(i.guild, m.user, i.user.id, 'Quick action'); return `**${m.user.tag}** banned (case #${c.case_no}).`; }),
    quick('Quarantine member', perms_1.P.ManageRoles, async ({ bot, i, m }) => { try {
        const c = await bot.mod.quarantine(m, i.user.id, 'Quick action');
        return `**${m.user.tag}** quarantined (case #${c.case_no}).`;
    }
    catch (e) {
        return (0, util_1.errMsg)(e);
    } }),
];
//# sourceMappingURL=commands.js.map