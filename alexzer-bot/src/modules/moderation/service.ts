import type { EmbedBuilder, Guild, GuildMember, User } from 'discord.js';
import type { Bot } from '../../client';
import { config, type ColorKey } from '../../core/config';
import type { EmojiKey } from '../../core/emojis';
import { createLogger } from '../../core/logger';
import type { PunishAction } from '../../core/settings';
import { card } from '../../core/ui';
import { clip, errMsg, foldText, ts } from '../../core/util';

const log = createLogger('mod');

export type CaseType = 'ban' | 'tempban' | 'softban' | 'unban' | 'kick' | 'timeout' | 'untimeout' | 'warn' | 'quarantine' | 'release';
export interface CaseRow {
  id: number; guild_id: string; case_no: number; type: CaseType; user_id: string; mod_id: string; reason: string | null;
  created_at: number; expires_at: number | null; active: number; ref_case: number | null;
  log_channel_id: string | null; log_message_id: string | null;
}

export const CASE_STYLE: Record<CaseType, { label: string; emoji: EmojiKey; color: ColorKey }> = {
  ban: { label: 'Ban', emoji: 'ban', color: 'danger' },
  tempban: { label: 'Temp-ban', emoji: 'ban', color: 'danger' },
  softban: { label: 'Softban', emoji: 'ban', color: 'mod' },
  unban: { label: 'Unban', emoji: 'unlock', color: 'success' },
  kick: { label: 'Kick', emoji: 'kick', color: 'mod' },
  timeout: { label: 'Timeout', emoji: 'timeout', color: 'warning' },
  untimeout: { label: 'Timeout removed', emoji: 'unlock', color: 'success' },
  warn: { label: 'Warning', emoji: 'warn', color: 'warning' },
  quarantine: { label: 'Quarantine', emoji: 'lock', color: 'danger' },
  release: { label: 'Released', emoji: 'unlock', color: 'success' },
};

const MAX_TIMEOUT = 28 * 86_400_000;

export class ModerationService {
  constructor(private readonly bot: Bot) {}

  private get db() {
    return this.bot.db;
  }

  private get me(): string {
    return this.bot.user?.id ?? '0';
  }

  // ------------------------------------------------------------ case store
  createCase(guildId: string, type: CaseType, userId: string, modId: string, reason?: string | null, expiresAt?: number | null, ref?: number | null): CaseRow {
    return this.db.tx(() => {
      const next = this.db.get<{ n: number }>('SELECT COALESCE(MAX(case_no), 0) + 1 AS n FROM cases WHERE guild_id = ?', guildId)?.n ?? 1;
      this.db.run(
        'INSERT INTO cases (guild_id, case_no, type, user_id, mod_id, reason, created_at, expires_at, active, ref_case) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
        guildId, next, type, userId, modId, reason ?? null, Date.now(), expiresAt ?? null, ref ?? null,
      );
      return this.getCase(guildId, next) as CaseRow;
    });
  }

  getCase(guildId: string, no: number): CaseRow | undefined {
    return this.db.get<CaseRow>('SELECT * FROM cases WHERE guild_id = ? AND case_no = ?', guildId, no);
  }

  cases(guildId: string, userId: string, limit = 10): CaseRow[] {
    return this.db.all<CaseRow>('SELECT * FROM cases WHERE guild_id = ? AND user_id = ? ORDER BY case_no DESC LIMIT ?', guildId, userId, limit);
  }

  activeWarns(guildId: string, userId: string): CaseRow[] {
    return this.db.all<CaseRow>("SELECT * FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn' AND active = 1 ORDER BY case_no", guildId, userId);
  }

  caseEmbed(c: CaseRow): EmbedBuilder {
    const st = CASE_STYLE[c.type];
    const fields = [
      { name: 'Member', value: `<@${c.user_id}>\n\`${c.user_id}\``, inline: true },
      { name: 'Moderator', value: c.mod_id === this.me ? `${config.brand} (automatic)` : `<@${c.mod_id}>`, inline: true },
      { name: 'Reason', value: clip(c.reason ?? 'No reason provided', 900) },
    ];
    if (c.expires_at) fields.push({ name: c.type === 'tempban' ? 'Unbans' : 'Ends', value: ts(c.expires_at), inline: true });
    if (c.ref_case) fields.push({ name: 'Related', value: `Case #${c.ref_case}`, inline: true });
    return card(this.bot, { emoji: st.emoji, title: `Case #${c.case_no} • ${st.label}`, color: st.color, fields, footer: `${config.brand} • case ${c.case_no}` });
  }

