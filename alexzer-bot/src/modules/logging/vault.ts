import {
  AttachmentBuilder, ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits as P,
  type APIEmbed, type Guild, type Message, type OverwriteResolvable, type SendableChannels, type TextChannel,
} from 'discord.js';
import type { Bot } from '../../client';
import { TTLCache } from '../../core/cache';
import { config } from '../../core/config';
import { createLogger } from '../../core/logger';
import type { LogCategory } from '../../core/settings';
import { chunk, clip, errMsg, plural } from '../../core/util';
import { LOG_CATEGORIES } from './service';

const log = createLogger('vault');

interface Stored { embed: APIEmbed; files?: { name: string; b64: string }[] }
interface ArchiveRow { id: number; guild_id: string; category: LogCategory; channel_id: string; message_id: string | null; payload: string; created_at: number }

const MAX_FILE = 150 * 1024;
/** Everything that would let someone edit, delete or post into a log channel. */
const LOCK = P.SendMessages | P.AddReactions | P.ManageMessages | P.ManageChannels | P.ManageWebhooks | P.ManageRoles |
  P.CreateInstantInvite | P.MentionEveryone | P.SendMessagesInThreads | P.CreatePublicThreads | P.CreatePrivateThreads;
const READ = P.ViewChannel | P.ReadMessageHistory;

const embedSize = (e: APIEmbed): number =>
  (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0) + (e.author?.name.length ?? 0) +
  (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0);

/**
 * Log Vault: every log entry is archived in SQLite before it is posted, log channels are locked down, and if a
 * log message or channel is deleted/wiped (raid, nuke, rogue admin) the entries are re-posted in order.
 */
