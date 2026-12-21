"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const types_1 = require("../types");
exports.events = [
    /** Real-time audit stream: anti-nuke starts first; the other consumers run concurrently with it. */
    (0, types_1.on)(discord_js_1.Events.GuildAuditLogEntryCreate, async (bot, entry, guild) => {
        const e = entry;
        await Promise.allSettled([bot.nuke.handle(e, guild), bot.unnsfw.onAudit(e, guild), bot.recovery.onAudit(e, guild), bot.logs.audit(e, guild)]);
    }),
];
//# sourceMappingURL=audit.js.map