import { ChannelType, GuildVerificationLevel, PermissionFlagsBits as P, type Guild, type GuildBasedChannel, type GuildMember } from 'discord.js';
import type { Bot } from '../../client';
import { createLogger } from '../../core/logger';
import { nowMs } from '../../core/metrics';
import { ActionQueue, SlidingWindow } from '../../core/ratelimit';
import type { JoinAction } from '../../core/settings';
import { button, card, rowOf } from '../../core/ui';
import { errMsg, foldText, joinRisk, plural } from '../../core/util';
import { ButtonStyle } from 'discord.js';

const log = createLogger('antiraid');
const LOCK_PERMS = ['SendMessages', 'AddReactions', 'CreatePublicThreads', 'CreatePrivateThreads', 'SendMessagesInThreads'] as const;
const LOCKABLE = new Set<ChannelType>([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);

export interface RaidFilter { joinedWithinMs?: number; youngerThanMs?: number; contains?: string; noAvatar?: boolean }

/**
 * Anti-raid. The join decision is O(1) (sliding window + username-cluster counter). Raiders are removed in
 * micro-batches: one bulk-ban request for up to 200 accounts, or parallel kicks/timeouts, while raid mode
 * (verification level, paused invites, optional lockdown) switches on in parallel.
 */
export class AntiRaidService {
  private readonly joins = new SlidingWindow();
  private readonly similar = new SlidingWindow();
  private readonly recent = new Map<string, { id: string; ts: number }[]>();
  private readonly batches = new Map<string, { action: JoinAction; ids: Set<string>; timer?: NodeJS.Timeout }>();
  private readonly removed = new Map<string, number>();
  private readonly fast = new ActionQueue(8, 0);

  constructor(private readonly bot: Bot) {}

  isActive(guildId: string): boolean {
    return this.bot.settings.get(guildId).antiRaid.activeUntil > Date.now();
  }

  sweep(): void {
    this.joins.sweep();
    this.similar.sweep();
    const now = Date.now();
    for (const [g, list] of this.recent) if (!list.length || list[list.length - 1].ts < now - 600_000) this.recent.delete(g);
  }

  /** Returns true when the joiner is being removed (so the other join handlers can stop). */
  async onJoin(member: GuildMember): Promise<boolean> {
    const gid = member.guild.id;
    const cfg = this.bot.settings.get(gid).antiRaid;
    if (!cfg.enabled || member.user.bot) return false;
    const now = Date.now();
    const list = this.recent.get(gid) ?? [];
    while (list.length && list[0].ts < now - 300_000) list.shift();
    list.push({ id: member.id, ts: now });
    if (list.length > 600) list.shift();
    this.recent.set(gid, list);

    const count = this.joins.hit(gid, cfg.windowSec * 1000, now);
    const base = foldText(member.user.username, false).replace(/[^a-z]/g, '').slice(0, 8);
    const sim = base.length >= 4 ? this.similar.hit(`${gid}:${base}`, cfg.windowSec * 3000, now) : 0;
    const burst = count >= cfg.joinThreshold || sim >= 5;
    if (burst && !this.isActive(gid)) void this.activate(member.guild, `${count} joins in ${cfg.windowSec}s${sim >= 5 ? `, ${sim} near-identical usernames` : ''}`);
    if (!burst && !this.isActive(gid)) return false;
    // Risk scoring keeps real people caught in a join surge safe: old accounts are never punished, young/blank/clustered ones are.
    const gap = list.length > 1 ? now - list[list.length - 2].ts : 99_999;
    const score = joinRisk(member.user.createdTimestamp, !!member.user.avatar) + (sim >= 3 ? 10 : 0) + (gap < 2000 ? 5 : 0);
    if (now - member.user.createdTimestamp > cfg.safeAgeDays * 86_400_000 || score < cfg.minScore) return false;
    this.enqueue(member.guild, member.id, cfg.action);
    return true;
  }

  private enqueue(guild: Guild, id: string, action: JoinAction): void {
    let b = this.batches.get(guild.id);
    if (!b || b.action !== action) { b = { action, ids: new Set() }; this.batches.set(guild.id, b); }
    b.ids.add(id);
    if (b.ids.size >= 100) void this.flush(guild.id);
    else b.timer ??= setTimeout(() => void this.flush(guild.id), 60);
  }

  private async flush(gid: string): Promise<void> {
    const b = this.batches.get(gid);
    const guild = this.bot.guilds.cache.get(gid);
    if (!b || !guild) return;
    clearTimeout(b.timer);
    this.batches.delete(gid);
    const ids = [...b.ids];
    const t0 = nowMs();
    if (b.action === 'ban') {
      try {
        await guild.bans.bulkCreate(ids, { reason: '[AlexZer] anti-raid', deleteMessageSeconds: 3600 });
      } catch {
        await Promise.allSettled(ids.map((id) => this.fast.add(() => guild.members.ban(id, { reason: '[AlexZer] anti-raid' }))));
      }
    } else {
      await Promise.allSettled(ids.map((id) => this.fast.add(async () => {
        const m = guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null));
        if (!m) return;
        await (b.action === 'kick' ? m.kick('[AlexZer] anti-raid') : m.timeout(3_600_000, '[AlexZer] anti-raid'));
      })));
    }
    this.removed.set(gid, (this.removed.get(gid) ?? 0) + ids.length);
    this.bot.metrics.record('neutralize.raid', nowMs() - t0);
  }

  async activate(guild: Guild, why: string): Promise<void> {
    const cfg = this.bot.settings.get(guild.id).antiRaid;
    const until = Date.now() + cfg.raidMinutes * 60_000;
    const prevVerification = guild.verificationLevel;
    this.bot.settings.update(guild.id, (s) => { s.antiRaid.activeUntil = until; });
    this.removed.set(guild.id, 0);
    const now = Date.now();
    for (const j of this.recent.get(guild.id) ?? []) if (j.ts > now - cfg.windowSec * 1000 - 1500) this.enqueue(guild, j.id, cfg.action);

    const tasks: Promise<unknown>[] = [];
    if (cfg.raiseVerification && prevVerification < GuildVerificationLevel.VeryHigh) {
      tasks.push(guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, '[AlexZer] raid mode').then(() => {
        this.bot.settings.update(guild.id, (s) => { s.antiRaid.prevVerification = prevVerification; });
      }));
    }
    if (cfg.pauseInvites) tasks.push(guild.disableInvites(true).then(() => { this.bot.settings.update(guild.id, (s) => { s.antiRaid.invitesPaused = true; }); }));
    if (cfg.lockdown) tasks.push(this.lockGuild(guild, this.bot.user?.id ?? '0', cfg.raidMinutes, 'Raid mode').then(() => { this.bot.settings.update(guild.id, (s) => { s.antiRaid.lockedByRaid = true; }); }));
    const results = await Promise.allSettled(tasks);
    for (const r of results) if (r.status === 'rejected') log.warn(`raid-mode step failed in ${guild.id}: ${errMsg(r.reason)}`);

    await this.bot.logs.send(guild, 'security', this.alertEmbed(guild, why, until), []).catch(() => undefined);
    const ch = this.bot.settings.get(guild.id).logging.channels.security;
    const target = ch ? guild.channels.cache.get(ch) : undefined;
    if (target?.isSendable()) {
      await target.send({ components: [rowOf(button(this.bot, 'raid:end', 'End raid mode', ButtonStyle.Success, 'unlock'))] }).catch(() => undefined);
    }
  }

  private alertEmbed(_guild: Guild, why: string, until: number) {
    return card(this.bot, { emoji: 'raid', title: 'Raid detected: raid mode ON', color: 'security', desc: `${why}\nRaiders are being removed automatically. Raid mode ends <t:${Math.floor(until / 1000)}:R>.`, thumb: 'raid' });
  }

  async deactivate(guild: Guild, why: string): Promise<void> {
    const cfg = this.bot.settings.get(guild.id).antiRaid;
    const removed = this.removed.get(guild.id) ?? 0;
    const prev = cfg.prevVerification;
    const tasks: Promise<unknown>[] = [];
    if (prev !== undefined) tasks.push(guild.setVerificationLevel(prev, '[AlexZer] raid mode ended'));
    if (cfg.invitesPaused) tasks.push(guild.disableInvites(false));
    if (cfg.lockedByRaid) tasks.push(this.unlockGuild(guild));
    this.bot.settings.update(guild.id, (s) => { s.antiRaid.activeUntil = 0; s.antiRaid.prevVerification = undefined; s.antiRaid.invitesPaused = false; s.antiRaid.lockedByRaid = false; });
    await Promise.allSettled(tasks);
    await this.bot.logs.alert(guild, 'security', { emoji: 'unlock', title: 'Raid mode ended', color: 'success', desc: `${why}\n${plural(removed, 'raider')} removed during this raid.` });
  }

  // ---------------------------------------------------------------- lockdown
  async lock(ch: GuildBasedChannel, modId: string, reason: string, expiresAt: number | null): Promise<boolean> {
    if (!('permissionOverwrites' in ch) || !LOCKABLE.has(ch.type)) return false;
    const everyone = ch.guild.roles.everyone;
    const ow = ch.permissionOverwrites.cache.get(everyone.id);
    const exists = this.bot.db.get('SELECT 1 AS x FROM lockdowns WHERE guild_id = ? AND channel_id = ?', ch.guild.id, ch.id);
    if (!exists) {
      const prev: Record<string, boolean | null> = {};
      for (const p of LOCK_PERMS) prev[p] = ow?.allow.has(p) ? true : ow?.deny.has(p) ? false : null;
      this.bot.db.run('INSERT INTO lockdowns (guild_id, channel_id, prev, expires_at, mod_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', ch.guild.id, ch.id, JSON.stringify(prev), expiresAt, modId, reason, Date.now());
    } else this.bot.db.run('UPDATE lockdowns SET expires_at = ? WHERE guild_id = ? AND channel_id = ?', expiresAt, ch.guild.id, ch.id);
    await ch.permissionOverwrites.edit(everyone, Object.fromEntries(LOCK_PERMS.map((p) => [p, false])), { reason: `[AlexZer] ${reason}` });
    return true;
  }

  async unlock(ch: GuildBasedChannel): Promise<boolean> {
    if (!('permissionOverwrites' in ch)) return false;
    const row = this.bot.db.get<{ prev: string }>('SELECT prev FROM lockdowns WHERE guild_id = ? AND channel_id = ?', ch.guild.id, ch.id);
    const prev = row ? (JSON.parse(row.prev) as Record<string, boolean | null>) : Object.fromEntries(LOCK_PERMS.map((p) => [p, null]));
    await ch.permissionOverwrites.edit(ch.guild.roles.everyone, prev, { reason: '[AlexZer] unlock' });
    this.bot.db.run('DELETE FROM lockdowns WHERE guild_id = ? AND channel_id = ?', ch.guild.id, ch.id);
    return true;
  }

  async lockGuild(guild: Guild, modId: string, minutes: number | null, reason: string): Promise<number> {
    const expires = minutes ? Date.now() + minutes * 60_000 : null;
    const everyone = guild.roles.everyone;
    const targets = guild.channels.cache.filter((c) => LOCKABLE.has(c.type) && !this.bot.vault.isVaultChannel(guild.id, c.id) && c.permissionsFor(everyone)?.has(P.ViewChannel));
    const done = await Promise.allSettled([...targets.values()].map((c) => this.fast.add(() => this.lock(c, modId, reason, expires))));
    return done.filter((d) => d.status === 'fulfilled' && d.value).length;
  }

  async unlockGuild(guild: Guild): Promise<number> {
    const rows = this.bot.db.all<{ channel_id: string }>('SELECT channel_id FROM lockdowns WHERE guild_id = ?', guild.id);
    const done = await Promise.allSettled(rows.map((r) => this.fast.add(async () => {
      const ch = guild.channels.cache.get(r.channel_id);
      if (!ch) { this.bot.db.run('DELETE FROM lockdowns WHERE guild_id = ? AND channel_id = ?', guild.id, r.channel_id); return false; }
      return this.unlock(ch);
    })));
    return done.filter((d) => d.status === 'fulfilled' && d.value).length;
  }

  async tick(): Promise<void> {
    const now = Date.now();
    for (const g of this.bot.guilds.cache.values()) {
      const c = this.bot.settings.get(g.id).antiRaid;
      if (c.activeUntil && c.activeUntil <= now) await this.deactivate(g, 'Raid mode expired.').catch((e) => log.warn(errMsg(e)));
    }
    const due = this.bot.db.all<{ guild_id: string; channel_id: string }>('SELECT guild_id, channel_id FROM lockdowns WHERE expires_at IS NOT NULL AND expires_at <= ?', now);
    for (const d of due) {
      const ch = this.bot.guilds.cache.get(d.guild_id)?.channels.cache.get(d.channel_id);
      if (ch) await this.unlock(ch).catch(() => undefined);
      else this.bot.db.run('DELETE FROM lockdowns WHERE guild_id = ? AND channel_id = ?', d.guild_id, d.channel_id);
    }
  }

  // ---------------------------------------------------------------- cleanup
  async cleanup(guild: Guild, f: RaidFilter, action: JoinAction, dry: boolean): Promise<{ matched: GuildMember[]; done: number }> {
    if (guild.members.cache.size < guild.memberCount * 0.9 && guild.memberCount <= 20_000) await guild.members.fetch({ time: 30_000 }).catch(() => undefined);
    const now = Date.now();
    const needle = f.contains ? foldText(f.contains, false) : '';
    const matched = [...guild.members.cache.values()].filter((m) => {
      if (m.user.bot || m.id === guild.ownerId || this.bot.access.quickTrusted(guild, m.id) || this.bot.access.isStaff(m)) return false;
      if (f.joinedWithinMs && (!m.joinedTimestamp || now - m.joinedTimestamp > f.joinedWithinMs)) return false;
      if (f.youngerThanMs && now - m.user.createdTimestamp > f.youngerThanMs) return false;
      if (needle && !foldText(m.user.username, false).includes(needle) && !foldText(m.displayName, false).includes(needle)) return false;
      if (f.noAvatar && m.user.avatar) return false;
      return true;
    });
    if (dry || !matched.length) return { matched, done: 0 };
    for (const m of matched) this.enqueue(guild, m.id, action);
    await this.flush(guild.id);
    return { matched, done: matched.length };
  }
}