export class VaultService {
  private readonly rebuilt = new TTLCache<string, true>(3_600_000, 200);
  private readonly locks = new Set<string>();
  private readonly healTimers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly bot: Bot) {}

  private cfg(guildId: string) {
    return this.bot.settings.get(guildId);
  }

  isVaultChannel(guildId: string, channelId: string): boolean {
    return Object.values(this.cfg(guildId).logging.channels).includes(channelId);
  }

  /** True for a log channel that was already recreated (used to stop duplicate restores). */
  isReplaced(channelId: string): boolean {
    return this.rebuilt.has(channelId);
  }

  categoriesOf(guildId: string, channelId: string): LogCategory[] {
    return (Object.entries(this.cfg(guildId).logging.channels) as [LogCategory, string][]).filter(([, id]) => id === channelId).map(([c]) => c);
  }

  // ---------------------------------------------------------------- archive
  archive(guildId: string, category: LogCategory, channelId: string, embed: EmbedBuilder, files: AttachmentBuilder[] = []): number {
    const stored: Stored = { embed: embed.toJSON() };
    const kept: { name: string; b64: string }[] = [];
    for (const f of files) {
      const buf = f.attachment;
      if (Buffer.isBuffer(buf) && buf.length <= MAX_FILE) kept.push({ name: f.name ?? 'file.txt', b64: buf.toString('base64') });
    }
    if (kept.length) stored.files = kept;
    return this.bot.db.run(
      'INSERT INTO log_archive (guild_id, category, channel_id, message_id, payload, created_at) VALUES (?, ?, ?, NULL, ?, ?)',
      guildId, category, channelId, JSON.stringify(stored), Date.now(),
    ).lastId;
  }

  setMessage(rowId: number, messageId: string): void {
    this.bot.db.run('UPDATE log_archive SET message_id = ? WHERE id = ?', messageId, rowId);
  }

  /** Keeps the archive in sync when a log message is edited (e.g. a case reason changes). */
  updatePayload(messageId: string, embed: EmbedBuilder): void {
    this.bot.db.run('UPDATE log_archive SET payload = ? WHERE message_id = ? AND payload NOT LIKE \'%"files"%\'', JSON.stringify({ embed: embed.toJSON() } satisfies Stored), messageId);
  }

  count(guildId: string, category?: LogCategory): number {
    return category
      ? (this.bot.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ? AND category = ?', guildId, category)?.n ?? 0)
      : (this.bot.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ?', guildId)?.n ?? 0);
  }

  trim(): void {
    const guilds = this.bot.db.all<{ guild_id: string }>('SELECT guild_id FROM log_archive GROUP BY guild_id HAVING COUNT(*) > 500');
    for (const { guild_id } of guilds) {
      const keep = this.cfg(guild_id).vault.retention;
      this.bot.db.run('DELETE FROM log_archive WHERE guild_id = ? AND id NOT IN (SELECT id FROM log_archive WHERE guild_id = ? ORDER BY id DESC LIMIT ?)', guild_id, guild_id, keep);
    }
  }

  // ---------------------------------------------------------------- protection
  desiredOverwrites(guild: Guild, existing: TextChannel | null): OverwriteResolvable[] {
    const viewers = this.cfg(guild.id).vault.viewerRoles.filter((id) => guild.roles.cache.has(id));
    const list: OverwriteResolvable[] = [
      { id: guild.id, type: OverwriteType.Role, allow: 0n, deny: P.ViewChannel | LOCK },
      ...viewers.map((id): OverwriteResolvable => ({ id, type: OverwriteType.Role, allow: READ, deny: LOCK })),
    ];
    const me = this.bot.user?.id;
    if (me) {
      list.push({ id: me, type: OverwriteType.Member, allow: READ | P.SendMessages | P.EmbedLinks | P.AttachFiles | P.ManageChannels | P.ManageRoles, deny: 0n });
    }
    const taken = new Set(list.map((o) => (typeof o === 'object' && 'id' in o ? String(o.id) : '')));
    for (const o of existing?.permissionOverwrites.cache.values() ?? []) {
      if (taken.has(o.id)) continue;
      list.push({ id: o.id, type: o.type, allow: o.allow.bitfield & ~LOCK, deny: o.deny.bitfield | LOCK });
    }
    return list;
  }

  private isProtected(guild: Guild, ch: TextChannel): boolean {
    const everyone = ch.permissionOverwrites.cache.get(guild.id);
    const me = this.bot.user ? ch.permissionOverwrites.cache.get(this.bot.user.id) : undefined;
    return !!everyone?.deny.has(P.ViewChannel) && !!everyone.deny.has(P.ManageMessages) && !!me?.allow.has(P.SendMessages);
  }

  async protect(guild: Guild, ch: TextChannel): Promise<void> {
    await ch.permissionOverwrites.set(this.desiredOverwrites(guild, ch), 'AlexZer Vault: protect log channel');
  }

  /** Creates (or reuses) the log channel for `category` and keeps it locked down. */
  async ensureChannel(guild: Guild, category: LogCategory, parentId?: string): Promise<TextChannel> {
    const cfg = this.cfg(guild.id);
    const existing = cfg.logging.channels[category];
    const found = existing ? guild.channels.cache.get(existing) : undefined;
    if (found?.type === ChannelType.GuildText) {
      if (!this.isProtected(guild, found)) await this.protect(guild, found).catch((e) => log.warn(`protect failed: ${errMsg(e)}`));
      return found;
    }
    const ch = await guild.channels.create({
      name: LOG_CATEGORIES[category].channel,
      type: ChannelType.GuildText,
      parent: parentId ?? cfg.logging.categoryId,
      topic: `${LOG_CATEGORIES[category].blurb} | Protected by AlexZer Vault`,
      permissionOverwrites: this.desiredOverwrites(guild, null),
      reason: 'AlexZer: log channel',
    });
    this.bot.settings.update(guild.id, (s) => {
      s.logging.channels[category] = ch.id;
      s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic };
    });
    return ch;
  }

  // ---------------------------------------------------------------- restore
  private async repost(ch: SendableChannels, rows: ArchiveRow[]): Promise<number> {
    let sent = 0;
    let batch: ArchiveRow[] = [];
    let size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const rs = batch;
      batch = [];
      size = 0;
      const embeds: EmbedBuilder[] = [];
      const files: AttachmentBuilder[] = [];
      for (const r of rs) {
        const p = JSON.parse(r.payload) as Stored;
        const e = new EmbedBuilder(p.embed);
        e.setFooter({ text: clip(`${e.data.footer?.text ?? config.brand} • restored by Vault`, 2000), iconURL: e.data.footer?.icon_url });
        embeds.push(e);
        for (const f of p.files ?? []) files.push(new AttachmentBuilder(Buffer.from(f.b64, 'base64'), { name: f.name }));
      }
      try {
        const msg = await this.bot.keyed.run(`log:${ch.id}`, () => ch.send({ embeds, files }) as Promise<Message>, 400);
        this.bot.db.tx(() => { for (const r of rs) this.bot.db.run('UPDATE log_archive SET message_id = ?, channel_id = ? WHERE id = ?', msg.id, ch.id, r.id); });
        sent += rs.length;
      } catch (err) {
        log.warn(`could not restore ${plural(rs.length, 'log entry', 'log entries')}: ${errMsg(err)}`);
      }
    };
    for (const r of rows) {
      let p: Stored;
      try { p = JSON.parse(r.payload) as Stored; } catch { continue; }
      if (p.files?.length) { await flush(); batch = [r]; await flush(); continue; }
      const sz = embedSize(p.embed);
      if (batch.length >= 10 || size + sz > 5600) await flush();
      batch.push(r);
      size += sz;
    }
    await flush();
    return sent;
  }

  /** A single log message vanished: put it back. */
  async onMessagesDeleted(guildId: string, channelId: string, messageIds: string[]): Promise<void> {
    const cfg = this.cfg(guildId);
    if (!cfg.vault.enabled || !this.isVaultChannel(guildId, channelId) || !messageIds.length) return;
    const guild = this.bot.guilds.cache.get(guildId);
    const ch = guild?.channels.cache.get(channelId);
    if (!guild || !ch?.isSendable()) return;
    const rows: ArchiveRow[] = [];
    for (const ids of chunk(messageIds, 200)) {
      rows.push(...this.bot.db.all<ArchiveRow>(`SELECT * FROM log_archive WHERE guild_id = ? AND message_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, guildId, ...ids));
    }
    if (!rows.length) return;
    const restored = await this.repost(ch, rows);
    if (restored) log.info(`restored ${restored} deleted log entr${restored === 1 ? 'y' : 'ies'} in ${guild.name}`);
  }

  /** Re-post the newest archived entries of `categories` into `ch` (oldest first). */
  async replay(guild: Guild, ch: SendableChannels, categories: LogCategory[]): Promise<number> {
    if (!categories.length) return 0;
    const limit = this.cfg(guild.id).vault.replayLimit;
    const marks = categories.map(() => '?').join(',');
    const rows = this.bot.db.all<ArchiveRow>(
      `SELECT * FROM (SELECT * FROM log_archive WHERE guild_id = ? AND category IN (${marks}) ORDER BY id DESC LIMIT ?) ORDER BY id ASC`,
      guild.id, ...categories, limit,
    );
    return this.repost(ch, rows);
  }

  /** A log channel was deleted: recreate it (locked down) and replay its history. */
  async handleChannelDeleted(guild: Guild, channelId: string): Promise<TextChannel | null> {
    const cfg = this.cfg(guild.id);
    if (!cfg.vault.enabled || !this.isVaultChannel(guild.id, channelId) || this.locks.has(channelId)) return null;
    this.locks.add(channelId);
    try {
      const cats = this.categoriesOf(guild.id, channelId);
      const meta = cfg.vault.channelMeta[channelId];
      const parent = meta?.parentId && guild.channels.cache.has(meta.parentId) ? meta.parentId : cfg.logging.categoryId && guild.channels.cache.has(cfg.logging.categoryId) ? cfg.logging.categoryId : undefined;
      const ch = await guild.channels.create({
        name: meta?.name ?? LOG_CATEGORIES[cats[0]].channel,
        type: ChannelType.GuildText,
        parent,
        topic: meta?.topic ?? `${LOG_CATEGORIES[cats[0]].blurb} | Protected by AlexZer Vault`,
        permissionOverwrites: this.desiredOverwrites(guild, null),
        reason: 'AlexZer Vault: log channel was deleted, restoring it',
      });
      this.rebuilt.set(channelId, true);
      this.bot.settings.update(guild.id, (s) => {
        for (const c of cats) s.logging.channels[c] = ch.id;
        s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic };
        delete s.vault.channelMeta[channelId];
      });
      this.bot.db.run('UPDATE log_archive SET channel_id = ? WHERE guild_id = ? AND channel_id = ?', ch.id, guild.id, channelId);
      const restored = await this.replay(guild, ch, cats);
      await this.bot.logs.alert(guild, 'security', {
        emoji: 'vault', title: 'Log channel restored', color: 'success',
        desc: `A protected log channel was deleted. AlexZer recreated <#${ch.id}> and replayed ${plural(restored, 'entry', 'entries')} from the vault.`,
      });
      log.info(`rebuilt log channel #${ch.name} in ${guild.name} (${restored} entries replayed)`);
      return ch;
    } catch (err) {
      log.error(`could not rebuild log channel in ${guild.id}: ${errMsg(err)}`);
      return null;
    } finally {
      this.locks.delete(channelId);
    }
  }

  /** A trusted admin removed a log channel on purpose: stop protecting it (the archive is kept). */
  release(guild: Guild, channelId: string): void {
    const cats = this.categoriesOf(guild.id, channelId);
    if (!cats.length) return;
    this.bot.settings.update(guild.id, (s) => { for (const c of cats) delete s.logging.channels[c]; delete s.vault.channelMeta[channelId]; });
    log.info(`log channel ${channelId} removed by a trusted user; mapping released for ${guild.id}`);
  }

  requestHeal(guild: Guild): void {
    if (this.healTimers.has(guild.id)) return;
    this.healTimers.set(guild.id, setTimeout(() => {
      this.healTimers.delete(guild.id);
      void this.heal(guild).catch((e) => log.warn(`heal failed: ${errMsg(e)}`));
    }, 5000));
  }

  /** Make sure every log channel exists, is locked down and still has its history. `deep` also checks for wiped channels. */
  async heal(guild: Guild, deep = false): Promise<{ rebuilt: number; protectedNow: number; replayed: number }> {
    const out = { rebuilt: 0, protectedNow: 0, replayed: 0 };
    const cfg = this.cfg(guild.id);
    if (!cfg.vault.enabled) return out;
    for (const channelId of new Set(Object.values(cfg.logging.channels))) {
      const ch = guild.channels.cache.get(channelId);
      if (!ch) {
        if (await this.handleChannelDeleted(guild, channelId)) out.rebuilt++;
        continue;
      }
      if (ch.type !== ChannelType.GuildText) continue;
      if (!this.isProtected(guild, ch)) {
        await this.protect(guild, ch).then(() => out.protectedNow++).catch((e) => log.warn(`protect failed: ${errMsg(e)}`));
      }
      if (deep) {
        const latest = await ch.messages.fetch({ limit: 1 }).catch(() => null);
        const cats = this.categoriesOf(guild.id, channelId);
        const had = this.bot.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ? AND channel_id = ? AND message_id IS NOT NULL`, guild.id, channelId)?.n ?? 0;
        if (latest && latest.size === 0 && had > 0) out.replayed += await this.replay(guild, ch, cats);
      }
    }
    return out;
  }
}
