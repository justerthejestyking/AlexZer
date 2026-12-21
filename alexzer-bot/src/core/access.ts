import { PermissionFlagsBits as P, PermissionsBitField, type Guild, type GuildMember } from 'discord.js';
import type { Bot } from '../client';
import { config } from './config';

export const DANGEROUS_PERMS =
  P.Administrator | P.ManageGuild | P.ManageRoles | P.ManageChannels | P.BanMembers | P.KickMembers | P.ManageWebhooks | P.ModerateMembers;

export const hasDangerous = (bits: bigint): boolean => (bits & DANGEROUS_PERMS) !== 0n;
export const permNames = (bits: bigint): string[] =>
  new PermissionsBitField(bits).toArray().map((n) => n.replace(/([a-z])([A-Z])/g, '$1 $2'));

export class Access {
  constructor(private readonly bot: Bot) {}

  isBotOwner(id: string): boolean {
    return config.ownerIds.includes(id);
  }

  /** Server owner, bot owner(s) and AlexZer itself: never limited by anything. */
  isOwnerLevel(guild: Guild, userId: string): boolean {
    return userId === guild.ownerId || userId === this.bot.user?.id || this.isBotOwner(userId);
  }

  /** Who may change protections: owner level + extra owners. */
  canConfigure(guild: Guild, userId: string): boolean {
    return this.isOwnerLevel(guild, userId) || this.bot.settings.get(guild.id).extraOwners.includes(userId);
  }

  /** Per-command permit (user or role) granted with /permit. */
  permitted(guild: Guild, member: GuildMember, command: string): boolean {
    const ids = this.bot.settings.get(guild.id).permits[command];
    return !!ids?.length && (ids.includes(member.id) || member.roles.cache.some((r) => ids.includes(r.id)));
  }

  /** Cheap checks only (owner, bot owners, self, trusted users). */
  quickTrusted(guild: Guild, userId: string): boolean {
    if (userId === guild.ownerId || userId === this.bot.user?.id || this.isBotOwner(userId)) return true;
    const s = this.bot.settings.get(guild.id);
    return s.trustedUsers.includes(userId) || s.extraOwners.includes(userId);
  }

  /** Full trust check including trusted roles (fetches the member if it is not cached). */
  async trusted(guild: Guild, userId: string): Promise<boolean> {
    if (this.quickTrusted(guild, userId)) return true;
    const roles = this.bot.settings.get(guild.id).trustedRoles;
    if (!roles.length) return false;
    const m = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
    return !!m && m.roles.cache.some((r) => roles.includes(r.id));
  }

  /** Returns an error string when `actor` may not act on `target`, otherwise null. */
  hierarchy(guild: Guild, actor: GuildMember, target: GuildMember): string | null {
    if (target.id === actor.id) return 'You cannot do that to yourself.';
    if (target.id === guild.ownerId) return 'You cannot target the server owner.';
    if (target.id === this.bot.user?.id) return 'Nice try. I will not do that to myself.';
    if (!this.isBotOwner(actor.id) && actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
      return 'That member has the same or a higher role than you.';
    }
    const me = guild.members.me;
    if (me && me.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
      return 'That member has the same or a higher role than me. Move my role higher in Server Settings.';
    }
    return null;
  }

  /** Staff = can manage messages / moderate (used to exempt people from message guards). */
  isStaff(member: GuildMember): boolean {
    return member.permissions.has(P.Administrator) || member.permissions.has(P.ManageMessages) || member.permissions.has(P.ModerateMembers);
  }
}
