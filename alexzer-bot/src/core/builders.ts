import { InteractionContextType, MessageFlags, SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import type { Command, CommandMeta, Ctx, Reply } from '../types';
import type { GuildSettings } from './settings';

/** Every AlexZer command is server-only. Permissions are enforced in code (not via Discord's default permissions) so the bot owner can run anything anywhere. */
export const slash = (name: string, description: string): SlashCommandBuilder =>
  new SlashCommandBuilder().setName(name).setDescription(description).setContexts(InteractionContextType.Guild);

export interface Sub {
  name: string;
  description: string;
  build?(s: SlashCommandSubcommandBuilder): SlashCommandSubcommandBuilder;
  run(ctx: Ctx): Promise<unknown>;
}

/** A command made of subcommands, dispatched by name. */
export function group(name: string, description: string, meta: CommandMeta, subs: Sub[]): Command {
  const data = slash(name, description);
  for (const s of subs) {
    data.addSubcommand((sc) => {
      sc.setName(s.name).setDescription(s.description);
      return s.build ? s.build(sc) : sc;
    });
  }
  const map = new Map(subs.map((s) => [s.name, s]));
  return {
    data,
    meta,
    async execute(ctx) {
      const sub = map.get(ctx.i.options.getSubcommand());
      return sub ? sub.run(ctx) : ctx.fail('Unknown subcommand.');
    },
  };
}

/** `/x toggle enabled:true|false` for any boolean setting. */
export const toggleSub = (label: string, get: (s: GuildSettings) => boolean, set: (s: GuildSettings, v: boolean) => void): Sub => ({
  name: 'toggle',
  description: `Turn ${label} on or off`,
  build: (sc) => sc.addBooleanOption((o) => o.setName('enabled').setDescription('On or off').setRequired(true)),
  async run(ctx) {
    const on = ctx.i.options.getBoolean('enabled', true);
    ctx.bot.settings.update(ctx.guild.id, (s) => set(s, on));
    return ctx.ok(`${label} is now **${on ? 'enabled' : 'disabled'}**.`);
  },
});

export const eph = (r: Reply): Reply => ({ ...r, ephemeral: true });
export const EPHEMERAL = MessageFlags.Ephemeral;