  async publish(guild: Guild, c: CaseRow): Promise<void> {
    try {
      const msg = await this.bot.logs.send(guild, 'mod', this.caseEmbed(c));
      if (msg) this.db.run('UPDATE cases SET log_channel_id = ?, log_message_id = ? WHERE id = ?', msg.channelId, msg.id, c.id);
    } catch (err) {
      log.debug(`case publish failed: ${errMsg(err)}`);
    }
  }

  /** Edits the reason of a case and the original mod-log message in place (the vault archive is kept in sync). */
  async editReason(guild: Guild, c: CaseRow, reason: string): Promise<void> {
    this.db.run('UPDATE cases SET reason = ? WHERE id = ?', reason, c.id);
    if (!c.log_channel_id || !c.log_message_id) return;
    const ch = guild.channels.cache.get(c.log_channel_id);
    if (!ch || !('messages' in ch)) return;
    const msg = await ch.messages.fetch(c.log_message_id).catch(() => null);
    if (!msg) return;
    const embed = this.caseEmbed({ ...c, reason });
    await msg.edit({ embeds: [embed] }).catch(() => undefined);
    this.bot.vault.updatePayload(msg.id, embed);
  }

  private async dm(user: User, guild: Guild, type: CaseType, reason: string, until?: number | null): Promise<boolean> {
    if (!this.bot.settings.get(guild.id).moderation.dmOnAction) return false;
    const st = CASE_STYLE[type];
    const embed = card(this.bot, {
      emoji: st.emoji, title: `${st.label} in ${guild.name}`, color: st.color, thumb: false,
      desc: `**Reason:** ${clip(reason || 'No reason provided', 900)}${until ? `\n**Until:** ${ts(until, 'f')}` : ''}`,
    });
    return user.send({ embeds: [embed] }).then(() => true, () => false);
  }

  // ------------------------------------------------------------ actions
  async ban(guild: Guild, user: User, modId: string, reason: string, o: { deleteSeconds?: number; durationMs?: number; dm?: boolean } = {}): Promise<CaseRow> {
    const until = o.durationMs ? Date.now() + o.durationMs : null;
    if (o.dm !== false) await this.dm(user, guild, o.durationMs ? 'tempban' : 'ban', reason, until);
    await guild.members.ban(user.id, { reason: clip(`[${modId}] ${reason}`, 400), deleteMessageSeconds: Math.min(o.deleteSeconds ?? 0, 604_800) });
    const c = this.createCase(guild.id, o.durationMs ? 'tempban' : 'ban', user.id, modId, reason, until);
    this.db.run('INSERT OR REPLACE INTO ban_prints (guild_id, user_id, name, avatar, created_at) VALUES (?, ?, ?, ?, ?)', guild.id, user.id, foldText(user.username, false), user.avatar, Date.now());
    void this.publish(guild, c);
    return c;
  }

  async softban(guild: Guild, user: User, modId: string, reason: string): Promise<CaseRow> {
    await guild.members.ban(user.id, { reason: clip(`[Softban] ${reason}`, 400), deleteMessageSeconds: 86_400 });
    await guild.members.unban(user.id, 'Softban: ban removed').catch(() => undefined);
    const c = this.createCase(guild.id, 'softban', user.id, modId, reason);
    void this.publish(guild, c);
    return c;
  }

  async unban(guild: Guild, userId: string, modId: string, reason: string, ref?: number): Promise<CaseRow> {
    await guild.members.unban(userId, clip(reason, 400));
    this.db.run("UPDATE cases SET active = 0 WHERE guild_id = ? AND user_id = ? AND type = 'tempban' AND active = 1", guild.id, userId);
    const c = this.createCase(guild.id, 'unban', userId, modId, reason, null, ref);
    void this.publish(guild, c);
    return c;
  }

  async kick(member: GuildMember, modId: string, reason: string, dm = true): Promise<CaseRow> {
    if (dm) await this.dm(member.user, member.guild, 'kick', reason);
    await member.kick(clip(`[${modId}] ${reason}`, 400));
    const c = this.createCase(member.guild.id, 'kick', member.id, modId, reason);
    void this.publish(member.guild, c);
    return c;
  }

  async timeout(member: GuildMember, ms: number, modId: string, reason: string, dm = true): Promise<CaseRow> {
    const dur = Math.min(ms, MAX_TIMEOUT);
    const until = Date.now() + dur;
    await Promise.all([member.timeout(dur, clip(`[${modId}] ${reason}`, 400)), dm ? this.dm(member.user, member.guild, 'timeout', reason, until) : Promise.resolve(false)]);
    const c = this.createCase(member.guild.id, 'timeout', member.id, modId, reason, until);
    void this.publish(member.guild, c);
    return c;
  }

