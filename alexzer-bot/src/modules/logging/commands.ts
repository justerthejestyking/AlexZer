import { ChannelType } from 'discord.js';
import { group } from '../../core/builders';
import type { LogCategory } from '../../core/settings';
import type { Command } from '../../types';
import { LOG_CATEGORIES } from './service';

const cats = (Object.keys(LOG_CATEGORIES) as LogCategory[]).map((k) => ({ name: LOG_CATEGORIES[k].label, value: k }));
const catOpt = (s: import('discord.js').SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('category').setDescription('Log category').setRequired(true).addChoices(...cats));

const logging = group('logging', 'Advanced logging with the built-in Log Vault (more settings: /config)', { category: 'server', emoji: 'logs', color: 'info', access: 'security', usage: ['/logging status', '/logging set category:moderation channel:#mod-logs'] }, [
  { name: 'status', description: 'Where each kind of log goes', async run(ctx) {
    const ch = ctx.settings.logging.channels;
    return ctx.card({ title: 'Logging + Log Vault', thumb: 'vault',
      desc: (Object.keys(LOG_CATEGORIES) as LogCategory[]).map((k) => `**${LOG_CATEGORIES[k].label}**: ${ch[k] ? `<#${ch[k]}>` : 'not set'}`).join('\n'),
      fields: [{ name: 'Archived entries', value: ctx.bot.vault.count(ctx.guild.id).toLocaleString('en-US'), inline: true }, { name: 'Vault', value: ctx.settings.vault.enabled ? 'on: log channels are locked and restored if deleted or wiped' : 'off', inline: true }] });
  } },
  { name: 'set', description: 'Send a log category to a channel (the channel becomes locked and vault-protected)', build: (s) => catOpt(s).addChannelOption((o) => o.setName('channel').setDescription('Text channel').setRequired(true).addChannelTypes(ChannelType.GuildText)),
    async run(ctx) {
      const cat = ctx.i.options.getString('category', true) as LogCategory;
      const ch = ctx.guild.channels.cache.get(ctx.i.options.getChannel('channel', true).id);
      if (ch?.type !== ChannelType.GuildText) return ctx.fail('Pick a text channel.');
      ctx.bot.settings.update(ctx.guild.id, (s) => { s.logging.channels[cat] = ch.id; s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic }; });
      await ctx.bot.vault.protect(ctx.guild, ch).catch(() => undefined);
      return ctx.ok(`${LOG_CATEGORIES[cat].label} logs go to <#${ch.id}> (locked down by the vault).`);
    } },
  { name: 'disable', description: 'Stop one log category', build: catOpt, async run(ctx) {
    const cat = ctx.i.options.getString('category', true) as LogCategory;
    ctx.bot.settings.update(ctx.guild.id, (s) => { delete s.logging.channels[cat]; });
    return ctx.ok(`${LOG_CATEGORIES[cat].label} logs are off. Existing archive entries are kept.`);
  } },
]);
export const commands: Command[] = [logging];
