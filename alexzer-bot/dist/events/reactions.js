"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const types_1 = require("../types");
exports.events = [
    (0, types_1.on)(discord_js_1.Events.MessageReactionAdd, (bot, r, u) => bot.rroles.onReaction(r, u, true)),
    (0, types_1.on)(discord_js_1.Events.MessageReactionRemove, (bot, r, u) => bot.rroles.onReaction(r, u, false)),
    (0, types_1.on)(discord_js_1.Events.VoiceStateUpdate, (bot, o, n) => { void bot.logs.voice(o, n); }),
];
//# sourceMappingURL=reactions.js.map