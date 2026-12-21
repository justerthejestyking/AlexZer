"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeCtx = makeCtx;
const discord_js_1 = require("discord.js");
const ui_1 = require("./ui");
function makeCtx(bot, i, cmd) {
    const defaultEphemeral = cmd.meta.category !== 'moderation';
    const flagsFor = (e) => ((e ?? defaultEphemeral) ? discord_js_1.MessageFlags.Ephemeral : undefined);
    const send = async (r) => {
        const { ephemeral, ...rest } = r;
        if (i.deferred && !i.replied)
            return i.editReply(rest);
        if (i.replied || i.deferred)
            return i.followUp({ ...rest, flags: flagsFor(ephemeral) });
        return i.reply({ ...rest, flags: flagsFor(ephemeral) });
    };
    return {
        bot, i, cmd,
        guild: i.guild,
        member: i.member,
        get settings() { return bot.settings.get(i.guildId); },
        async defer(e) { if (!i.deferred && !i.replied)
            await i.deferReply({ flags: flagsFor(e) }); },
        send,
        ok: (text, e) => send({ embeds: [ui_1.ui.ok(bot, text)], ephemeral: e }),
        fail: (text) => send({ embeds: [ui_1.ui.fail(bot, text)], ephemeral: true }),
        card: (o) => {
            const { ephemeral, components, files, ...opts } = o;
            return send({ embeds: [(0, ui_1.card)(bot, { emoji: cmd.meta.emoji, color: cmd.meta.color, ...opts })], components, files, ephemeral });
        },
    };
}
//# sourceMappingURL=ctx.js.map