"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const metrics_1 = require("../core/metrics");
const types_1 = require("../types");
exports.events = [
    (0, types_1.on)(discord_js_1.Events.GuildMemberAdd, async (bot, m) => {
        const t0 = (0, metrics_1.nowMs)();
        if (await bot.antiraid.onJoin(m)) {
            bot.metrics.record('decision.raid', (0, metrics_1.nowMs)() - t0);
            return;
        }
        if (await bot.antialt.onJoin(m))
            return;
        await bot.verification.onJoin(m);
        void bot.logs.memberJoin(m);
    }),
    (0, types_1.on)(discord_js_1.Events.GuildMemberRemove, (bot, m) => { void bot.logs.memberLeave(m); }),
    (0, types_1.on)(discord_js_1.Events.GuildMemberUpdate, (bot, o, n) => { void bot.logs.memberUpdate(o, n); }),
];
//# sourceMappingURL=members.js.map