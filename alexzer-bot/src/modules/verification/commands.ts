import { ChannelType } from 'discord.js';
import { group } from '../../core/builders';
import type { Command, ComponentHandler } from '../../types';

const verification = group('verification', 'Verification panel (all settings: /config)', { category: 'server', emoji: 'verified', color: 'success', access: 'security', usage: ['/verification panel channel:#verify'] }, [
  { name: 'panel', description: 'Post the verification panel (also turns verification on)', build: (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(ChannelType.GuildText)),
    async run(ctx) {
      const ch = ctx.guild.channels.cache.get((ctx.i.options.getChannel('channel') ?? ctx.i.channel)?.id ?? '');
      if (ch?.type !== ChannelType.GuildText) return ctx.fail('Pick a text channel.');
      if (!ctx.settings.roles.verified) return ctx.fail('No Verified role yet. Run /setup first (it creates the roles and locks channels).');
      ctx.bot.settings.update(ctx.guild.id, (s) => { s.verification.enabled = true; });
      await ctx.bot.verification.publishPanel(ctx.guild, ch);
      return ctx.ok(`Verification panel posted in <#${ch.id}>.`);
    } },
]);
export const commands: Command[] = [verification];
export const components: Record<string, ComponentHandler> = { verify: (bot, i, parts) => bot.verification.handle(bot, i, parts) };
