"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.onOff = exports.rowOf = exports.ui = void 0;
exports.card = card;
exports.button = button;
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const util_1 = require("./util");
/** The one embed factory every command card goes through (consistent colours, animated icon, footer). */
function card(bot, o) {
    const e = new discord_js_1.EmbedBuilder().setColor(typeof o.color === 'number' ? o.color : config_1.Colors[o.color ?? 'brand']);
    const icon = o.emoji ? bot.icons.str(o.emoji) : '';
    if (o.title)
        e.setTitle((0, util_1.clip)(`${icon} ${o.title}`.trim(), 256));
    if (o.desc)
        e.setDescription((0, util_1.clip)(o.desc, 4000));
    if (o.fields?.length) {
        e.addFields(o.fields.slice(0, 25).map((f) => ({ name: (0, util_1.clip)(f.name || '\u200b', 256), value: (0, util_1.clip)(f.value || '—', 1024), inline: f.inline })));
    }
    if (o.thumb !== false) {
        let url;
        if (typeof o.thumb === 'string')
            url = o.thumb.startsWith('http') ? o.thumb : bot.icons.url(o.thumb);
        else if (o.emoji)
            url = bot.icons.url(o.emoji);
        if (url)
            e.setThumbnail(url);
    }
    e.setFooter({ text: o.footer ?? config_1.config.brand, iconURL: bot.user?.displayAvatarURL() });
    if (o.timestamp !== false)
        e.setTimestamp();
    return e;
}
const slim = (bot, emoji, color, text, title) => card(bot, { emoji, title, desc: title ? text : `${bot.icons.str(emoji)} ${text}`.trim(), color, thumb: false, timestamp: false });
exports.ui = {
    ok: (bot, text, title) => slim(bot, 'success', 'success', text, title),
    fail: (bot, text, title) => slim(bot, 'error', 'danger', text, title),
    warn: (bot, text, title) => slim(bot, 'warning', 'warning', text, title),
    info: (bot, text, title) => slim(bot, 'info', 'info', text, title),
};
function button(bot, customId, label, style = discord_js_1.ButtonStyle.Secondary, emoji) {
    const b = new discord_js_1.ButtonBuilder().setCustomId(customId).setStyle(style);
    if (label)
        b.setLabel(label);
    const em = emoji ? bot.icons.comp(emoji) : undefined;
    if (em)
        b.setEmoji(em);
    return b;
}
const rowOf = (...items) => new discord_js_1.ActionRowBuilder().addComponents(items);
exports.rowOf = rowOf;
const onOff = (bot, on) => `${bot.icons.str(on ? 'online' : 'offline')} ${on ? 'Enabled' : 'Disabled'}`.trim();
exports.onOff = onOff;
//# sourceMappingURL=ui.js.map