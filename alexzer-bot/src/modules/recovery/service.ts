import { AuditLogEvent as A, ChannelType, OverwriteType, Routes, type Guild, type GuildChannelCreateOptions, type NonThreadGuildBasedChannel } from 'discord.js';
import type { Bot } from '../../client';
import { download } from '../../core/http';
import { createLogger } from '../../core/logger';
import { errMsg, sleep } from '../../core/util';
import type { AuditEntry } from '../../types';

const log = createLogger('recovery');

export interface RoleSnap { id: string; name: string; color: number; hoist: boolean; mentionable: boolean; permissions: string; position: number }
export interface OverwriteSnap { id: string; type: number; allow: string; deny: string }
export interface ChannelSnap {
  id: string; name: string; type: number; parentId: string | null; position: number; topic?: string | null; nsfw?: boolean;
  rateLimitPerUser?: number; bitrate?: number; userLimit?: number; overwrites: OverwriteSnap[];
}
export interface EmojiSnap { id: string; name: string; animated: boolean; roles: string[] }
export interface StickerSnap { id: string; name: string; description: string | null; tags: string | null }
export interface GuildSnap {
  name: string; description: string | null; verificationLevel: number; defaultMessageNotifications: number; explicitContentFilter: number;
  afkChannelId: string | null; afkTimeout: number; systemChannelId: string | null; rulesChannelId: string | null; publicUpdatesChannelId: string | null;
}
export interface Snapshot {
  v: 2; takenAt: number; guild: GuildSnap; roles: RoleSnap[]; channels: ChannelSnap[]; emojis: EmojiSnap[]; stickers: StickerSnap[];
  roleMembers: Record<string, string[]>;
}

export interface Ledger {
  channels: Set<string>; roles: Set<string>; createdChannels: Set<string>; createdRoles: Set<string>;
  bans: Set<string>; emojis: Set<string>; stickers: Set<string>; stripped: Map<string, Set<string>>; touched: number;
}
export const newLedger = (): Ledger => ({
  channels: new Set(), roles: new Set(), createdChannels: new Set(), createdRoles: new Set(),
  bans: new Set(), emojis: new Set(), stickers: new Set(), stripped: new Map(), touched: 0,
});

export interface RestoreSummary {
  roles: number; channels: number; emojis: number; stickers: number; settings: number; messages: number;
  cleaned: number; unbanned: number; ms: number; notes: string[];
}
export const emptySummary = (): RestoreSummary => ({ roles: 0, channels: 0, emojis: 0, stickers: 0, settings: 0, messages: 0, cleaned: 0, unbanned: 0, ms: 0, notes: [] });

interface Filter { channels?: Set<string>; roles?: Set<string>; emojis?: Set<string>; stickers?: Set<string> }

const STRUCTURAL = new Set<number>([
  A.ChannelCreate, A.ChannelUpdate, A.ChannelDelete, A.ChannelOverwriteCreate, A.ChannelOverwriteUpdate, A.ChannelOverwriteDelete,
  A.RoleCreate, A.RoleUpdate, A.RoleDelete, A.EmojiCreate, A.EmojiUpdate, A.EmojiDelete,
  A.StickerCreate, A.StickerUpdate, A.StickerDelete, A.GuildUpdate,
]);

const GUILD_KEYS: Record<string, string> = {
  name: 'name', description: 'description', verification_level: 'verificationLevel',
  default_message_notifications: 'defaultMessageNotifications', explicit_content_filter: 'explicitContentFilter',
  afk_channel_id: 'afkChannel', afk_timeout: 'afkTimeout', system_channel_id: 'systemChannel',
  rules_channel_id: 'rulesChannel', public_updates_channel_id: 'publicUpdatesChannel',
};

/**
 * Auto-recovery: keeps a full snapshot of the server (roles, channels, permissions, emojis, stickers, branding,
 * settings, role members) plus the message vault, and rebuilds everything exactly as it was after a nuke.
 */
export class RecoveryService {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly taking = new Set<string>();

  constructor(private readonly bot: Bot) {}

