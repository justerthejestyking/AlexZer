import { ButtonStyle, PermissionFlagsBits as P, type Message } from 'discord.js';
import { slash } from '../../core/builders';
import { button, card, rowOf } from '../../core/ui';
import type { Command } from '../../types';
import type { Step } from './service';

const setup: Command = {
  data: slash('setup', 'Set the whole server up: roles, locked log vault, verification, tickets and every protection')
    .addStringOption((o) => o.setName('mode').setDescription('How much to set up').addChoices({ name: 'Full (recommended)', value: 'full' }, { name: 'Security only', value: 'security' })),
  meta: {
    category: 'server', emoji: 'setup', color: 'brand', access: 'security', cooldown: 30,
    botPerms: P.ManageRoles | P.ManageChannels | P.ManageGuild, usage: ['/setup', '/setup mode:security'],
  },
  async execute(ctx) {
    const { bot, guild, i } = ctx;
    const mode = (i.options.getString('mode') ?? 'full') as 'full' | 'security';
    if (bot.setup.busy(guild.id)) return ctx.fail('Setup is already running in this server.');
    const plan = mode === 'full'
      ? ['Roles: Staff, Verified, Unverified, Quarantine', 'A private **AlexZer Logs** category with 7 locked, archived log channels (the Log Vault)', 'A **#verify** channel with the animated-icon puzzle', 'A **#open-a-ticket** panel and private Tickets category', 'Every protection switched on with safe defaults', "Discord's native AutoMod rules", 'New members cannot see channels until they verify', 'A full snapshot (channels, roles, emojis, stickers, settings) for auto-recovery']
      : ['Roles: Staff, Verified, Unverified, Quarantine', 'The private, archived log channels (Log Vault)', 'Every protection switched on with safe defaults', "Discord's native AutoMod rules", 'A full snapshot for auto-recovery'];
    await ctx.card({
      title: mode === 'full' ? 'Full server setup' : 'Security-only setup', color: 'brand',
      desc: `This will create or reuse (nothing is deleted):\n${plan.map((p) => `- ${p}`).join('\n')}\n\nRe-running setup is safe. Move my role to the **top** of the role list afterwards so I can act on everyone.`,
      components: [rowOf(button(bot, 'setup:go', 'Start setup', ButtonStyle.Success, 'setup'), button(bot, 'setup:no', 'Cancel', ButtonStyle.Secondary))],
    });
    const msg = (await i.fetchReply()) as Message;
    const press = await msg.awaitMessageComponent({ filter: (x) => x.user.id === i.user.id, time: 120_000 }).catch(() => null);
    if (!press || press.customId !== 'setup:go') {
      await i.editReply({ embeds: [card(bot, { emoji: 'info', title: 'Setup cancelled', color: 'neutral', thumb: false, desc: 'Nothing was changed.' })], components: [] }).catch(() => undefined);
      return;
    }
    await press.deferUpdate().catch(() => undefined);
    const render = (steps: Step[], done = false) => card(bot, {
      emoji: 'setup', title: done ? 'Setup finished' : 'Setting things up...', color: done ? 'success' : 'brand', thumb: done ? 'success' : 'setup',
      desc: steps.map((s) => `${bot.icons.str(s.state === 'run' ? 'loading' : s.state === 'ok' ? 'success' : 'error')} **${s.label}**${s.note ? `\n> ${s.note}` : ''}`).join('\n'),
    });
    const steps = await bot.setup.run(guild, mode, async (s) => { await i.editReply({ embeds: [render(s)], components: [] }); });
    const failed = steps.filter((s) => s.state === 'fail').length;
    const final = render(steps, true).addFields({
      name: failed ? `${failed} step(s) need attention` : 'Next steps',
      value: failed ? 'Fix the permission or role-position issue shown above, then run **/setup** again. It only fills in what is missing.' : '1. Drag my role to the **top** of Server Settings > Roles\n2. Add trusted admins with **/whitelist**\n3. Check **/security** for the live dashboard',
    });
    await i.editReply({ embeds: [final], components: [] }).catch(async () => { if (i.channel?.isSendable()) await i.channel.send({ embeds: [final] }); });
  },
};

export const commands = [setup];
