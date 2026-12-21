import { Events, MessageFlags, type AutocompleteInteraction, type ChatInputCommandInteraction, type Interaction } from 'discord.js';
import type { Bot } from '../client';
import { permNames } from '../core/access';
import { makeCtx } from '../core/ctx';
import { createLogger } from '../core/logger';
import { nowMs } from '../core/metrics';
import { card, ui } from '../core/ui';
import { errMsg, refId, ts } from '../core/util';
import { on } from '../types';

const log = createLogger('interaction');

function denied(bot: Bot, cmd: NonNullable<ReturnType<Bot['commands']['get']>>, i: ChatInputCommandInteraction<'cached'>): string | null {
  const a = bot.access;
  if (a.isBotOwner(i.user.id)) return null;
  const m = cmd.meta;
  if (m.access === 'owner') return 'This command is only for the bot owner.';
  if (m.access === 'ownerlevel' && !a.isOwnerLevel(i.guild, i.user.id)) return 'Only the server owner can do this (extra owners cannot).';
  if (m.access === 'security' && !a.canConfigure(i.guild, i.user.id)) return 'Only the server owner and extra owners can change protections.';
  if (m.perms && !i.memberPermissions.has(m.perms) && !a.permitted(i.guild, i.member, cmd.data.name)) return `You need the **${permNames(m.perms).join(', ')}** permission, or a permit for this command.`;
  if (m.botPerms) {
    const have = i.guild.members.me?.permissions;
    if (!have?.has(m.botPerms)) return `I am missing **${permNames(m.botPerms & ~(have?.bitfield ?? 0n)).join(', ')}**. Give me Administrator or those permissions.`;
  }
  return null;
}

async function runCommand(bot: Bot, i: ChatInputCommandInteraction): Promise<void> {
  const cmd = bot.commands.get(i.commandName);
  if (!cmd) return;
  if (!i.inCachedGuild()) { await i.reply({ embeds: [ui.fail(bot, 'AlexZer commands only work inside a server.')], flags: MessageFlags.Ephemeral }); return; }
  const lim = bot.limiter.check(i.user.id, cmd.data.name, cmd.meta.cooldown ?? 3, bot.access.isBotOwner(i.user.id));
  if (!lim.ok) {
    await i.reply({ embeds: [ui.warn(bot, lim.reason === 'penalty' ? `You are sending commands too fast. Try again ${ts(Date.now() + lim.retryAfterMs)}.` : `Slow down. Try again ${ts(Date.now() + lim.retryAfterMs)}.`)], flags: MessageFlags.Ephemeral });
    return;
  }
  const why = denied(bot, cmd, i);
  if (why) { await i.reply({ embeds: [ui.fail(bot, why)], flags: MessageFlags.Ephemeral }); return; }
  const t0 = nowMs();
  try {
    await cmd.execute(makeCtx(bot, i, cmd));
  } catch (err) {
    const ref = refId();
    log.error(`/${i.commandName} failed (ref ${ref}) in ${i.guildId}: ${errMsg(err)}`, err);
    const hint = /Missing Permissions|50013/.test(errMsg(err)) ? 'I am missing permissions or my role is too low in the role list.' : 'Something went wrong.';
    const reply = { embeds: [ui.fail(bot, `${hint} Reference \`${ref}\`.`)], flags: MessageFlags.Ephemeral } as const;
    await (i.deferred || i.replied ? i.followUp(reply) : i.reply(reply)).catch(() => undefined);
  } finally {
    bot.metrics.record(`command.${i.commandName}`, nowMs() - t0);
    if (cmd.meta.category === 'security' || cmd.meta.category === 'server') {
      const sub = i.options.getSubcommand(false);
      void bot.logs.send(i.guild, 'security', card(bot, { emoji: 'info', title: 'Configuration command used', color: 'info', thumb: false, desc: `<@${i.user.id}> ran \`/${i.commandName}${sub ? ` ${sub}` : ''}\`` }), [], { key: `cfg:${i.user.id}`, ms: 5000 });
    }
  }
}

async function runAutocomplete(bot: Bot, i: AutocompleteInteraction): Promise<void> {
  const cmd = bot.commands.get(i.commandName);
  if (cmd?.autocomplete) await cmd.autocomplete(i, bot).catch(() => undefined);
}

export const events = [
  on(Events.InteractionCreate, async (bot, i: Interaction) => {
    if (i.isChatInputCommand()) return runCommand(bot, i);
    if (i.isAutocomplete()) return runAutocomplete(bot, i);
    if (i.isUserContextMenuCommand()) {
      const c = bot.contextMenus.get(i.commandName);
      if (!c || !i.inCachedGuild()) return;
      if (!bot.access.isBotOwner(i.user.id) && !i.memberPermissions.has(c.perms) && !bot.access.permitted(i.guild, i.member, c.data.name.toLowerCase().replace(/\s+/g, '-'))) {
        await i.reply({ embeds: [ui.fail(bot, `You need the **${permNames(c.perms).join(', ')}** permission.`)], flags: MessageFlags.Ephemeral });
        return;
      }
      await c.execute(bot, i).catch(async (err) => {
        log.error(`context menu ${i.commandName} failed: ${errMsg(err)}`);
        await (i.deferred || i.replied ? i.followUp : i.reply).call(i, { embeds: [ui.fail(bot, 'That action failed. Check my permissions and role position.')], flags: MessageFlags.Ephemeral }).catch(() => undefined);
      });
      return;
    }
    if (i.isMessageComponent() || i.isModalSubmit()) {
      const parts = i.customId.split(':');
      const handler = bot.components.get(parts[0]);
      if (!handler) return;
      const lim = bot.limiter.check(i.user.id, `c:${parts[0]}`, 1, bot.access.isBotOwner(i.user.id));
      if (!lim.ok) { await i.reply({ embeds: [ui.warn(bot, 'Slow down a little.')], flags: MessageFlags.Ephemeral }).catch(() => undefined); return; }
      await handler(bot, i, parts).catch(async (err) => {
        log.error(`component ${i.customId} failed: ${errMsg(err)}`);
        const r = { embeds: [card(bot, { emoji: 'error', title: 'That did not work', color: 'danger', thumb: false, desc: 'Please try again, or ask an admin to check my permissions.' })], flags: MessageFlags.Ephemeral } as const;
        await (i.deferred || i.replied ? i.followUp(r) : i.reply(r)).catch(() => undefined);
      });
    }
  }),
];
