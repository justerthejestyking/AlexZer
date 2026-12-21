"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsStore = exports.NUKE_LABELS = void 0;
exports.defaultSettings = defaultSettings;
exports.deepMerge = deepMerge;
exports.NUKE_LABELS = {
    channelDelete: 'Channel deletions',
    channelCreate: 'Channel creations',
    roleDelete: 'Role deletions',
    roleCreate: 'Role creations',
    memberBan: 'Mass bans',
    memberKick: 'Mass kicks',
    webhookCreate: 'Webhook creations',
    emojiDelete: 'Emoji / sticker deletions',
    nsfwFlip: 'Age-restrict flips',
    messageWipe: 'Message wipes',
    memberTimeout: 'Mass timeouts',
    roleStrip: 'Mass role removals',
};
function defaultSettings() {
    return {
        trustedUsers: [],
        trustedRoles: [],
        extraOwners: [],
        permits: {},
        roles: {},
        logging: { enabled: true, channels: {}, ignoredChannels: [] },
        vault: { enabled: true, replayLimit: 400, retention: 8000, viewerRoles: [], punishTamper: true, channelMeta: {} },
        moderation: {
            dmOnAction: true,
            warnThresholds: [
                { warns: 3, action: 'timeout', minutes: 60 },
                { warns: 5, action: 'kick', minutes: 0 },
                { warns: 7, action: 'ban', minutes: 0 },
            ],
        },
        antiNuke: {
            enabled: true,
            punishment: 'ban',
            limits: {
                channelDelete: { count: 2, seconds: 15 },
                channelCreate: { count: 4, seconds: 15 },
                roleDelete: { count: 2, seconds: 15 },
                roleCreate: { count: 4, seconds: 15 },
                memberBan: { count: 3, seconds: 15 },
                memberKick: { count: 3, seconds: 15 },
                webhookCreate: { count: 1, seconds: 30 },
                emojiDelete: { count: 4, seconds: 15 },
                nsfwFlip: { count: 2, seconds: 20 },
                messageWipe: { count: 1, seconds: 60 },
                memberTimeout: { count: 5, seconds: 15 },
                roleStrip: { count: 6, seconds: 15 },
            },
            protectBots: true,
            protectPermissions: true,
            protectGuild: true,
            protectWebhooks: true,
            autoRecover: true,
            beastMode: true,
            beastPoints: 12,
            beastMinutes: 60,
            autoEmergency: true,
            emergencyMinutes: 15,
            emergencyUntil: 0,
            emergencyStripped: {},
            antiBetray: true,
            vanityGuard: true,
            zeroTrust: false,
            maintenanceUntil: 0,
            slowBurn: true,
            earlyWarn: 4,
        },
        antiRaid: {
            enabled: true, joinThreshold: 10, windowSec: 10, action: 'kick', raidMinutes: 10,
            lockdown: false, pauseInvites: true, raiseVerification: true, activeUntil: 0,
            minScore: 12, safeAgeDays: 120, honeypotAction: 'softban',
        },
        antiSpam: {
            enabled: true, windowSec: 6, warnAt: 5, punishAt: 8, dupWarn: 3, dupPunish: 5, maxMentions: 6,
            maxEmojis: 14, maxCapsPercent: 80, maxLines: 14, action: 'timeout', timeoutMinutes: 10,
            strikeDecayMin: 30, ignoredChannels: [], ignoredRoles: [],
        },
        antiScam: {
            enabled: true, ipShield: true, resolveShorteners: true, sensitivity: 'medium', action: 'softban', heuristicAction: 'timeout',
            timeoutMinutes: 60, blockedDomains: [], allowedDomains: [],
        },
        antiAlt: { enabled: false, minAgeDays: 3, action: 'timeout', allowIds: [], blockedNames: [], banEvasion: true },
        verification: { enabled: false, mode: 'adaptive', kickAfterMin: 0 },
        autoMod: {
            enabled: true, words: [], blockInvites: true, allowedInviteGuilds: [], blockLinks: false,
            allowedDomains: [], action: 'delete', nativeRuleIds: [],
        },
        unNsfw: { enabled: true, allowed: [] },
        tickets: {
            enabled: false, supportRoleIds: [], maxOpen: 2, transcripts: true,
            categories: [
                { key: 'support', label: 'Support', emoji: 'shield', blurb: 'Questions and help' },
                { key: 'report', label: 'Report', emoji: 'siren', blurb: 'Report a member or incident' },
                { key: 'appeal', label: 'Appeal', emoji: 'unlock', blurb: 'Appeal a punishment' },
                { key: 'other', label: 'Other', emoji: 'sparkle', blurb: 'Anything else' },
            ],
        },
        recovery: {
            enabled: true, intervalMin: 30, saveRoleMembers: true,
            messages: { enabled: true, perChannel: 250, perGuild: 25000, files: true, excluded: [], protected: [] },
        },
        setup: { ids: {} },
    };
}
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Deep-merge `patch` over `base`; arrays and primitives are replaced. Lets old saved settings pick up new defaults. */
function deepMerge(base, patch) {
    if (!isObj(base) || !isObj(patch))
        return (patch === undefined ? base : patch);
    const out = { ...base };
    for (const [k, v] of Object.entries(patch))
        out[k] = k in base ? deepMerge(base[k], v) : v;
    return out;
}
class SettingsStore {
    db;
    cache = new Map();
    constructor(db) {
        this.db = db;
    }
    isNew(guildId) {
        return !this.db.get('SELECT 1 AS x FROM guild_settings WHERE guild_id = ?', guildId);
    }
    get(guildId) {
        let s = this.cache.get(guildId);
        if (!s) {
            const row = this.db.get('SELECT data FROM guild_settings WHERE guild_id = ?', guildId);
            let parsed;
            try {
                parsed = row ? JSON.parse(row.data) : undefined;
            }
            catch {
                parsed = undefined;
            }
            s = deepMerge(defaultSettings(), parsed);
            this.cache.set(guildId, s);
        }
        return s;
    }
    update(guildId, fn) {
        const s = this.get(guildId);
        fn(s);
        this.save(guildId);
        return s;
    }
    save(guildId) {
        const s = this.cache.get(guildId);
        if (!s)
            return;
        this.db.run('INSERT INTO guild_settings (guild_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', guildId, JSON.stringify(s), Date.now());
    }
    replace(guildId, next) {
        this.cache.set(guildId, next);
        this.save(guildId);
    }
    forget(guildId) {
        this.cache.delete(guildId);
    }
}
exports.SettingsStore = SettingsStore;
//# sourceMappingURL=settings.js.map