import { PermissionFlagsBits as P, type CategoryChannel, type Guild, type OverwriteResolvable, type Role, type TextChannel, ChannelType } from 'discord.js';
import type { Bot } from '../../client';
import { permNames } from '../../core/access';
import { ActionQueue } from '../../core/ratelimit';
import type { LogCategory } from '../../core/settings';
import { errMsg } from '../../core/util';
import { LOG_CATEGORIES } from '../logging/service';

export type SetupMode = 'full' | 'security';
export interface Step { label: string; state: 'run' | 'ok' | 'fail'; note?: string }

const REQUIRED = P.ManageRoles | P.ManageChannels | P.ManageGuild | P.ViewAuditLog | P.BanMembers | P.KickMembers | P.ModerateMembers | P.ManageMessages | P.ManageWebhooks | P.EmbedLinks | P.AttachFiles;

/** /setup: builds the roles, locked log vault, verification, tickets and switches every protection on. Safe to re-run. */
export class SetupService {
  private readonly running = new Set<string>();
  private readonly fast = new ActionQueue(8, 0);

  constructor(private readonly bot: Bot) {}

  busy(guildId: string): boolean {
    return this.running.has(guildId);
  }

  missing(guild: Guild): string[] {
    const me = guild.members.me;
    if (!me) return ['everything'];
    return me.permissions.has(P.Administrator) ? [] : permNames(REQUIRED & ~me.permissions.bitfield);
  }

  private remember(guild: Guild, key: string, id: string): void {
    this.bot.settings.update(guild.id, (s) => { s.setup.ids[key] = id; });
  }

  private async role(guild: Guild, key: string, name: string, color: number): Promise<Role> {
    const known = this.bot.settings.get(guild.id).setup.ids[key];
    const found = (known ? guild.roles.cache.get(known) : undefined) ?? guild.roles.cache.find((r) => r.name === name && !r.managed);
    const role = found ?? (await guild.roles.create({ name, color, permissions: 0n, reason: 'AlexZer setup' }));
    this.remember(guild, key, role.id);
    return role;
  }

