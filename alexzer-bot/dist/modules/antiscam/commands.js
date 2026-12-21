"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const builders_1 = require("../../core/builders");
const antiscam = (0, builders_1.group)('antiscam', 'Test the scam / IP-logger scanner (all settings: /config)', { category: 'security', emoji: 'scam', color: 'danger', access: 'security', usage: ['/antiscam scan text:free nitro https://dlscord.com/gift'] }, [
    { name: 'scan', description: 'Run any text through the scanner and see the score', build: (s) => s.addStringOption((o) => o.setName('text').setDescription('Message text or link').setRequired(true).setMaxLength(1000)),
        async run(ctx) {
            const r = ctx.bot.antiscam.scan(ctx.i.options.getString('text', true), [], { guildId: ctx.guild.id });
            const thr = { low: 8, medium: 6, high: 4 }[ctx.settings.antiScam.sensitivity];
            return ctx.card({ title: r.hit || r.logger || r.score >= thr ? 'Would be blocked' : 'Looks fine', color: r.hit || r.logger || r.score >= thr ? 'danger' : 'success', thumb: 'scam',
                desc: r.reasons.map((x) => `- ${x}`).join('\n') || 'No suspicious signals.',
                fields: [{ name: 'Score', value: `${r.score} (blocks at ${thr})`, inline: true }, { name: 'IP logger', value: r.logger ? 'yes' : 'no', inline: true }, { name: 'Known bad domain', value: r.hit ? 'yes' : 'no', inline: true }] });
        } },
]);
exports.commands = [antiscam];
//# sourceMappingURL=commands.js.map