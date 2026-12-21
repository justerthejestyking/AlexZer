import type { Message } from 'discord.js';
import type { Bot } from '../../client';
import { TTLCache } from '../../core/cache';
import { config } from '../../core/config';
import { enforce } from '../../core/enforce';
import { redirectTarget } from '../../core/http';
import { createLogger } from '../../core/logger';
import { nowMs } from '../../core/metrics';
import { deobfuscate, errMsg } from '../../core/util';
import type { Violation } from '../../types';
import { BUILTIN_ALLOW, QUICK, SCAM_DOMAINS, SHORTENERS, analyzeLink, extractLinks, hostIs, matchesDomain, type Link } from './ipshield';

const log = createLogger('antiscam');
const DAY = 86_400_000;
const THRESHOLD = { low: 8, medium: 6, high: 4 } as const;
const SCAM_TEXT = /free\s+(?:discord\s+)?nitro|nitro\s+(?:gift|giveaway|for\s+free)|steam\s+(?:gift|giveaway)|you(?:'ve|\s+have)?\s+(?:been\s+)?gifted|claim\s+your|airdrop|crypto\s+giveaway|wallet\s+(?:connect|verify)|limited\s+time\s+offer|click\s+(?:here\s+)?to\s+(?:claim|verify)|account\s+(?:will\s+be\s+)?(?:suspended|disabled|banned)/i;

export interface ScanResult { score: number; reasons: string[]; hit: boolean; logger: boolean }

/** Anti-scam + IP-logger shield. 100% local heuristics and lists, no API or AI keys. */
export class AntiScamService {
  private feed = new Set<string>();
  private readonly resolved = new TTLCache<string, string>(600_000, 2000);

  constructor(private readonly bot: Bot) {}

  get feedSize(): number {
    return this.feed.size;
  }

  /** Public community phishing list (plain domain list, no key). Falls back to the last copy stored in the database. */
  async loadFeed(): Promise<void> {
    const cached = this.bot.db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'scam-feed'");
    if (cached) try { this.feed = new Set(JSON.parse(cached.value) as string[]); } catch { /* ignore */ }
    if (!config.scamFeedUrl) return;
    try {
      const res = await fetch(config.scamFeedUrl, { headers: { 'X-Identity': config.scamFeedIdentity }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as unknown;
      const list = (Array.isArray(body) ? body : ((body as { domains?: unknown[] }).domains ?? [])).filter((d): d is string => typeof d === 'string').map((d) => d.toLowerCase());
      if (list.length && list.length < 300_000) {
        this.feed = new Set(list);
        const json = JSON.stringify(list);
        if (json.length < 4_000_000) this.bot.db.run("INSERT OR REPLACE INTO kv (key, value) VALUES ('scam-feed', ?)", json);
        log.info(`scam feed loaded: ${list.length.toLocaleString('en-US')} domains`);
      }
    } catch (err) {
      log.warn(`scam feed unavailable (${errMsg(err)}); using ${this.feed.size.toLocaleString('en-US')} cached domains`);
    }
  }

  private isAllowed(host: string, allowed: string[]): boolean {
    return matchesDomain(host, BUILTIN_ALLOW) || allowed.some((d) => hostIs(host, d));
  }

  scan(text: string, extraUrls: string[], o: { guildId: string; accountAgeMs?: number; joinedAgoMs?: number }): ScanResult {
    const cfg = this.bot.settings.get(o.guildId).antiScam;
    const res: ScanResult = { score: 0, reasons: [], hit: false, logger: false };
    const links = extractLinks(text, extraUrls);
    if (!links.length) return res;
    for (const l of links) {
      if (this.isAllowed(l.host, cfg.allowedDomains)) continue;
      if (matchesDomain(l.host, this.feed) || matchesDomain(l.host, SCAM_DOMAINS) || cfg.blockedDomains.some((d) => hostIs(l.host, d))) {
        res.hit = true; res.score += 10; res.reasons.push(`Known scam / phishing domain: ${l.host}`);
        continue;
      }
      const a = analyzeLink(l, { ipShield: cfg.ipShield });
      res.score += a.score;
      res.reasons.push(...a.reasons);
      if (a.logger) res.logger = true;
    }
    if (res.score === 0) return res;
    const lower = text.toLowerCase();
    if (SCAM_TEXT.test(lower)) { res.score += 3; res.reasons.push('Scam-style wording next to a link'); }
    if (/@(?:everyone|here)/.test(lower)) { res.score += 2; res.reasons.push('Mass-ping bait with a link'); }
    if (o.accountAgeMs !== undefined && o.accountAgeMs < 7 * DAY) { res.score += 2; res.reasons.push('Account is under 7 days old'); }
    if (o.joinedAgoMs !== undefined && o.joinedAgoMs < 600_000) { res.score += 1; res.reasons.push('Joined moments ago'); }
    res.reasons = [...new Set(res.reasons)];
    return res;
  }

  private verdict(r: ScanResult, cfg: ReturnType<Bot['settings']['get']>['antiScam']): Violation | null {
    if (r.hit || r.logger) {
      return { kind: r.logger ? 'iplogger' : 'scam', reason: r.reasons[0] ?? 'Scam link', action: cfg.action, minutes: cfg.timeoutMinutes, severity: 'high' };
    }
    if (r.score >= THRESHOLD[cfg.sensitivity]) {
      return { kind: 'scam', reason: `Suspicious link (score ${r.score}): ${r.reasons.slice(0, 2).join('; ')}`, action: cfg.heuristicAction, minutes: cfg.timeoutMinutes, severity: 'high' };
    }
    return null;
  }

  /** Synchronous verdict for a message (content + embed URLs). */
  detect(m: Message): Violation | null {
    if (!m.guildId) return null;
    const cfg = this.bot.settings.get(m.guildId).antiScam;
    if (!cfg.enabled) return null;
    const raw = m.content ?? '';
    const text = deobfuscate(raw);
    const embedUrls = m.embeds.flatMap((e) => [e.url, e.data.image?.url, e.data.thumbnail?.url, e.data.video?.url]).filter((u): u is string => !!u);
    if (!embedUrls.length && !QUICK.test(text)) return null;
    const joined = m.member?.joinedTimestamp;
    const r = this.scan(text, embedUrls, { guildId: m.guildId, accountAgeMs: Date.now() - m.author.createdTimestamp, joinedAgoMs: joined ? Date.now() - joined : undefined });
    return this.verdict(r, cfg);
  }

  /** Shortener links that still need to be followed (one hop at a time, never touching the destination). */
  shortenerLinks(m: Message): Link[] {
    const cfg = this.bot.settings.get(m.guildId ?? '').antiScam;
    if (!cfg.enabled || !cfg.resolveShorteners || !m.content || !QUICK.test(m.content)) return [];
    return extractLinks(m.content).filter((l) => SHORTENERS.has(l.host));
  }

  async resolveAndEnforce(m: Message<true>, links: Link[], t0: number): Promise<void> {
    const cfg = this.bot.settings.get(m.guildId).antiScam;
    for (const l of links.slice(0, 3)) {
      let cur = this.resolved.get(l.url);
      if (!cur) {
        cur = l.url;
        for (let hop = 0; hop < 3; hop++) {
          const host = new URL(cur).hostname.toLowerCase().replace(/^www\./, '');
          if (!SHORTENERS.has(host)) break;
          const next = await redirectTarget(cur);
          if (!next) break;
          cur = next;
        }
        this.resolved.set(l.url, cur);
      }
      if (cur === l.url) continue;
      const r = this.scan(cur, [], { guildId: m.guildId, accountAgeMs: Date.now() - m.author.createdTimestamp });
      const v = this.verdict({ ...r, score: r.score + 2 }, cfg);
      if (v) {
        v.reason = `${v.reason} (shortened link resolved to ${new URL(cur).hostname})`;
        await enforce(this.bot, m, v, t0 ?? nowMs());
        return;
      }
    }
  }
}
