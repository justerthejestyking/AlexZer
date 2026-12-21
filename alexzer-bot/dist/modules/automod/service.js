"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AutoModService = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const config_1 = require("../../core/config");
const enforce_1 = require("../../core/enforce");
const logger_1 = require("../../core/logger");
const util_1 = require("../../core/util");
const ipshield_1 = require("../antiscam/ipshield");
const log = (0, logger_1.createLogger)('automod');
const INVITE = /(?:discord\.gg|discordapp\.com\/invite|discord\.com\/invite|dsc\.gg|invite\.gg)\/([\w-]{2,32})/gi;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Auto-mod: blocked words (lookalike/leet-proof, no Scunthorpe problem), invites, links, plus Discord's native AutoMod rules. */
class AutoModService {
    bot;
    matchers = new Map();
    invites = new cache_1.TTLCache(600_000, 2000);
    constructor(bot) {
        this.bot = bot;
    }
    /** Two matchers per guild: exact folded words, and a stretched-letter-proof one (words of 4+ letters only, so short words never false-positive). */
    matcher(guildId, words) {
        const key = words.join('\u0000');
        const cur = this.matchers.get(guildId);
        if (cur?.key === key)
            return cur;
        const build = (list) => {
            const parts = list.filter(Boolean).map((w) => {
                const star = w.endsWith('*');
                const core = esc(star ? w.slice(0, -1) : w).replace(/\s+/g, '\\s+');
                return star ? `(?<![a-z0-9])${core}[a-z0-9]*` : `(?<![a-z0-9])${core}(?![a-z0-9])`;
            });
            return parts.length ? new RegExp(parts.join('|'), 'i') : null;
        };
        const folded = words.map((w) => (0, util_1.foldText)(w.trim()));
        const next = { key, re: build(folded), reC: build(folded.map((w) => (0, util_1.collapseRepeats)(w)).filter((w) => w.replace('*', '').length >= 4)) };
        this.matchers.set(guildId, next);
        return next;
    }
    detect(m, member) {
        const cfg = this.bot.settings.get(m.guildId).autoMod;
        if (!cfg.enabled || !m.content || this.bot.access.isStaff(member))
            return null;
        const text = m.content;
        if (cfg.words.length) {
            const { re, reC } = this.matcher(m.guildId, cfg.words);
            const folded = (0, util_1.foldText)(text);
            if (re?.test(folded) || re?.test((0, util_1.joinSpaced)(folded)) || reC?.test((0, util_1.collapseRepeats)(folded)))
                return { kind: 'automod', reason: 'Blocked word', action: cfg.action, minutes: 10, severity: 'low' };
        }
        if (cfg.blockLinks && ipshield_1.QUICK.test(text)) {
            const bad = (0, ipshield_1.extractLinks)(text).find((l) => !cfg.allowedDomains.some((d) => (0, ipshield_1.hostIs)(l.host, d)) && !(0, ipshield_1.hostIs)(l.host, 'discord.com') && !(0, ipshield_1.hostIs)(l.host, 'discordapp.com'));
            if (bad)
                return { kind: 'automod', reason: `Links are not allowed here (${bad.host})`, action: cfg.action, minutes: 10, severity: 'low' };
        }
        return null;
    }
    /** Codes of invite links in a message that still need resolving. */
    inviteCodes(m) {
        const cfg = this.bot.settings.get(m.guildId ?? '').autoMod;
        if (!cfg.enabled || !cfg.blockInvites || !m.content)
            return [];
        return [...(0, util_1.deobfuscate)(m.content).matchAll(INVITE)].map((x) => x[1]).slice(0, 3);
    }
    async resolveInvites(m, codes, t0) {
        const cfg = this.bot.settings.get(m.guildId).autoMod;
        for (const code of codes) {
            let gid = this.invites.get(code);
            if (gid === undefined) {
                gid = (await this.bot.fetchInvite(code).catch(() => null))?.guild?.id ?? null;
                this.invites.set(code, gid);
            }
            if (gid === m.guildId || (gid && cfg.allowedInviteGuilds.includes(gid)))
                continue;
            await (0, enforce_1.enforce)(this.bot, m, { kind: 'invite', reason: 'Invite to another server', action: cfg.action, minutes: 10, severity: 'low' }, t0);
            return;
        }
    }
    /** Mirrors AlexZer's protection into Discord's own AutoMod (enforced server-side, even while the bot restarts). */
    async syncNative(guild) {
        const done = [];
        const settings = this.bot.settings.get(guild.id);
        const alert = settings.logging.channels.security;
        const exempt = settings.trustedRoles.filter((r) => guild.roles.cache.has(r)).slice(0, 20);
        const existing = await guild.autoModerationRules.fetch().catch(() => null);
        const T = discord_js_1.AutoModerationRuleTriggerType;
        const specs = [
            { name: 'Profanity and slurs', triggerType: T.KeywordPreset, triggerMetadata: { presets: [discord_js_1.AutoModerationRuleKeywordPresetType.Profanity, discord_js_1.AutoModerationRuleKeywordPresetType.SexualContent, discord_js_1.AutoModerationRuleKeywordPresetType.Slurs] } },
            { name: 'Mention spam', triggerType: T.MentionSpam, triggerMetadata: { mentionTotalLimit: 8, mentionRaidProtectionEnabled: true } },
            { name: 'Spam content', triggerType: T.Spam, triggerMetadata: {} },
            { name: 'Scam phrases', triggerType: T.Keyword, triggerMetadata: { keywordFilter: ['*free nitro*', '*nitro gift*', '*claim your nitro*', '*steam gift*', '*free discord nitro*'] } },
        ];
        for (const s of specs) {
            const name = `${config_1.config.brand}: ${s.name}`;
            const actions = [
                { type: discord_js_1.AutoModerationActionType.BlockMessage, metadata: { customMessage: `Blocked by ${config_1.config.brand} AutoMod` } },
                ...(alert && guild.channels.cache.has(alert) ? [{ type: discord_js_1.AutoModerationActionType.SendAlertMessage, metadata: { channel: alert } }] : []),
            ];
            try {
                const have = existing?.find((r) => r.name === name);
                const body = { name, eventType: discord_js_1.AutoModerationRuleEventType.MessageSend, triggerType: s.triggerType, triggerMetadata: s.triggerMetadata, actions, enabled: true, exemptRoles: exempt, reason: `${config_1.config.brand} setup` };
                if (have)
                    await have.edit(body);
                else
                    await guild.autoModerationRules.create(body);
                done.push(s.name);
            }
            catch (err) {
                log.debug(`native rule "${s.name}" skipped: ${(0, util_1.errMsg)(err)}`);
            }
        }
        return done;
    }
}
exports.AutoModService = AutoModService;
//# sourceMappingURL=service.js.map