import type { Guild, GuildBasedChannel } from 'discord.js';
import { AuditLogEvent as A } from 'discord.js';
import type { Bot } from '../../client';
import { TTLCache } from '../../core/cache';
import { createLogger } from '../../core/logger';
import { errMsg } from '../../core/util';
import type { AuditEntry } from '../../types';

const log = createLogger('unnsfw');

export const isNsfw = (c: GuildBasedChannel): boolean => 'nsfw' in c && c.nsfw === true;

/**
 * Auto un-NSFW: nuke bots flip channels to "age-restricted", locking everyone under 18 out. AlexZer reverts every flip
 * made by someone untrusted (from the audit log, with a gateway fallback) and counts mass flips as a nuke action.
 */
export class UnNsfwService {
  private readonly attributed = new TTLCache<string, true>(15_000, 500);

  constructor(private readonly bot: Bot) {}

  private allowed(guildId: string, channelId: string): boolean {
    const cfg = this.bot.settings.get(guildId).unNsfw;
    return !cfg.enabled || cfg.allowed.includes(channelId);
  }

  async onAudit(e: AuditEntry, guild: Guild): Promise<void> {
    if (e.action !== A.ChannelUpdate && e.action !== A.ChannelCreate) return;
    const flip = e.changes.find((c) => c.key === 'nsfw');
    if (!flip || flip.new !== true || !e.targetId) return;
    this.attributed.set(e.targetId, true);
    if (e.executorId === this.bot.user?.id || this.allowed(guild.id, e.targetId)) return;
    if (e.executorId && (await this.bot.access.trusted(guild, e.executorId))) return;
    await this.revert(guild, e.targetId, e.executorId);
  }

  /** Fallback for servers where the audit-log stream is unavailable: judge by the snapshot after a short delay. */
  onChannel(c: GuildBasedChannel): void {
    if (!isNsfw(c) || this.allowed(c.guild.id, c.id)) return;
    setTimeout(() => {
      if (this.attributed.has(c.id)) return;
      const snap = this.bot.recovery.getSnapshot(c.guild.id)?.channels.find((x) => x.id === c.id);
      if (snap?.nsfw) return;
      void this.revert(c.guild, c.id, null);
    }, 2500);
  }

  async revert(guild: Guild, channelId: string, executorId: string | null): Promise<boolean> {
    const ch = guild.channels.cache.get(channelId);
    if (!ch || !isNsfw(ch) || this.allowed(guild.id, channelId) || !('edit' in ch)) return false;
    try {
      await (ch as { edit(o: object): Promise<unknown> }).edit({ nsfw: false, reason: '[AlexZer] Auto un-NSFW: age restriction was enabled by an untrusted source' });
    } catch (err) {
      log.warn(`could not clear age restriction on ${channelId}: ${errMsg(err)}`);
      return false;
    }
    await this.bot.logs.alert(guild, 'security', {
      emoji: 'unnsfw', title: 'Age restriction removed', color: 'warning',
      desc: `<#${channelId}> was switched to age-restricted${executorId ? ` by <@${executorId}>` : ''}. AlexZer turned it back off so under-18 members keep access.`,
    });
    if (executorId) await this.bot.nuke.note(guild, executorId, 'nsfwFlip', 'age-restricted channels');
    return true;
  }

  /** Channels that are age-restricted right now and not on the allow-list. */
  scan(guild: Guild): GuildBasedChannel[] {
    return [...guild.channels.cache.values()].filter((c) => isNsfw(c) && !this.bot.settings.get(guild.id).unNsfw.allowed.includes(c.id));
  }

  async fixAll(guild: Guild): Promise<number> {
    let n = 0;
    for (const c of this.scan(guild)) if (await this.bot.queue.add(() => this.revert(guild, c.id, null))) n++;
    return n;
  }
}
