"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AntiSpamService = void 0;
const ratelimit_1 = require("../../core/ratelimit");
const util_1 = require("../../core/util");
const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;
const ZALGO_RE = /[\u0300-\u036f]/g;
/**
 * Anti-spam and mass-ping guard. `detect()` is fully synchronous: per-user sliding windows (no global list scans),
 * cross-channel duplicate hashing and instant mention counting, so the decision costs microseconds.
 */
class AntiSpamService {
    bot;
    rate = new ratelimit_1.SlidingWindow();
    dup = new ratelimit_1.SlidingWindow();
    strikes = new ratelimit_1.SlidingWindow();
    recent = new Map();
    noticed = new Map();
    constructor(bot) {
        this.bot = bot;
    }
    sweep() {
        this.rate.sweep();
        this.dup.sweep();
        this.strikes.sweep(3_600_000);
        const now = Date.now();
        for (const [k, list] of this.recent)
            if (!list.length || list[list.length - 1].ts < now - 120_000)
                this.recent.delete(k);
        for (const [k, t] of this.noticed)
            if (t < now - 60_000)
                this.noticed.delete(k);
    }
    detect(m, member) {
        const cfg = this.bot.settings.get(m.guildId).antiSpam;
        if (!cfg.enabled || cfg.ignoredChannels.includes(m.channelId))
            return null;
        if (this.bot.access.isStaff(member))
            return null;
        if (cfg.ignoredRoles.length && member.roles.cache.some((r) => cfg.ignoredRoles.includes(r.id)))
            return null;
        const now = Date.now();
        const key = `${m.guildId}:${m.author.id}`;
        const list = this.recent.get(key) ?? [];
        while (list.length && list[0].ts < now - 60_000)
            list.shift();
        list.push({ channelId: m.channelId, id: m.id, ts: now });
        if (list.length > 40)
            list.shift();
        this.recent.set(key, list);
        const mentions = m.mentions.users.size + m.mentions.roles.size;
        if (mentions > cfg.maxMentions)
            return this.punish(key, cfg, list, 'mentions', `Mass ping: ${mentions} mentions in one message`, now);
        const win = cfg.windowSec * 1000;
        const rate = this.rate.hit(key, win, now);
        if (rate >= cfg.punishAt)
            return this.punish(key, cfg, list, 'spam', `Message flood: ${rate} messages in ${cfg.windowSec}s`, now);
        const text = m.content;
        if (text.length >= 4) {
            const dup = this.dup.hit(`${key}:${(0, util_1.fnv1a)(text.toLowerCase().replace(/\s+/g, ' ').trim())}`, Math.max(win * 4, 30_000), now);
            if (dup >= cfg.dupPunish)
                return this.punish(key, cfg, list, 'spam', `Repeated message x${dup} across channels`, now);
            if (dup === cfg.dupWarn)
                this.notice(m, now);
        }
        if (rate === cfg.warnAt)
            this.notice(m, now);
        if (text.length > 8) {
            const emojis = text.match(EMOJI_RE)?.length ?? 0;
            if (emojis > cfg.maxEmojis)
                return this.soft(key, cfg, list, `Emoji spam (${emojis})`, now);
            const letters = text.replace(/[^a-zA-Z]/g, '');
            if (letters.length >= 15 && (letters.replace(/[^A-Z]/g, '').length / letters.length) * 100 >= cfg.maxCapsPercent)
                return this.soft(key, cfg, list, 'Excessive capital letters', now);
            if (text.split('\n').length > cfg.maxLines)
                return this.soft(key, cfg, list, 'Too many lines', now);
            if ((text.match(ZALGO_RE)?.length ?? 0) > 20)
                return this.soft(key, cfg, list, 'Zalgo / corrupted text', now);
        }
        return null;
    }
    punish(key, cfg, list, kind, reason, now) {
        const strikes = this.strikes.hit(key, cfg.strikeDecayMin * 60_000, now);
        return {
            kind, reason, action: cfg.action, severity: 'high',
            minutes: Math.min(cfg.timeoutMinutes * 2 ** (strikes - 1), 1440),
            burst: list.filter((x) => x.ts > now - 60_000).map((x) => ({ channelId: x.channelId, id: x.id })),
        };
    }
    soft(key, cfg, list, reason, now) {
        if (this.strikes.count(`${key}:soft`, cfg.strikeDecayMin * 60_000, now) >= 2)
            return this.punish(key, cfg, list, 'spam', `${reason} (repeated)`, now);
        this.strikes.hit(`${key}:soft`, cfg.strikeDecayMin * 60_000, now);
        return { kind: 'spam', reason, action: 'delete', severity: 'low' };
    }
    notice(m, now) {
        const key = `${m.guildId}:${m.author.id}`;
        if ((this.noticed.get(key) ?? 0) > now - 20_000 || !('send' in m.channel))
            return;
        this.noticed.set(key, now);
        void m.channel.send({ content: `<@${m.author.id}> slow down, you are sending messages too fast.`, allowedMentions: { users: [m.author.id] } })
            .then((msg) => setTimeout(() => void msg.delete().catch(() => undefined), 6000)).catch(() => undefined);
    }
}
exports.AntiSpamService = AntiSpamService;
//# sourceMappingURL=service.js.map