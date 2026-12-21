import { MessageFlags, type ChatInputCommandInteraction } from 'discord.js';
import type { Bot } from '../client';
import type { Command, Ctx, Reply } from '../types';
import { card, ui } from './ui';

export function makeCtx(bot: Bot, i: ChatInputCommandInteraction<'cached'>, cmd: Command): Ctx {
  const defaultEphemeral = cmd.meta.category !== 'moderation';
  const flagsFor = (e?: boolean) => ((e ?? defaultEphemeral) ? MessageFlags.Ephemeral : undefined);

  const send = async (r: Reply): Promise<unknown> => {
    const { ephemeral, ...rest } = r;
    if (i.deferred && !i.replied) return i.editReply(rest);
    if (i.replied || i.deferred) return i.followUp({ ...rest, flags: flagsFor(ephemeral) });
    return i.reply({ ...rest, flags: flagsFor(ephemeral) });
  };

  return {
    bot, i, cmd,
    guild: i.guild,
    member: i.member,
    get settings() { return bot.settings.get(i.guildId); },
    async defer(e?: boolean) { if (!i.deferred && !i.replied) await i.deferReply({ flags: flagsFor(e) }); },
    send,
    ok: (text, e) => send({ embeds: [ui.ok(bot, text)], ephemeral: e }),
    fail: (text) => send({ embeds: [ui.fail(bot, text)], ephemeral: true }),
    card: (o) => {
      const { ephemeral, components, files, ...opts } = o;
      return send({ embeds: [card(bot, { emoji: cmd.meta.emoji, color: cmd.meta.color, ...opts })], components, files, ephemeral });
    },
  };
}
