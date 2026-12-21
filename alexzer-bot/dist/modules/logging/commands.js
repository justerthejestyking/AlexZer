"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const service_1 = require("./service");
const cats = Object.keys(service_1.LOG_CATEGORIES).map((k) => ({ name: service_1.LOG_CATEGORIES[k].label, value: k }));
const catOpt = (s) => s.addStringOption((o) => o.setName('category').setDescription('Log category').setRequired(true).addChoices(...cats));
const logging = (0, builders_1.group)('logging', 'Advanced logging with the built-in Log Vault (more settings: /config)', { category: 'server', emoji: 'logs', color: 'info', access: 'security', usage: ['/logging status', '/logging set category:moderation channel:#mod-logs'] }, [
    { name: 'status', description: 'Where each kind of log goes', async run(ctx) {
            const ch = ctx.settings.logging.channels;
            return ctx.card({ title: 'Logging + Log Vault', thumb: 'vault',
                desc: Object.keys(service_1.LOG_CATEGORIES).map((k) => `**${service_1.LOG_CATEGORIES[k].label}**: ${ch[k] ? `<#${ch[k]}>` : 'not set'}`).join('\n'),
                fields: [{ name: 'Archived entries', value: ctx.bot.vault.count(ctx.guild.id).toLocaleString('en-US'), inline: true }, { name: 'Vault', value: ctx.settings.vault.enabled ? 'on: log channels are locked and restored if deleted or wiped' : 'off', inline: true }] });
        } },
    { name: 'set', description: 'Send a log category to a channel (the channel becomes locked and vault-protected)', build: (s) => catOpt(s).addChannelOption((o) => o.setName('channel').setDescription('Text channel').setRequired(true).addChannelTypes(discord_js_1.ChannelType.GuildText)),
        async run(ctx) {
            const cat = ctx.i.options.getString('category', true);
            const ch = ctx.guild.channels.cache.get(ctx.i.options.getChannel('channel', true).id);
            if (ch?.type !== discord_js_1.ChannelType.GuildText)
                return ctx.fail('Pick a text channel.');
            ctx.bot.settings.update(ctx.guild.id, (s) => { s.logging.channels[cat] = ch.id; s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic }; });
            await ctx.bot.vault.protect(ctx.guild, ch).catch(() => undefined);
            return ctx.ok(`${service_1.LOG_CATEGORIES[cat].label} logs go to <#${ch.id}> (locked down by the vault).`);
        } },
    { name: 'disable', description: 'Stop one log category', build: catOpt, async run(ctx) {
            const cat = ctx.i.options.getString('category', true);
            ctx.bot.settings.update(ctx.guild.id, (s) => { delete s.logging.channels[cat]; });
            return ctx.ok(`${service_1.LOG_CATEGORIES[cat].label} logs are off. Existing archive entries are kept.`);
        } },
]);
exports.commands = [logging];
//# sourceMappingURL=commands.js.map