  // ---------------------------------------------------------------- storage
  getSnapshot(guildId: string): Snapshot | null {
    const row = this.bot.db.get<{ data: string }>('SELECT data FROM snapshots WHERE guild_id = ?', guildId);
    if (!row) return null;
    try { return JSON.parse(row.data) as Snapshot; } catch { return null; }
  }

  private save(guildId: string, snap: Snapshot): void {
    this.bot.db.run('INSERT INTO snapshots (guild_id, data, taken_at) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET data = excluded.data, taken_at = excluded.taken_at', guildId, JSON.stringify(snap), snap.takenAt);
  }

  saveAsset(guildId: string, kind: string, id: string, name: string, meta: string | null, data: Buffer): void {
    this.bot.db.run('INSERT OR REPLACE INTO assets (guild_id, kind, asset_id, name, meta, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', guildId, kind, id, name, meta, data, Date.now());
  }

  asset(guildId: string, kind: string, id: string): { name: string | null; meta: string | null; data: Buffer | null } | undefined {
    const r = this.bot.db.get<{ name: string | null; meta: string | null; data: Uint8Array | null }>('SELECT name, meta, data FROM assets WHERE guild_id = ? AND kind = ? AND asset_id = ?', guildId, kind, id);
    return r ? { name: r.name, meta: r.meta, data: r.data ? Buffer.from(r.data) : null } : undefined;
  }

  // ---------------------------------------------------------------- snapshots
  async take(guild: Guild, { force = false } = {}): Promise<Snapshot | null> {
    const cfg = this.bot.settings.get(guild.id).recovery;
    if (!cfg.enabled && !force) return null;
    if (!force && this.bot.nuke.inIncident(guild.id)) return null;
    if (this.taking.has(guild.id)) return null;
    this.taking.add(guild.id);
    try {
      const roleMembers: Record<string, string[]> = {};
      if (cfg.saveRoleMembers && guild.memberCount <= 5000) {
        if (guild.members.cache.size < guild.memberCount * 0.9) await guild.members.fetch({ time: 30_000 }).catch(() => undefined);
        for (const m of guild.members.cache.values()) {
          for (const r of m.roles.cache.values()) if (r.id !== guild.id && !r.managed) (roleMembers[r.id] ??= []).push(m.id);
        }
      }
      const snap: Snapshot = {
        v: 2,
        takenAt: Date.now(),
        guild: {
          name: guild.name, description: guild.description, verificationLevel: guild.verificationLevel,
          defaultMessageNotifications: guild.defaultMessageNotifications, explicitContentFilter: guild.explicitContentFilter,
          afkChannelId: guild.afkChannelId, afkTimeout: guild.afkTimeout, systemChannelId: guild.systemChannelId,
          rulesChannelId: guild.rulesChannelId, publicUpdatesChannelId: guild.publicUpdatesChannelId,
        },
        roles: guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id).map((r) => ({
          id: r.id, name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield.toString(), position: r.position,
        })),
        channels: [...guild.channels.cache.values()].filter((c): c is NonThreadGuildBasedChannel => !c.isThread()).map((c) => ({
          id: c.id, name: c.name, type: c.type, parentId: c.parentId, position: c.rawPosition,
          topic: 'topic' in c ? c.topic : undefined,
          nsfw: 'nsfw' in c ? !!c.nsfw : undefined,
          rateLimitPerUser: 'rateLimitPerUser' in c ? (c.rateLimitPerUser ?? 0) : undefined,
          bitrate: 'bitrate' in c ? c.bitrate : undefined,
          userLimit: 'userLimit' in c ? c.userLimit : undefined,
          overwrites: [...c.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
        })),
        emojis: guild.emojis.cache.map((e) => ({ id: e.id, name: e.name ?? 'emoji', animated: !!e.animated, roles: [...e.roles.cache.keys()] })),
        stickers: guild.stickers.cache.map((s) => ({ id: s.id, name: s.name, description: s.description, tags: s.tags })),
        roleMembers,
      };
      await this.syncAssets(guild);
      this.save(guild.id, snap);
      return snap;
    } catch (err) {
      log.warn(`snapshot failed for ${guild.id}: ${errMsg(err)}`);
      return null;
    } finally {
      this.taking.delete(guild.id);
    }
  }

