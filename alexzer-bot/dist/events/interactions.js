"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const access_1 = require("../core/access");
const ctx_1 = require("../core/ctx");
const logger_1 = require("../core/logger");
const metrics_1 = require("../core/metrics");
const ui_1 = require("../core/ui");
const util_1 = require("../core/util");
const types_1 = require("../types");
const log = (0, logger_1.createLogger)('interaction');
function denied(bot, cmd, i) {
    const a = bot.access;
    if (a.isBotOwner(i.user.id))
        return null;
    const m = cmd.meta;
    if (m.access === 'owner')
        return 'This command is only for the bot owner.';
    if (m.access === 'ownerlevel' && !a.isOwnerLevel(i.guild, i.user.id))
        return 'Only the server owner can do this (extra owners cannot).';
    if (m.access === 'security' && !a.canConfigure(i.guild, i.user.id))
        return 'Only the server owner and extra owners can change protections.';
    if (m.perms && !i.memberPermissions.has(m.perms) && !a.permitted(i.guild, i.member, cmd.data.name))
        return `You need the **${(0, access_1.permNames)(m.perms).join(', ')}** permission, or a permit for this command.`;
    if (m.botPerms) {
        const have = i.guild.members.me?.permissions;
        if (!have?.has(m.botPerms))
            return `I am missing **${(0, access_1.permNames)(m.botPerms & ~(have?.bitfield ?? 0n)).join(', ')}**. Give me Administrator or those permissions.`;
    }
    return null;
}
async function runCommand(bot, i) {
    const cmd = bot.commands.get(i.commandName);
    if (!cmd)
        return;
    if (!i.inCachedGuild()) {
        await i.reply({ embeds: [ui_1.ui.fail(bot, 'AlexZer commands only work inside a server.')], flags: discord_js_1.MessageFlags.Ephemeral });
        return;
    }
    const lim = bot.limiter.check(i.user.id, cmd.data.name, cmd.meta.cooldown ?? 3, bot.access.isBotOwner(i.user.id));
    if (!lim.ok) {
        await i.reply({ embeds: [ui_1.ui.warn(bot, lim.reason === 'penalty' ? `You are sending commands too fast. Try again ${(0, util_1.ts)(Date.now() + lim.retryAfterMs)}.` : `Slow down. Try again ${(0, util_1.ts)(Date.now() + lim.retryAfterMs)}.`)], flags: discord_js_1.MessageFlags.Ephemeral });
        return;
    }
    const why = denied(bot, cmd, i);
    if (why) {
        await i.reply({ embeds: [ui_1.ui.fail(bot, why)], flags: discord_js_1.MessageFlags.Ephemeral });
        return;
    }
    const t0 = (0, metrics_1.nowMs)();
    try {
        await cmd.execute((0, ctx_1.makeCtx)(bot, i, cmd));
    }
    catch (err) {
        const ref = (0, util_1.refId)();
        log.error(`/${i.commandName} failed (ref ${ref}) in ${i.guildId}: ${(0, util_1.errMsg)(err)}`, err);
        const hint = /Missing Permissions|50013/.test((0, util_1.errMsg)(err)) ? 'I am missing permissions or my role is too low in the role list.' : 'Something went wrong.';
        const reply = { embeds: [ui_1.ui.fail(bot, `${hint} Reference \`${ref}\`.`)], flags: discord_js_1.MessageFlags.Ephemeral };
        await (i.deferred || i.replied ? i.followUp(reply) : i.reply(reply)).catch(() => undefined);
    }
    finally {
        bot.metrics.record(`command.${i.commandName}`, (0, metrics_1.nowMs)() - t0);
        if (cmd.meta.category === 'security' || cmd.meta.category === 'server') {
            const sub = i.options.getSubcommand(false);
            void bot.logs.send(i.guild, 'security', (0, ui_1.card)(bot, { emoji: 'info', title: 'Configuration command used', color: 'info', thumb: false, desc: `<@${i.user.id}> ran \`/${i.commandName}${sub ? ` ${sub}` : ''}\`` }), [], { key: `cfg:${i.user.id}`, ms: 5000 });
        }
    }
}
async function runAutocomplete(bot, i) {
    const cmd = bot.commands.get(i.commandName);
    if (cmd?.autocomplete)
        await cmd.autocomplete(i, bot).catch(() => undefined);
}
exports.events = [
    (0, types_1.on)(discord_js_1.Events.InteractionCreate, async (bot, i) => {
        if (i.isChatInputCommand())
            return runCommand(bot, i);
        if (i.isAutocomplete())
            return runAutocomplete(bot, i);
        if (i.isUserContextMenuCommand()) {
            const c = bot.contextMenus.get(i.commandName);
            if (!c || !i.inCachedGuild())
                return;
            if (!bot.access.isBotOwner(i.user.id) && !i.memberPermissions.has(c.perms) && !bot.access.permitted(i.guild, i.member, c.data.name.toLowerCase().replace(/\s+/g, '-'))) {
                await i.reply({ embeds: [ui_1.ui.fail(bot, `You need the **${(0, access_1.permNames)(c.perms).join(', ')}** permission.`)], flags: discord_js_1.MessageFlags.Ephemeral });
                return;
            }
            await c.execute(bot, i).catch(async (err) => {
                log.error(`context menu ${i.commandName} failed: ${(0, util_1.errMsg)(err)}`);
                await (i.deferred || i.replied ? i.followUp : i.reply).call(i, { embeds: [ui_1.ui.fail(bot, 'That action failed. Check my permissions and role position.')], flags: discord_js_1.MessageFlags.Ephemeral }).catch(() => undefined);
            });
            return;
        }
        if (i.isMessageComponent() || i.isModalSubmit()) {
            const parts = i.customId.split(':');
            const handler = bot.components.get(parts[0]);
            if (!handler)
                return;
            const lim = bot.limiter.check(i.user.id, `c:${parts[0]}`, 1, bot.access.isBotOwner(i.user.id));
            if (!lim.ok) {
                await i.reply({ embeds: [ui_1.ui.warn(bot, 'Slow down a little.')], flags: discord_js_1.MessageFlags.Ephemeral }).catch(() => undefined);
                return;
            }
            await handler(bot, i, parts).catch(async (err) => {
                log.error(`component ${i.customId} failed: ${(0, util_1.errMsg)(err)}`);
                const r = { embeds: [(0, ui_1.card)(bot, { emoji: 'error', title: 'That did not work', color: 'danger', thumb: false, desc: 'Please try again, or ask an admin to check my permissions.' })], flags: discord_js_1.MessageFlags.Ephemeral };
                await (i.deferred || i.replied ? i.followUp(r) : i.reply(r)).catch(() => undefined);
            });
        }
    }),
];
//# sourceMappingURL=interactions.js.map