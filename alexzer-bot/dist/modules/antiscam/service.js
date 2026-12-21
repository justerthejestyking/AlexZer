"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AntiScamService = void 0;
const cache_1 = require("../../core/cache");
const config_1 = require("../../core/config");
const enforce_1 = require("../../core/enforce");
const http_1 = require("../../core/http");
const logger_1 = require("../../core/logger");
const metrics_1 = require("../../core/metrics");
const util_1 = require("../../core/util");
const ipshield_1 = require("./ipshield");
const log = (0, logger_1.createLogger)('antiscam');
const DAY = 86_400_000;
const THRESHOLD = { low: 8, medium: 6, high: 4 };
const SCAM_TEXT = /free\s+(?:discord\s+)?nitro|nitro\s+(?:gift|giveaway|for\s+free)|steam\s+(?:gift|giveaway)|you(?:'ve|\s+have)?\s+(?:been\s+)?gifted|claim\s+your|airdrop|crypto\s+giveaway|wallet\s+(?:connect|verify)|limited\s+time\s+offer|click\s+(?:here\s+)?to\s+(?:claim|verify)|account\s+(?:will\s+be\s+)?(?:suspended|disabled|banned)/i;
/** Anti-scam + IP-logger shield. 100% local heuristics and lists, no API or AI keys. */
class AntiScamService {
    bot;
    feed = new Set();
    resolved = new cache_1.TTLCache(600_000, 2000);
    constructor(bot) {
        this.bot = bot;
    }
    get feedSize() {
        return this.feed.size;
    }
    /** Public community phishing list (plain domain list, no key). Falls back to the last copy stored in the database. */
    async loadFeed() {
        const cached = this.bot.db.get("SELECT value FROM kv WHERE key = 'scam-feed'");
        if (cached)
            try {
                this.feed = new Set(JSON.parse(cached.value));
            }
            catch { /* ignore */ }
        if (!config_1.config.scamFeedUrl)
            return;
        try {
            const res = await fetch(config_1.config.scamFeedUrl, { headers: { 'X-Identity': config_1.config.scamFeedIdentity }, signal: AbortSignal.timeout(10_000) });
            if (!res.ok)
                throw new Error(`HTTP ${res.status}`);
            const body = (await res.json());
            const list = (Array.isArray(body) ? body : (body.domains ?? [])).filter((d) => typeof d === 'string').map((d) => d.toLowerCase());
            if (list.length && list.length < 300_000) {
                this.feed = new Set(list);
                const json = JSON.stringify(list);
                if (json.length < 4_000_000)
                    this.bot.db.run("INSERT OR REPLACE INTO kv (key, value) VALUES ('scam-feed', ?)", json);
                log.info(`scam feed loaded: ${list.length.toLocaleString('en-US')} domains`);
            }
        }
        catch (err) {
            log.warn(`scam feed unavailable (${(0, util_1.errMsg)(err)}); using ${this.feed.size.toLocaleString('en-US')} cached domains`);
        }
    }
    isAllowed(host, allowed) {
        return (0, ipshield_1.matchesDomain)(host, ipshield_1.BUILTIN_ALLOW) || allowed.some((d) => (0, ipshield_1.hostIs)(host, d));
    }
    scan(text, extraUrls, o) {
        const cfg = this.bot.settings.get(o.guildId).antiScam;
        const res = { score: 0, reasons: [], hit: false, logger: false };
        const links = (0, ipshield_1.extractLinks)(text, extraUrls);
        if (!links.length)
            return res;
        for (const l of links) {
            if (this.isAllowed(l.host, cfg.allowedDomains))
                continue;
            if ((0, ipshield_1.matchesDomain)(l.host, this.feed) || (0, ipshield_1.matchesDomain)(l.host, ipshield_1.SCAM_DOMAINS) || cfg.blockedDomains.some((d) => (0, ipshield_1.hostIs)(l.host, d))) {
                res.hit = true;
                res.score += 10;
                res.reasons.push(`Known scam / phishing domain: ${l.host}`);
                continue;
            }
            const a = (0, ipshield_1.analyzeLink)(l, { ipShield: cfg.ipShield });
            res.score += a.score;
            res.reasons.push(...a.reasons);
            if (a.logger)
                res.logger = true;
        }
        if (res.score === 0)
            return res;
        const lower = text.toLowerCase();
        if (SCAM_TEXT.test(lower)) {
            res.score += 3;
            res.reasons.push('Scam-style wording next to a link');
        }
        if (/@(?:everyone|here)/.test(lower)) {
            res.score += 2;
            res.reasons.push('Mass-ping bait with a link');
        }
        if (o.accountAgeMs !== undefined && o.accountAgeMs < 7 * DAY) {
            res.score += 2;
            res.reasons.push('Account is under 7 days old');
        }
        if (o.joinedAgoMs !== undefined && o.joinedAgoMs < 600_000) {
            res.score += 1;
            res.reasons.push('Joined moments ago');
        }
        res.reasons = [...new Set(res.reasons)];
        return res;
    }
    verdict(r, cfg) {
        if (r.hit || r.logger) {
            return { kind: r.logger ? 'iplogger' : 'scam', reason: r.reasons[0] ?? 'Scam link', action: cfg.action, minutes: cfg.timeoutMinutes, severity: 'high' };
        }
        if (r.score >= THRESHOLD[cfg.sensitivity]) {
            return { kind: 'scam', reason: `Suspicious link (score ${r.score}): ${r.reasons.slice(0, 2).join('; ')}`, action: cfg.heuristicAction, minutes: cfg.timeoutMinutes, severity: 'high' };
        }
        return null;
    }
    /** Synchronous verdict for a message (content + embed URLs). */
    detect(m) {
        if (!m.guildId)
            return null;
        const cfg = this.bot.settings.get(m.guildId).antiScam;
        if (!cfg.enabled)
            return null;
        const raw = m.content ?? '';
        const text = (0, util_1.deobfuscate)(raw);
        const embedUrls = m.embeds.flatMap((e) => [e.url, e.data.image?.url, e.data.thumbnail?.url, e.data.video?.url]).filter((u) => !!u);
        if (!embedUrls.length && !ipshield_1.QUICK.test(text))
            return null;
        const joined = m.member?.joinedTimestamp;
        const r = this.scan(text, embedUrls, { guildId: m.guildId, accountAgeMs: Date.now() - m.author.createdTimestamp, joinedAgoMs: joined ? Date.now() - joined : undefined });
        return this.verdict(r, cfg);
    }
    /** Shortener links that still need to be followed (one hop at a time, never touching the destination). */
    shortenerLinks(m) {
        const cfg = this.bot.settings.get(m.guildId ?? '').antiScam;
        if (!cfg.enabled || !cfg.resolveShorteners || !m.content || !ipshield_1.QUICK.test(m.content))
            return [];
        return (0, ipshield_1.extractLinks)(m.content).filter((l) => ipshield_1.SHORTENERS.has(l.host));
    }
    async resolveAndEnforce(m, links, t0) {
        const cfg = this.bot.settings.get(m.guildId).antiScam;
        for (const l of links.slice(0, 3)) {
            let cur = this.resolved.get(l.url);
            if (!cur) {
                cur = l.url;
                for (let hop = 0; hop < 3; hop++) {
                    const host = new URL(cur).hostname.toLowerCase().replace(/^www\./, '');
                    if (!ipshield_1.SHORTENERS.has(host))
                        break;
                    const next = await (0, http_1.redirectTarget)(cur);
                    if (!next)
                        break;
                    cur = next;
                }
                this.resolved.set(l.url, cur);
            }
            if (cur === l.url)
                continue;
            const r = this.scan(cur, [], { guildId: m.guildId, accountAgeMs: Date.now() - m.author.createdTimestamp });
            const v = this.verdict({ ...r, score: r.score + 2 }, cfg);
            if (v) {
                v.reason = `${v.reason} (shortened link resolved to ${new URL(cur).hostname})`;
                await (0, enforce_1.enforce)(this.bot, m, v, t0 ?? (0, metrics_1.nowMs)());
                return;
            }
        }
    }
}
exports.AntiScamService = AntiScamService;
//# sourceMappingURL=service.js.map