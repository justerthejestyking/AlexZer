"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const builders_1 = require("../../core/builders");
const util_1 = require("../../core/util");
const chanOpt = (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Channel').setRequired(true));
const unnsfw = (0, builders_1.group)('unnsfw', 'Auto un-NSFW: undo age-restriction flips made by nuke bots (all settings: /config)', { category: 'security', emoji: 'unnsfw', color: 'danger', access: 'security', usage: ['/unnsfw scan', '/unnsfw fix', '/unnsfw allow channel:#adult-chat'] }, [
    { name: 'scan', description: 'List age-restricted channels that are not allowed', async run(ctx) {
            const list = ctx.bot.unnsfw.scan(ctx.guild);
            return ctx.card({ title: (0, util_1.plural)(list.length, 'age-restricted channel'), thumb: 'unnsfw', desc: list.map((c) => `<#${c.id}>`).join(' ') || 'Nothing to fix.' });
        } },
    { name: 'fix', description: 'Remove the age restriction from every channel that should not have it', async run(ctx) {
            await ctx.defer(true);
            return ctx.ok(`Cleared ${(0, util_1.plural)(await ctx.bot.unnsfw.fixAll(ctx.guild), 'channel')}.`);
        } },
    { name: 'allow', description: 'Mark a channel as legitimately age-restricted', build: chanOpt, async run(ctx) {
            const id = ctx.i.options.getChannel('channel', true).id;
            ctx.bot.settings.update(ctx.guild.id, (s) => { if (!s.unNsfw.allowed.includes(id))
                s.unNsfw.allowed.push(id); });
            return ctx.ok(`<#${id}> may stay age-restricted.`);
        } },
    { name: 'disallow', description: 'Stop allowing a channel to be age-restricted', build: chanOpt, async run(ctx) {
            const id = ctx.i.options.getChannel('channel', true).id;
            ctx.bot.settings.update(ctx.guild.id, (s) => { s.unNsfw.allowed = s.unNsfw.allowed.filter((x) => x !== id); });
            return ctx.ok(`<#${id}> is no longer exempt.`);
        } },
]);
exports.commands = [unnsfw];
//# sourceMappingURL=commands.js.map