  async untimeout(member: GuildMember, modId: string, reason: string): Promise<CaseRow> {
    await member.timeout(null, clip(`[${modId}] ${reason}`, 400));
    const c = this.createCase(member.guild.id, 'untimeout', member.id, modId, reason);
    void this.publish(member.guild, c);
    return c;
  }

  async warn(member: GuildMember, modId: string, reason: string): Promise<{ case: CaseRow; count: number; auto?: CaseRow }> {
    const guild = member.guild;
    const c = this.createCase(guild.id, 'warn', member.id, modId, reason);
    await this.dm(member.user, guild, 'warn', reason);
    void this.publish(guild, c);
    const count = this.activeWarns(guild.id, member.id).length;
    const rule = this.bot.settings.get(guild.id).moderation.warnThresholds.find((t) => t.warns === count);
    let auto: CaseRow | undefined;
    if (rule) {
      const why = `Reached ${count} active warnings`;
      try {
        if (rule.action === 'timeout') auto = await this.timeout(member, rule.minutes * 60_000, this.me, why);
        else if (rule.action === 'kick') auto = await this.kick(member, this.me, why);
        else auto = await this.ban(guild, member.user, this.me, why);
        this.db.run('UPDATE cases SET ref_case = ? WHERE id = ?', c.case_no, auto.id);
      } catch (err) {
        log.warn(`warn-threshold action failed in ${guild.id}: ${errMsg(err)}`);
      }
    }
    return { case: c, count, auto };
  }

  async quarantine(member: GuildMember, modId: string, reason: string): Promise<CaseRow> {
    const guild = member.guild;
    const roleId = this.bot.settings.get(guild.id).roles.quarantine;
    if (!roleId || !guild.roles.cache.has(roleId)) throw new Error('No quarantine role exists yet. Run /setup first.');
    const saved = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.id !== roleId).map((r) => r.id);
    const keep = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
    this.db.run('INSERT OR REPLACE INTO quarantine (guild_id, user_id, roles, created_at) VALUES (?, ?, ?, ?)', guild.id, member.id, JSON.stringify(saved), Date.now());
    await member.roles.set([...keep, roleId], clip(reason, 400));
    const c = this.createCase(guild.id, 'quarantine', member.id, modId, reason);
    void this.publish(guild, c);
    return c;
  }

  async release(member: GuildMember, modId: string, reason: string): Promise<CaseRow> {
    const guild = member.guild;
    const row = this.db.get<{ roles: string }>('SELECT roles FROM quarantine WHERE guild_id = ? AND user_id = ?', guild.id, member.id);
    const restore = (row ? (JSON.parse(row.roles) as string[]) : []).filter((id) => guild.roles.cache.has(id));
    const keep = member.roles.cache.filter((r) => r.managed).map((r) => r.id);
    await member.roles.set([...keep, ...restore], clip(reason, 400));
    this.db.run('DELETE FROM quarantine WHERE guild_id = ? AND user_id = ?', guild.id, member.id);
    const c = this.createCase(guild.id, 'release', member.id, modId, reason);
    void this.publish(guild, c);
    return c;
  }

  /** Used by the automated guards (spam, scam, automod, alt, raid). Returns the case, or null when nothing was possible. */
  async applyAction(guild: Guild, member: GuildMember, action: PunishAction, reason: string, minutes = 10, auto = true): Promise<CaseRow | null> {
    try {
      switch (action) {
        case 'delete': return null;
        case 'warn': return (await this.warn(member, this.me, reason)).case;
        case 'timeout': return member.moderatable ? await this.timeout(member, minutes * 60_000, this.me, reason) : null;
        case 'kick': return member.kickable ? await this.kick(member, this.me, reason, !auto) : null;
        case 'softban': return member.bannable ? await this.softban(guild, member.user, this.me, reason) : null;
        case 'ban': return member.bannable ? await this.ban(guild, member.user, this.me, reason, { deleteSeconds: 3600, dm: !auto }) : null;
      }
    } catch (err) {
      log.warn(`could not apply ${action} to ${member.id} in ${guild.id}: ${errMsg(err)}`);
      return null;
    }
  }

  /** Temp-bans that ran out. */
  async processExpiries(): Promise<void> {
    const due = this.db.all<CaseRow>("SELECT * FROM cases WHERE active = 1 AND type = 'tempban' AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 25", Date.now());
    for (const c of due) {
      const guild = this.bot.guilds.cache.get(c.guild_id);
      this.db.run('UPDATE cases SET active = 0 WHERE id = ?', c.id);
      if (!guild) continue;
      await this.unban(guild, c.user_id, this.me, 'Temporary ban expired', c.case_no).catch((err) => log.debug(`expiry unban skipped: ${errMsg(err)}`));
    }
  }
}
