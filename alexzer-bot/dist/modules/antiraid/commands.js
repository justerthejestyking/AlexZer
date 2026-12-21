"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.components = exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const antiraid = (0, builders_1.group)('antiraid', 'Anti-Raid status, lockdown and cleanup (all settings: /config)', { category: 'security', emoji: 'raid', color: 'security', access: 'security', cooldown: 4, usage: ['/antiraid status', '/antiraid cleanup joined_minutes:30 action:ban dry_run:false'] }, [
    { name: 'status', description: 'Raid mode state and thresholds', async run(ctx) {
            const r = ctx.settings.antiRaid;
            return ctx.card({ title: 'Anti-Raid', thumb: 'raid', fields: [
                    { name: 'Raid mode', value: ctx.bot.antiraid.isActive(ctx.guild.id) ? `ACTIVE until ${(0, util_1.ts)(r.activeUntil)}` : 'off', inline: true },
                    { name: 'Trigger', value: `${r.joinThreshold} joins / ${r.windowSec}s`, inline: true }, { name: 'Action', value: r.action, inline: true },
                    { name: 'Scoring', value: `punish risk score >= ${r.minScore}; accounts older than ${r.safeAgeDays}d are never punished`, inline: false },
                    { name: 'Honeypot', value: r.honeypotChannelId ? `<#${r.honeypotChannelId}> (${r.honeypotAction})` : 'not set (pick a channel with /config set antiRaid.honeypotChannelId)' },
                ] });
        } },
    { name: 'end', description: 'End raid mode now', async run(ctx) {
            await ctx.defer(true);
            await ctx.bot.antiraid.deactivate(ctx.guild, `Ended by ${ctx.i.user.tag}.`);
            return ctx.ok('Raid mode ended.');
        } },
    { name: 'lockdown', description: 'Lock or unlock every public channel (exact permissions are restored)', build: (s) => s.addBooleanOption((o) => o.setName('enabled').setDescription('Lock or unlock').setRequired(true)).addIntegerOption((o) => o.setName('minutes').setDescription('Auto-unlock after (minutes)').setMinValue(1).setMaxValue(1440)),
        async run(ctx) {
            await ctx.defer(true);
            const on = ctx.i.options.getBoolean('enabled', true);
            const m = ctx.i.options.getInteger('minutes');
            const n = on ? await ctx.bot.antiraid.lockGuild(ctx.guild, ctx.i.user.id, m ?? null, 'Manual lockdown') : await ctx.bot.antiraid.unlockGuild(ctx.guild);
            return ctx.ok(on ? `Locked ${(0, util_1.plural)(n, 'channel')}${m ? ` for ${(0, util_1.formatDuration)(m * 60_000)}` : ''}.` : `Unlocked ${(0, util_1.plural)(n, 'channel')}.`);
        } },
    { name: 'cleanup', description: 'Remove raid accounts by filters (preview first)', build: (s) => s
            .addIntegerOption((o) => o.setName('joined_minutes').setDescription('Joined within the last N minutes').setMinValue(1).setMaxValue(10080))
            .addIntegerOption((o) => o.setName('younger_days').setDescription('Account younger than N days').setMinValue(1).setMaxValue(365))
            .addStringOption((o) => o.setName('name_contains').setDescription('Username contains this text').setMaxLength(32))
            .addBooleanOption((o) => o.setName('no_avatar').setDescription('Only accounts without an avatar'))
            .addStringOption((o) => o.setName('action').setDescription('Default kick').addChoices({ name: 'kick', value: 'kick' }, { name: 'ban', value: 'ban' }, { name: 'timeout', value: 'timeout' }))
            .addBooleanOption((o) => o.setName('dry_run').setDescription('Only preview (default true)')),
        async run(ctx) {
            const o = ctx.i.options;
            const f = { joinedWithinMs: (o.getInteger('joined_minutes') ?? 0) * 60_000 || undefined, youngerThanMs: (o.getInteger('younger_days') ?? 0) * 86_400_000 || undefined, contains: o.getString('name_contains') ?? undefined, noAvatar: o.getBoolean('no_avatar') ?? undefined };
            if (!f.joinedWithinMs && !f.youngerThanMs && !f.contains && !f.noAvatar)
                return ctx.fail('Give at least one filter.');
            await ctx.defer(true);
            const dry = o.getBoolean('dry_run') ?? true;
            const { matched, done } = await ctx.bot.antiraid.cleanup(ctx.guild, f, (o.getString('action') ?? 'kick'), dry);
            const list = matched.map((m) => `${m.id} ${m.user.tag} created ${m.user.createdAt.toISOString().slice(0, 10)} joined ${m.joinedAt?.toISOString().slice(0, 10) ?? '?'}`).join('\n');
            return ctx.send({ embeds: [ui_1.ui.info(ctx.bot, dry ? `Preview: **${(0, util_1.plural)(matched.length, 'member')}** match. Run again with \`dry_run:false\` to ${o.getString('action') ?? 'kick'} them.\n${(0, util_1.clip)(matched.slice(0, 10).map((m) => `<@${m.id}>`).join(' '), 600)}` : `Removed **${(0, util_1.plural)(done, 'member')}**.`)], files: matched.length ? [new discord_js_1.AttachmentBuilder(Buffer.from(list), { name: 'matched-members.txt' })] : [], ephemeral: true });
        } },
]);
exports.commands = [antiraid];
exports.components = {
    raid: async (bot, i) => {
        if (!i.inCachedGuild() || !i.isButton())
            return;
        if (!bot.access.canConfigure(i.guild, i.user.id)) {
            await i.reply({ embeds: [ui_1.ui.fail(bot, 'Only the server owner and extra owners can end raid mode.')], flags: 64 });
            return;
        }
        await i.deferUpdate();
        await bot.antiraid.deactivate(i.guild, `Ended by ${i.user.tag}.`);
        await i.editReply({ components: [] });
    },
};
//# sourceMappingURL=commands.js.map