"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.components = exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const verification = (0, builders_1.group)('verification', 'Verification panel (all settings: /config)', { category: 'server', emoji: 'verified', color: 'success', access: 'security', usage: ['/verification panel channel:#verify'] }, [
    { name: 'panel', description: 'Post the verification panel (also turns verification on)', build: (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(discord_js_1.ChannelType.GuildText)),
        async run(ctx) {
            const ch = ctx.guild.channels.cache.get((ctx.i.options.getChannel('channel') ?? ctx.i.channel)?.id ?? '');
            if (ch?.type !== discord_js_1.ChannelType.GuildText)
                return ctx.fail('Pick a text channel.');
            if (!ctx.settings.roles.verified)
                return ctx.fail('No Verified role yet. Run /setup first (it creates the roles and locks channels).');
            ctx.bot.settings.update(ctx.guild.id, (s) => { s.verification.enabled = true; });
            await ctx.bot.verification.publishPanel(ctx.guild, ch);
            return ctx.ok(`Verification panel posted in <#${ch.id}>.`);
        } },
]);
exports.commands = [verification];
exports.components = { verify: (bot, i, parts) => bot.verification.handle(bot, i, parts) };
//# sourceMappingURL=commands.js.map