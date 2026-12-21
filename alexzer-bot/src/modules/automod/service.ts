import {
  AutoModerationActionType, AutoModerationRuleEventType, AutoModerationRuleKeywordPresetType, AutoModerationRuleTriggerType,
  type Guild, type GuildMember, type Message,
} from 'discord.js';
import type { Bot } from '../../client';
import { TTLCache } from '../../core/cache';
import { config } from '../../core/config';
import { enforce } from '../../core/enforce';
import { createLogger } from '../../core/logger';
import { collapseRepeats, deobfuscate, errMsg, foldText, joinSpaced } from '../../core/util';
import type { Violation } from '../../types';
import { QUICK, extractLinks, hostIs } from '../antiscam/ipshield';

const log = createLogger('automod');
const INVITE = /(?:discord\.gg|discordapp\.com\/invite|discord\.com\/invite|dsc\.gg|invite\.gg)\/([\w-]{2,32})/gi;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Auto-mod: blocked words (lookalike/leet-proof, no Scunthorpe problem), invites, links, plus Discord's native AutoMod rules. */
export class AutoModService {
  private readonly matchers = new Map<string, { key: string; re: RegExp | null; reC: RegExp | null }>();
  private readonly invites = new TTLCache<string, string | null>(600_000, 2000);

  constructor(private readonly bot: Bot) {}

  /** Two matchers per guild: exact folded words, and a stretched-letter-proof one (words of 4+ letters only, so short words never false-positive). */
  private matcher(guildId: string, words: string[]): { re: RegExp | null; reC: RegExp | null } {
    const key = words.join('\u0000');
    const cur = this.matchers.get(guildId);
    if (cur?.key === key) return cur;
    const build = (list: string[]) => {
      const parts = list.filter(Boolean).map((w) => {
        const star = w.endsWith('*');
        const core = esc(star ? w.slice(0, -1) : w).replace(/\s+/g, '\\s+');
        return star ? `(?<![a-z0-9])${core}[a-z0-9]*` : `(?<![a-z0-9])${core}(?![a-z0-9])`;
      });
      return parts.length ? new RegExp(parts.join('|'), 'i') : null;
    };
    const folded = words.map((w) => foldText(w.trim()));
    const next = { key, re: build(folded), reC: build(folded.map((w) => collapseRepeats(w)).filter((w) => w.replace('*', '').length >= 4)) };
    this.matchers.set(guildId, next);
    return next;
  }

  detect(m: Message<true>, member: GuildMember): Violation | null {
    const cfg = this.bot.settings.get(m.guildId).autoMod;
    if (!cfg.enabled || !m.content || this.bot.access.isStaff(member)) return null;
    const text = m.content;
    if (cfg.words.length) {
      const { re, reC } = this.matcher(m.guildId, cfg.words);
      const folded = foldText(text);
      if (re?.test(folded) || re?.test(joinSpaced(folded)) || reC?.test(collapseRepeats(folded))) return { kind: 'automod', reason: 'Blocked word', action: cfg.action, minutes: 10, severity: 'low' };
    }
    if (cfg.blockLinks && QUICK.test(text)) {
      const bad = extractLinks(text).find((l) => !cfg.allowedDomains.some((d) => hostIs(l.host, d)) && !hostIs(l.host, 'discord.com') && !hostIs(l.host, 'discordapp.com'));
      if (bad) return { kind: 'automod', reason: `Links are not allowed here (${bad.host})`, action: cfg.action, minutes: 10, severity: 'low' };
    }
    return null;
  }

  /** Codes of invite links in a message that still need resolving. */
  inviteCodes(m: Message): string[] {
    const cfg = this.bot.settings.get(m.guildId ?? '').autoMod;
    if (!cfg.enabled || !cfg.blockInvites || !m.content) return [];
    return [...deobfuscate(m.content).matchAll(INVITE)].map((x) => x[1]).slice(0, 3);
  }

  async resolveInvites(m: Message<true>, codes: string[], t0: number): Promise<void> {
    const cfg = this.bot.settings.get(m.guildId).autoMod;
    for (const code of codes) {
      let gid = this.invites.get(code);
      if (gid === undefined) {
        gid = (await this.bot.fetchInvite(code).catch(() => null))?.guild?.id ?? null;
        this.invites.set(code, gid);
      }
      if (gid === m.guildId || (gid && cfg.allowedInviteGuilds.includes(gid))) continue;
      await enforce(this.bot, m, { kind: 'invite', reason: 'Invite to another server', action: cfg.action, minutes: 10, severity: 'low' }, t0);
      return;
    }
  }

  /** Mirrors AlexZer's protection into Discord's own AutoMod (enforced server-side, even while the bot restarts). */
  async syncNative(guild: Guild): Promise<string[]> {
    const done: string[] = [];
    const settings = this.bot.settings.get(guild.id);
    const alert = settings.logging.channels.security;
    const exempt = settings.trustedRoles.filter((r) => guild.roles.cache.has(r)).slice(0, 20);
    const existing = await guild.autoModerationRules.fetch().catch(() => null);
    const T = AutoModerationRuleTriggerType;
    const specs = [
      { name: 'Profanity and slurs', triggerType: T.KeywordPreset, triggerMetadata: { presets: [AutoModerationRuleKeywordPresetType.Profanity, AutoModerationRuleKeywordPresetType.SexualContent, AutoModerationRuleKeywordPresetType.Slurs] } },
      { name: 'Mention spam', triggerType: T.MentionSpam, triggerMetadata: { mentionTotalLimit: 8, mentionRaidProtectionEnabled: true } },
      { name: 'Spam content', triggerType: T.Spam, triggerMetadata: {} },
      { name: 'Scam phrases', triggerType: T.Keyword, triggerMetadata: { keywordFilter: ['*free nitro*', '*nitro gift*', '*claim your nitro*', '*steam gift*', '*free discord nitro*'] } },
    ];
    for (const s of specs) {
      const name = `${config.brand}: ${s.name}`;
      const actions = [
        { type: AutoModerationActionType.BlockMessage, metadata: { customMessage: `Blocked by ${config.brand} AutoMod` } },
        ...(alert && guild.channels.cache.has(alert) ? [{ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alert } }] : []),
      ];
      try {
        const have = existing?.find((r) => r.name === name);
        const body = { name, eventType: AutoModerationRuleEventType.MessageSend, triggerType: s.triggerType, triggerMetadata: s.triggerMetadata, actions, enabled: true, exemptRoles: exempt, reason: `${config.brand} setup` };
        if (have) await have.edit(body as never);
        else await guild.autoModerationRules.create(body as never);
        done.push(s.name);
      } catch (err) {
        log.debug(`native rule "${s.name}" skipped: ${errMsg(err)}`);
      }
    }
    return done;
  }
}