  private async category(guild: Guild, key: string, name: string, overwrites: OverwriteResolvable[]): Promise<CategoryChannel> {
    const known = this.bot.settings.get(guild.id).setup.ids[key];
    const found = (known ? guild.channels.cache.get(known) : undefined) ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === name);
    const cat = found?.type === ChannelType.GuildCategory ? found : await guild.channels.create({ name, type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: 'AlexZer setup' });
    this.remember(guild, key, cat.id);
    return cat;
  }

  private async text(guild: Guild, key: string, name: string, parent: string | undefined, overwrites: OverwriteResolvable[], topic: string): Promise<TextChannel> {
    const known = this.bot.settings.get(guild.id).setup.ids[key];
    const found = (known ? guild.channels.cache.get(known) : undefined) ?? guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === name && c.parentId === (parent ?? null));
    const ch = found?.type === ChannelType.GuildText ? found : await guild.channels.create({ name, type: ChannelType.GuildText, parent, topic, permissionOverwrites: overwrites, reason: 'AlexZer setup' });
    this.remember(guild, key, ch.id);
    return ch;
  }

  async run(guild: Guild, mode: SetupMode, onStep: (steps: Step[]) => Promise<unknown>): Promise<Step[]> {
    if (this.running.has(guild.id)) throw new Error('Setup is already running in this server.');
    this.running.add(guild.id);
    const steps: Step[] = [];
    const full = mode === 'full';
    const me = this.bot.user?.id ?? '';
    const step = async (label: string, fn: () => Promise<string | void>): Promise<boolean> => {
      const entry: Step = { label, state: 'run' };
      steps.push(entry);
      await onStep(steps).catch(() => undefined);
      try { entry.note = (await fn()) || undefined; entry.state = 'ok'; } catch (e) { entry.state = 'fail'; entry.note = errMsg(e); }
      await onStep(steps).catch(() => undefined);
      return entry.state === 'ok';
    };
    try {
      if (!(await step('Checking my permissions', async () => { const m = this.missing(guild); if (m.length) throw new Error(`I am missing: ${m.join(', ')}`); }))) return steps;

      let staff!: Role; let verified!: Role; let unverified!: Role; let quarantine!: Role;
      await step('Creating roles', async () => {
        [staff, verified, unverified, quarantine] = await Promise.all([
          this.role(guild, 'role-staff', 'AlexZer Staff', 0x7c5cff), this.role(guild, 'role-verified', 'Verified', 0x2ecc71),
          this.role(guild, 'role-unverified', 'Unverified', 0x95a5a6), this.role(guild, 'role-quarantine', 'Quarantine', 0xff4757),
        ]);
        this.bot.settings.update(guild.id, (s) => {
          s.roles = { quarantine: quarantine.id, unverified: unverified.id, verified: verified.id };
          s.tickets.supportRoleIds = [staff.id];
          s.vault.viewerRoles = [staff.id];
        });
        return 'Staff, Verified, Unverified, Quarantine';
      });

      let logsCat: CategoryChannel | undefined;
      await step('Building the protected log vault', async () => {
        logsCat = await this.category(guild, 'cat-logs', 'AlexZer Logs', [
          { id: guild.id, deny: [P.ViewChannel] }, { id: staff.id, allow: [P.ViewChannel, P.ReadMessageHistory] },
          { id: me, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels, P.ManageRoles] },
        ]);
        this.bot.settings.update(guild.id, (s) => { s.logging.categoryId = logsCat?.id; s.logging.enabled = true; s.vault.enabled = true; });
        for (const key of Object.keys(LOG_CATEGORIES) as LogCategory[]) await this.bot.vault.ensureChannel(guild, key, logsCat.id);
        await this.bot.vault.heal(guild);
        return `${Object.keys(LOG_CATEGORIES).length} locked log channels with archive and auto-restore`;
      });

      let verifyId: string | undefined;
      let ticketCat: CategoryChannel | undefined;
      if (full) {
        await step('Setting up verification', async () => {
          const ch = await this.text(guild, 'chan-verify', 'verify', undefined, [
            { id: guild.id, deny: [P.SendMessages, P.AddReactions] }, { id: unverified.id, allow: [P.ViewChannel, P.ReadMessageHistory] },
            { id: verified.id, deny: [P.ViewChannel] }, { id: quarantine.id, deny: [P.ViewChannel] },
            { id: me, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks] },
          ], 'Press Verify to enter the server');
          verifyId = ch.id;
          this.bot.settings.update(guild.id, (s) => { s.verification.enabled = true; s.verification.channelId = ch.id; });
          await this.bot.verification.ensurePanel(guild);
          return `#${ch.name}`;
        });
        await step('Setting up tickets', async () => {
          ticketCat = await this.category(guild, 'cat-tickets', 'Tickets', [
            { id: guild.id, deny: [P.ViewChannel] }, { id: staff.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] },
            { id: me, allow: [P.ViewChannel, P.SendMessages, P.ManageChannels] },
          ]);
          const ch = await this.text(guild, 'chan-tickets', 'open-a-ticket', undefined, [
            { id: guild.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] }, { id: me, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks] },
          ], 'Open a private ticket with the team');
          this.bot.settings.update(guild.id, (s) => { s.tickets.enabled = true; s.tickets.categoryId = ticketCat?.id; s.tickets.panelChannelId = ch.id; });
          await this.bot.tickets.ensurePanel(guild);
          return `#${ch.name}`;
        });
      }

      await step('Switching every protection on', async () => {
        this.bot.settings.update(guild.id, (s) => {
          s.antiNuke.enabled = true; s.antiRaid.enabled = true; s.antiSpam.enabled = true; s.antiScam.enabled = true; s.antiScam.ipShield = true;
          s.antiAlt.enabled = true; s.autoMod.enabled = true; s.unNsfw.enabled = true; s.recovery.enabled = true;
          s.recovery.messages.enabled = true; s.setup.completedAt = Date.now();
        });
        return 'anti-nuke, anti-raid, anti-spam, anti-scam + IP shield, anti-alt, auto-mod, un-NSFW, recovery';
      });

      await step("Syncing Discord's own AutoMod", async () => {
        const done = await this.bot.automod.syncNative(guild);
        return done.length ? `${done.length} native rules` : 'no native rules could be created (limit or permission)';
      });

      if (full) {
        await step('Locking channels for unverified members', async () => {
          const skip = new Set([verifyId, logsCat?.id, ticketCat?.id].filter(Boolean) as string[]);
          const targets = [...guild.channels.cache.values()].filter((c) => !skip.has(c.id) && !(c.parentId && skip.has(c.parentId)) && 'permissionOverwrites' in c);
          const res = await Promise.allSettled(targets.map((c) => this.fast.add(async () => {
            const ch = c as unknown as { permissionOverwrites: { edit(r: Role, o: object, x: object): Promise<unknown> } };
            await ch.permissionOverwrites.edit(unverified, { ViewChannel: false }, { reason: 'AlexZer verification gate' });
            await ch.permissionOverwrites.edit(quarantine, { ViewChannel: false, SendMessages: false }, { reason: 'AlexZer quarantine' });
          })));
          const bad = res.filter((r) => r.status === 'rejected').length;
          return `${targets.length - bad} channels gated${bad ? `, ${bad} could not be edited` : ''}`;
        });
      }

      await step('Taking the first full snapshot', async () => {
        const s = await this.bot.recovery.take(guild, { force: true });
        return s ? `${s.channels.length} channels, ${s.roles.length} roles, ${s.emojis.length} emojis, ${s.stickers.length} stickers saved` : 'snapshot failed';
      });
      return steps;
    } finally {
      this.running.delete(guild.id);
    }
  }
}
