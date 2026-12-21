import { MessageFlags, type MessageReaction, type PartialMessageReaction, type PartialUser, type Role, type User } from 'discord.js';
import type { Bot } from '../../client';
import { hasDangerous } from '../../core/access';
import { createLogger } from '../../core/logger';
import { ui } from '../../core/ui';
import { errMsg } from '../../core/util';
import type { ComponentInteraction } from '../../types';

const log = createLogger('reactionroles');

/** Reaction roles + button-role panels. Roles with dangerous permissions can never be handed out this way. */
export class ReactionRoleService {
  constructor(private readonly bot: Bot) {}

  /** null = assignable, otherwise the reason it is not. */
  problem(role: Role): string | null {
    const me = role.guild.members.me;
    if (role.id === role.guild.id) return 'The @everyone role cannot be used.';
    if (role.managed) return 'That role is managed by an integration.';
    if (hasDangerous(role.permissions.bitfield)) return 'That role has dangerous permissions, so it cannot be self-assigned.';
    if (me && me.roles.highest.comparePositionTo(role) <= 0) return 'That role is above my highest role. Move my role higher.';
    return null;
  }

  async onReaction(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser, add: boolean): Promise<void> {
    if (user.bot) return;
    try {
      if (reaction.partial) await reaction.fetch();
      const guild = reaction.message.guild;
      if (!guild) return;
      const key = reaction.emoji.id ?? reaction.emoji.name ?? '';
      const row = this.bot.db.get<{ role_id: string }>('SELECT role_id FROM reaction_roles WHERE message_id = ? AND emoji = ?', reaction.message.id, key);
      if (!row) return;
      const role = guild.roles.cache.get(row.role_id);
      const member = await guild.members.fetch(user.id).catch(() => null);
      if (!role || !member || this.problem(role)) return;
      if (add) await member.roles.add(role, 'Reaction role');
      else await member.roles.remove(role, 'Reaction role');
    } catch (err) {
      log.debug(`reaction role failed: ${errMsg(err)}`);
    }
  }

  async handle(_bot: Bot, i: ComponentInteraction, parts: string[]): Promise<void> {
    if (!i.inCachedGuild() || !i.isButton()) return;
    const role = i.guild.roles.cache.get(parts[2]);
    if (!role) { await i.reply({ embeds: [ui.fail(this.bot, 'That role no longer exists.')], flags: MessageFlags.Ephemeral }); return; }
    const bad = this.problem(role);
    if (bad) { await i.reply({ embeds: [ui.fail(this.bot, bad)], flags: MessageFlags.Ephemeral }); return; }
    const has = i.member.roles.cache.has(role.id);
    await (has ? i.member.roles.remove(role, 'Role panel') : i.member.roles.add(role, 'Role panel'));
    await i.reply({ embeds: [ui.ok(this.bot, has ? `Removed <@&${role.id}>.` : `You now have <@&${role.id}>.`)], flags: MessageFlags.Ephemeral });
  }
}