  /** Emoji / sticker / branding images are stored as blobs so they can be re-uploaded after deletion. */
  private async syncAssets(guild: Guild): Promise<void> {
    const have = new Set(this.bot.db.all<{ asset_id: string }>("SELECT asset_id FROM assets WHERE guild_id = ? AND kind IN ('emoji', 'sticker')", guild.id).map((r) => r.asset_id));
    for (const e of guild.emojis.cache.values()) {
      if (have.has(e.id)) continue;
      const buf = await download(`https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}?size=128&quality=lossless`, 400_000);
      if (buf) this.saveAsset(guild.id, 'emoji', e.id, e.name ?? 'emoji', null, buf);
    }
    for (const s of guild.stickers.cache.values()) {
      if (have.has(s.id)) continue;
      const buf = await download(s.url, 700_000);
      if (buf) this.saveAsset(guild.id, 'sticker', s.id, s.name, JSON.stringify({ description: s.description, tags: s.tags }), buf);
    }
    const live = new Set<string>([...guild.emojis.cache.keys(), ...guild.stickers.cache.keys()]);
    for (const id of have) if (!live.has(id)) this.bot.db.run("DELETE FROM assets WHERE guild_id = ? AND asset_id = ? AND kind IN ('emoji', 'sticker')", guild.id, id);

    const branding: [string, string | null, string | null][] = [
      ['guild-icon', guild.icon, guild.iconURL({ size: 1024, extension: guild.icon?.startsWith('a_') ? 'gif' : 'png' })],
      ['guild-banner', guild.banner, guild.bannerURL({ size: 1024, extension: guild.banner?.startsWith('a_') ? 'gif' : 'png' })],
      ['guild-splash', guild.splash, guild.splashURL({ size: 1024, extension: 'png' })],
    ];
    for (const [kind, hash, url] of branding) {
      if (!hash || !url) { this.bot.db.run('DELETE FROM assets WHERE guild_id = ? AND kind = ?', guild.id, kind); continue; }
      if (this.asset(guild.id, kind, kind)?.meta === hash) continue;
      const buf = await download(url, 8_000_000);
      if (buf) this.saveAsset(guild.id, kind, kind, kind, hash, buf);
    }
  }

  schedule(guildId: string, ms: number): void {
    clearTimeout(this.timers.get(guildId));
    this.timers.set(guildId, setTimeout(() => {
      this.timers.delete(guildId);
      const guild = this.bot.guilds.cache.get(guildId);
      if (guild) void this.take(guild);
    }, ms));
  }

  /** Structure changed by someone trusted (or by AlexZer): refresh the snapshot shortly after. */
  async onAudit(entry: AuditEntry, guild: Guild): Promise<void> {
    if (!STRUCTURAL.has(entry.action)) return;
    if (entry.executorId && !(await this.bot.access.trusted(guild, entry.executorId))) return;
    this.schedule(guild.id, 20_000);
  }

  async tick(): Promise<void> {
    const now = Date.now();
    for (const guild of this.bot.guilds.cache.values()) {
      const cfg = this.bot.settings.get(guild.id).recovery;
      if (!cfg.enabled) continue;
      const last = this.bot.db.get<{ taken_at: number }>('SELECT taken_at FROM snapshots WHERE guild_id = ?', guild.id)?.taken_at ?? 0;
      if (now - last < cfg.intervalMin * 60_000) continue;
      await this.take(guild);
      await sleep(1500);
    }
  }

  /** What exists in the snapshot but is missing from the server right now. */
  diff(guild: Guild): { channels: ChannelSnap[]; roles: RoleSnap[]; emojis: EmojiSnap[]; stickers: StickerSnap[] } {
    const snap = this.getSnapshot(guild.id);
    if (!snap) return { channels: [], roles: [], emojis: [], stickers: [] };
    return {
      channels: snap.channels.filter((c) => !guild.channels.cache.has(c.id) && !this.bot.vault.isReplaced(c.id)),
      roles: snap.roles.filter((r) => !guild.roles.cache.has(r.id)),
      emojis: snap.emojis.filter((e) => !guild.emojis.cache.has(e.id)),
      stickers: snap.stickers.filter((s) => !guild.stickers.cache.has(s.id)),
    };
  }

