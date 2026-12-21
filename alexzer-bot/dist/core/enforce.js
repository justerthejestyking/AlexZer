"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.enforce = enforce;
const metrics_1 = require("./metrics");
const util_1 = require("./util");
const ICON = { scam: 'scam', iplogger: 'scam', spam: 'spam', mentions: 'spam', automod: 'automod', invite: 'automod' };
const TITLE = {
    scam: 'Scam link blocked', iplogger: 'IP-logger link blocked', spam: 'Spam stopped', mentions: 'Mass ping stopped', automod: 'AutoMod', invite: 'Invite blocked',
};
async function deleteBurst(bot, guild, items, skip) {
    const byChannel = new Map();
    for (const it of items) {
        if (it.id === skip)
            continue;
        const arr = byChannel.get(it.channelId) ?? [];
        arr.push(it.id);
        byChannel.set(it.channelId, arr);
    }
    bot.msgs.markIntentional(items.map((i) => i.id));
    await Promise.allSettled([...byChannel].map(([cid, ids]) => {
        const ch = guild.channels.cache.get(cid);
        if (!ch || !('bulkDelete' in ch))
            return undefined;
        return ids.length > 1 ? ch.bulkDelete(ids, true) : ch.messages.delete(ids[0]);
    }));
}
/**
 * Parallel neutralisation: the message delete, the burst clean-up and the punishment are fired at the same
 * moment instead of one after another; bookkeeping (case + log) happens afterwards and never blocks them.
 */
async function enforce(bot, m, v, t0) {
    const guild = m.guild;
    bot.msgs.markIntentional([m.id]);
    const tasks = [m.delete().catch(() => undefined)];
    if (v.burst && v.burst.length > 1)
        tasks.push(deleteBurst(bot, guild, v.burst, m.id));
    if (m.member && v.action !== 'delete')
        tasks.push(bot.mod.applyAction(guild, m.member, v.action, v.reason, v.minutes ?? 10, true));
    await Promise.allSettled(tasks);
    bot.metrics.record(`neutralize.${v.kind}`, (0, metrics_1.nowMs)() - t0);
    void bot.logs.alert(guild, 'security', {
        emoji: ICON[v.kind], title: TITLE[v.kind], color: v.severity === 'high' ? 'security' : 'warning',
        desc: `<@${m.author.id}> in <#${m.channelId}>\n${(0, util_1.clip)(v.reason, 300)}`,
        fields: [{ name: 'Action', value: v.action, inline: true }, { name: 'Neutralised in', value: `${((0, metrics_1.nowMs)() - t0).toFixed(0)} ms`, inline: true }],
    });
}
//# sourceMappingURL=enforce.js.map