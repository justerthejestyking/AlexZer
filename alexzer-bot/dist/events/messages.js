"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const enforce_1 = require("../core/enforce");
const metrics_1 = require("../core/metrics");
const types_1 = require("../types");
exports.events = [
    /** The hot path: every guard decides synchronously, then enforcement fires all actions in parallel. */
    (0, types_1.on)(discord_js_1.Events.MessageCreate, async (bot, m) => {
        const t0 = (0, metrics_1.nowMs)();
        if (!m.inGuild() || m.system)
            return;
        if (m.webhookId) {
            const v = bot.antiscam.detect(m);
            if (v) {
                await Promise.allSettled([m.delete(), bot.fetchWebhook(m.webhookId).then((h) => h.delete('[AlexZer] webhook posted a scam link'))]);
                bot.metrics.record('neutralize.webhook', (0, metrics_1.nowMs)() - t0);
            }
            return;
        }
        if (m.author.bot) {
            bot.msgs.archive(m);
            return;
        }
        const member = m.member;
        if (member && !bot.access.quickTrusted(m.guild, m.author.id)) {
            const raid = bot.settings.get(m.guildId).antiRaid;
            let v = null;
            if (raid.honeypotChannelId === m.channelId && !bot.access.isStaff(member)) {
                v = { kind: 'spam', reason: 'Posted in the honeypot channel (bots and hacked accounts do this)', action: raid.honeypotAction, severity: 'high' };
            }
            v ??= bot.antiscam.detect(m) ?? bot.antispam.detect(m, member) ?? bot.automod.detect(m, member);
            if (v) {
                bot.metrics.record(`decision.${v.kind}`, (0, metrics_1.nowMs)() - t0);
                await (0, enforce_1.enforce)(bot, m, v, t0);
                return;
            }
            const links = bot.antiscam.shortenerLinks(m);
            if (links.length)
                void bot.antiscam.resolveAndEnforce(m, links, t0);
            const codes = bot.automod.inviteCodes(m);
            if (codes.length)
                void bot.automod.resolveInvites(m, codes, t0);
        }
        bot.msgs.archive(m);
    }),
    (0, types_1.on)(discord_js_1.Events.MessageUpdate, async (bot, oldM, newM) => {
        if (!newM.inGuild() || newM.partial || newM.author.bot)
            return;
        const t0 = (0, metrics_1.nowMs)();
        const member = newM.member;
        if (member && !bot.access.quickTrusted(newM.guild, newM.author.id)) {
            const v = bot.antiscam.detect(newM) ?? bot.automod.detect(newM, member);
            if (v) {
                bot.metrics.record(`decision.${v.kind}`, (0, metrics_1.nowMs)() - t0);
                await (0, enforce_1.enforce)(bot, newM, v, t0);
                return;
            }
        }
        bot.msgs.update(newM);
        void bot.logs.messageUpdate(oldM, newM);
    }),
    (0, types_1.on)(discord_js_1.Events.MessageDelete, async (bot, m) => {
        if (!m.guildId)
            return;
        if (bot.vault.isVaultChannel(m.guildId, m.channelId)) {
            await bot.vault.onMessagesDeleted(m.guildId, m.channelId, [m.id]);
            return;
        }
        void bot.logs.messageDelete(m);
        await bot.msgs.onDelete(m);
    }),
    (0, types_1.on)(discord_js_1.Events.MessageBulkDelete, async (bot, messages, channel) => {
        const guild = channel.guild;
        if (bot.vault.isVaultChannel(guild.id, channel.id)) {
            await bot.vault.onMessagesDeleted(guild.id, channel.id, [...messages.keys()]);
            return;
        }
        if (channel.type === discord_js_1.ChannelType.GuildText || channel.type === discord_js_1.ChannelType.GuildAnnouncement)
            void bot.logs.bulkDelete(messages, guild, channel.id);
        await bot.msgs.onBulk(messages, guild, channel.id);
    }),
];
//# sourceMappingURL=messages.js.map