  // ---------------------------------------------------------------- restore
  async restoreMissing(guild: Guild, f: Filter = {}): Promise<RestoreSummary> {
    const t0 = Date.now();
    const sum = emptySummary();
    const snap = this.getSnapshot(guild.id);
    if (!snap) { sum.notes.push('No snapshot exists yet.'); return sum; }
    const want = (set: Set<string> | undefined, id: string) => !set || set.has(id);
    const map = new Map<string, string>();
    const chMap = new Map<string, string>();
    const reason = 'AlexZer auto-recovery';

    // roles
    const roles = snap.roles.filter((r) => !guild.roles.cache.has(r.id) && want(f.roles, r.id)).sort((a, b) => a.position - b.position);
    for (const r of roles) {
      try {
        const made = await this.bot.queue.add(() => guild.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), reason }));
        map.set(r.id, made.id);
        sum.roles++;
      } catch (err) { sum.notes.push(`role "${r.name}": ${errMsg(err)}`); }
    }
    if (map.size) await this.fixRolePositions(guild, snap, map);
    void this.reassignRoles(guild, snap, map);

    // emojis + stickers (independent of channels, run alongside)
    const media = this.restoreMedia(guild, snap, map, f, sum);

    // channels: categories first, then the rest in their original order
    const chans = snap.channels
      .filter((c) => !guild.channels.cache.has(c.id) && want(f.channels, c.id))
      .sort((a, b) => Number(b.type === ChannelType.GuildCategory) - Number(a.type === ChannelType.GuildCategory) || a.position - b.position);
    const created: { snap: ChannelSnap; id: string }[] = [];
    for (const c of chans) {
      if (this.bot.vault.isVaultChannel(guild.id, c.id) || this.bot.vault.isReplaced(c.id)) {
        const ch = await this.bot.vault.handleChannelDeleted(guild, c.id);
        if (ch) { chMap.set(c.id, ch.id); map.set(c.id, ch.id); sum.channels++; }
        continue;
      }
      try {
        const ch = await this.bot.queue.add(() => this.createChannel(guild, c, map));
        map.set(c.id, ch.id);
        chMap.set(c.id, ch.id);
        created.push({ snap: c, id: ch.id });
        sum.channels++;
      } catch (err) { sum.notes.push(`channel "${c.name}": ${errMsg(err)}`); }
    }
    if (created.length) {
      await guild.channels.setPositions(created.map((c) => ({ channel: c.id, position: c.snap.position }))).catch(() => undefined);
    }
    await media;
    if (map.size) this.applyIdMap(guild, snap, map, chMap);

    // messages + bot panels back into the rebuilt channels (background)
    void (async () => {
      let total = 0;
      const pairs = [...chMap];
      for (let i = 0; i < pairs.length; i += 4) {
        const done = await Promise.all(pairs.slice(i, i + 4).map(async ([oldId, newId]) => {
          const ch = guild.channels.cache.get(newId);
          return ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) ? this.bot.msgs.restoreChannel(oldId, ch).catch(() => 0) : 0;
        }));
        total += done.reduce((a, b) => a + b, 0);
      }
      if (chMap.size) {
        await this.bot.verification.ensurePanel(guild).catch(() => undefined);
        await this.bot.tickets.ensurePanel(guild).catch(() => undefined);
      }
      if (total) log.info(`restored ${total} messages into ${chMap.size} rebuilt channel(s) in ${guild.name}`);
    })();

    sum.ms = Date.now() - t0;
    return sum;
  }

  private async createChannel(guild: Guild, c: ChannelSnap, map: Map<string, string>): Promise<{ id: string }> {
    const overwrites = c.overwrites
      .map((o) => ({ id: map.get(o.id) ?? o.id, type: o.type as OverwriteType, allow: BigInt(o.allow), deny: BigInt(o.deny) }))
      .filter((o) => (o.type === OverwriteType.Role ? guild.roles.cache.has(o.id) : guild.members.cache.has(o.id)));
    const parent = c.parentId ? (map.get(c.parentId) ?? (guild.channels.cache.has(c.parentId) ? c.parentId : undefined)) : undefined;
    const opts: Record<string, unknown> = { name: c.name, type: c.type, parent, permissionOverwrites: overwrites, reason: 'AlexZer auto-recovery' };
    if (c.topic) opts.topic = c.topic;
    if (c.nsfw !== undefined) opts.nsfw = c.nsfw;
    if (c.rateLimitPerUser) opts.rateLimitPerUser = c.rateLimitPerUser;
    if (c.bitrate) opts.bitrate = Math.min(c.bitrate, guild.maximumBitrate);
    if (c.userLimit) opts.userLimit = c.userLimit;
    return (guild.channels as unknown as { create(o: GuildChannelCreateOptions): Promise<{ id: string }> }).create(opts as unknown as GuildChannelCreateOptions);
  }

  private async fixRolePositions(guild: Guild, snap: Snapshot, map: Map<string, string>): Promise<void> {
    const max = Math.max(1, (guild.members.me?.roles.highest.position ?? 2) - 1);
    const list = snap.roles.filter((r) => map.has(r.id)).map((r) => ({ role: map.get(r.id) as string, position: Math.min(r.position, max) }));
    if (list.length) await guild.roles.setPositions(list).catch((e) => log.debug(`role positions: ${errMsg(e)}`));
  }

  private async reassignRoles(guild: Guild, snap: Snapshot, map: Map<string, string>): Promise<void> {
    for (const [oldId, newId] of map) {
      for (const userId of snap.roleMembers[oldId] ?? []) {
        const m = guild.members.cache.get(userId);
        if (m) await this.bot.queue.add(() => m.roles.add(newId, 'AlexZer auto-recovery: role restored')).catch(() => undefined);
      }
    }
  }

  private async restoreMedia(guild: Guild, snap: Snapshot, map: Map<string, string>, f: Filter, sum: RestoreSummary): Promise<void> {
    for (const e of snap.emojis) {
      if (guild.emojis.cache.has(e.id) || (f.emojis && !f.emojis.has(e.id))) continue;
      const a = this.asset(guild.id, 'emoji', e.id);
      if (!a?.data) { sum.notes.push(`emoji "${e.name}": image was never archived`); continue; }
      try {
        const made = await this.bot.queue.add(() => guild.emojis.create({
          attachment: a.data as Buffer, name: e.name, roles: e.roles.map((r) => map.get(r) ?? r).filter((r) => guild.roles.cache.has(r)), reason: 'AlexZer auto-recovery',
        }));
        map.set(e.id, made.id);
        this.bot.db.run("UPDATE assets SET asset_id = ? WHERE guild_id = ? AND kind = 'emoji' AND asset_id = ?", made.id, guild.id, e.id);
        sum.emojis++;
      } catch (err) { sum.notes.push(`emoji "${e.name}": ${errMsg(err)}`); }
    }
    for (const s of snap.stickers) {
      if (guild.stickers.cache.has(s.id) || (f.stickers && !f.stickers.has(s.id))) continue;
      const a = this.asset(guild.id, 'sticker', s.id);
      if (!a?.data) continue;
      try {
        const made = await this.bot.queue.add(() => guild.stickers.create({
          file: a.data as Buffer, name: s.name, tags: s.tags ?? s.name, description: s.description ?? undefined, reason: 'AlexZer auto-recovery',
        }));
        map.set(s.id, made.id);
        this.bot.db.run("UPDATE assets SET asset_id = ? WHERE guild_id = ? AND kind = 'sticker' AND asset_id = ?", made.id, guild.id, s.id);
        sum.stickers++;
      } catch (err) { sum.notes.push(`sticker "${s.name}": ${errMsg(err)}`); }
    }
  }

  /** Re-point the snapshot, settings and database at the new IDs of everything that was recreated. */
  private applyIdMap(guild: Guild, snap: Snapshot, map: Map<string, string>, chMap: Map<string, string>): void {
    const swap = (json: string) => { let out = json; for (const [o, n] of map) out = out.replaceAll(`"${o}"`, `"${n}"`); return out; };
    this.save(guild.id, JSON.parse(swap(JSON.stringify(snap))) as Snapshot);
    this.bot.settings.replace(guild.id, JSON.parse(swap(JSON.stringify(this.bot.settings.get(guild.id)))));
    for (const [o, n] of chMap) {
      for (const [table, col] of [['tickets', 'channel_id'], ['reaction_roles', 'channel_id'], ['msg_archive', 'channel_id'], ['cases', 'log_channel_id']] as const) {
        this.bot.db.run(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`, n, o);
      }
    }
  }

  /** Puts the server settings back after an unauthorised change (uses the audit log's old values). */
  async revertGuildChanges(guild: Guild, changes: AuditEntry['changes']): Promise<string[]> {
    const patch: Record<string, unknown> = {};
    const done: string[] = [];
    for (const c of changes) {
      const key = GUILD_KEYS[c.key];
      if (key) { patch[key] = c.old ?? null; done.push(c.key); continue; }
      const kind = c.key === 'icon_hash' ? 'guild-icon' : c.key === 'banner_hash' ? 'guild-banner' : c.key === 'splash_hash' ? 'guild-splash' : null;
      const a = kind ? this.asset(guild.id, kind, kind) : undefined;
      if (kind && a?.data) { patch[kind === 'guild-icon' ? 'icon' : kind === 'guild-banner' ? 'banner' : 'splash'] = a.data; done.push(c.key); }
    }
    const vanity = changes.find((c) => c.key === 'vanity_url_code' && typeof c.old === 'string' && this.bot.settings.get(guild.id).antiNuke.vanityGuard);
    if (vanity) {
      // Best effort: Discord does not document this endpoint for bots, so a refusal is logged and ignored.
      await this.bot.rest.patch(Routes.guildVanityUrl(guild.id), { body: { code: vanity.old } }).then(() => done.push('vanity_url_code'), (e) => log.warn(`vanity revert refused: ${errMsg(e)}`));
    }
    if (patch && Object.keys(patch).length) await guild.edit({ ...patch, reason: '[AlexZer] reverted an unauthorised server change' } as never).catch((e) => { log.warn(`guild revert failed: ${errMsg(e)}`); done.length = 0; });
    return done;
  }

  /** Called by anti-nuke: undo everything one attacker did. */
  async recoverIncident(guild: Guild, led: Ledger): Promise<RestoreSummary> {
    const t0 = Date.now();
    const sum = emptySummary();
    for (const id of led.channels) if (this.bot.vault.isVaultChannel(guild.id, id)) await this.bot.vault.handleChannelDeleted(guild, id);

    const clean: Promise<unknown>[] = [];
    for (const id of led.createdChannels) {
      const ch = guild.channels.cache.get(id);
      if (ch) clean.push(this.bot.queue.add(() => ch.delete('[AlexZer] created during an attack') as Promise<unknown>).then(() => { sum.cleaned++; }, () => undefined));
    }
    for (const id of led.createdRoles) {
      const role = guild.roles.cache.get(id);
      if (role) clean.push(this.bot.queue.add(() => role.delete('[AlexZer] created during an attack')).then(() => { sum.cleaned++; }, () => undefined));
    }

    const r = await this.restoreMissing(guild, { channels: new Set(led.channels), roles: new Set(led.roles), emojis: new Set(led.emojis), stickers: new Set(led.stickers) });
    Object.assign(sum, { roles: r.roles, channels: r.channels, emojis: r.emojis, stickers: r.stickers, notes: r.notes });

    for (const id of led.bans) {
      await this.bot.queue.add(() => guild.members.unban(id, '[AlexZer] banned during an attack')).then(() => { sum.unbanned++; }, () => undefined);
    }
    for (const [uid, roles] of led.stripped) {
      const m = guild.members.cache.get(uid);
      const ids = [...roles].filter((r) => guild.roles.cache.has(r));
      if (m && ids.length) clean.push(this.bot.queue.add(() => m.roles.add(ids, '[AlexZer] roles removed during an attack')).then(() => { sum.cleaned++; }, () => undefined));
    }
    await Promise.allSettled(clean);
    led.stripped.clear();
    for (const set of [led.channels, led.roles, led.createdChannels, led.createdRoles, led.bans, led.emojis, led.stickers]) set.clear();
    sum.ms = Date.now() - t0;
    return sum;
  }
}
