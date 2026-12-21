import type { Db } from './database';
import type { EmojiKey } from './emojis';

export type NukeAction =
  | 'channelDelete' | 'channelCreate' | 'roleDelete' | 'roleCreate'
  | 'memberBan' | 'memberKick' | 'webhookCreate' | 'emojiDelete' | 'nsfwFlip' | 'messageWipe' | 'memberTimeout' | 'roleStrip';

export const NUKE_LABELS: Record<NukeAction, string> = {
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

export type Punishment = 'ban' | 'kick' | 'quarantine' | 'strip';
export type PunishAction = 'delete' | 'warn' | 'timeout' | 'kick' | 'softban' | 'ban';
export type JoinAction = 'kick' | 'ban' | 'timeout';
export type AltAction = 'timeout' | 'kick' | 'ban' | 'quarantine' | 'log';
export type LogCategory = 'mod' | 'security' | 'message' | 'member' | 'server' | 'voice' | 'ticket';
export type VerifyMode = 'button' | 'math' | 'icon' | 'adaptive';

export interface Limit { count: number; seconds: number }
export interface TicketCategory { key: string; label: string; emoji: EmojiKey; blurb: string }

export interface GuildSettings {
  trustedUsers: string[];
  trustedRoles: string[];
  /** Can change protections (Wick-style 'extra owners'); trusted users only bypass the limits. */
  extraOwners: string[];
  /** Per-command permits: command name -> user / role IDs allowed to run it without Discord permissions. */
  permits: Record<string, string[]>;
  roles: { quarantine?: string; unverified?: string; verified?: string };
  logging: { enabled: boolean; channels: Partial<Record<LogCategory, string>>; ignoredChannels: string[]; categoryId?: string };
  vault: {
    enabled: boolean;
    replayLimit: number;
    retention: number;
    viewerRoles: string[];
    punishTamper: boolean;
    channelMeta: Record<string, { name: string; parentId?: string | null; topic?: string | null }>;
  };
  moderation: {
    dmOnAction: boolean;
    warnThresholds: { warns: number; action: 'timeout' | 'kick' | 'ban'; minutes: number }[];
  };
  antiNuke: {
    enabled: boolean;
    punishment: Punishment;
    limits: Record<NukeAction, Limit>;
    protectBots: boolean;
    protectPermissions: boolean;
    protectGuild: boolean;
    protectWebhooks: boolean;
    autoRecover: boolean;
    beastMode: boolean;
    beastPoints: number;
    beastMinutes: number;
    autoEmergency: boolean;
    emergencyMinutes: number;
    emergencyUntil: number;
    emergencyStripped: Record<string, string>;
    antiBetray: boolean;
    vanityGuard: boolean;
    zeroTrust: boolean;
    maintenanceUntil: number;
    slowBurn: boolean;
    earlyWarn: number;
  };
  antiRaid: {
    enabled: boolean;
    joinThreshold: number;
    windowSec: number;
    action: JoinAction;
    raidMinutes: number;
    lockdown: boolean;
    pauseInvites: boolean;
    raiseVerification: boolean;
    activeUntil: number;
    prevVerification?: number;
    invitesPaused?: boolean;
    lockedByRaid?: boolean;
    minScore: number;
    safeAgeDays: number;
    honeypotChannelId?: string;
    honeypotAction: PunishAction;
  };
  antiSpam: {
    enabled: boolean;
    windowSec: number;
    warnAt: number;
    punishAt: number;
    dupWarn: number;
    dupPunish: number;
    maxMentions: number;
    maxEmojis: number;
    maxCapsPercent: number;
    maxLines: number;
    action: PunishAction;
    timeoutMinutes: number;
    strikeDecayMin: number;
    ignoredChannels: string[];
    ignoredRoles: string[];
  };
  antiScam: {
    enabled: boolean;
    ipShield: boolean;
    resolveShorteners: boolean;
    sensitivity: 'low' | 'medium' | 'high';
    action: PunishAction;
    heuristicAction: PunishAction;
    timeoutMinutes: number;
    blockedDomains: string[];
    allowedDomains: string[];
  };
  antiAlt: { enabled: boolean; minAgeDays: number; action: AltAction; allowIds: string[]; blockedNames: string[]; banEvasion: boolean };
  verification: {
    enabled: boolean;
    mode: VerifyMode;
    channelId?: string;
    panelMessageId?: string;
    kickAfterMin: number;
  };
  autoMod: {
    enabled: boolean;
    words: string[];
    blockInvites: boolean;
    allowedInviteGuilds: string[];
    blockLinks: boolean;
    allowedDomains: string[];
    action: PunishAction;
    nativeRuleIds: string[];
  };
  unNsfw: { enabled: boolean; allowed: string[] };
  tickets: {
    enabled: boolean;
    categoryId?: string;
    panelChannelId?: string;
    panelMessageId?: string;
    supportRoleIds: string[];
    maxOpen: number;
    transcripts: boolean;
    categories: TicketCategory[];
  };
  recovery: {
    enabled: boolean;
    intervalMin: number;
    saveRoleMembers: boolean;
    messages: { enabled: boolean; perChannel: number; perGuild: number; files: boolean; excluded: string[]; protected: string[] };
  };
  setup: { completedAt?: number; ids: Record<string, string> };
}

export function defaultSettings(): GuildSettings {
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

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep-merge `patch` over `base`; arrays and primitives are replaced. Lets old saved settings pick up new defaults. */
export function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObj(base) || !isObj(patch)) return (patch === undefined ? base : (patch as T));
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = k in base ? deepMerge((base as Record<string, unknown>)[k], v) : v;
  return out as T;
}

export class SettingsStore {
  private readonly cache = new Map<string, GuildSettings>();

  constructor(private readonly db: Db) {}

  isNew(guildId: string): boolean {
    return !this.db.get('SELECT 1 AS x FROM guild_settings WHERE guild_id = ?', guildId);
  }

  get(guildId: string): GuildSettings {
    let s = this.cache.get(guildId);
    if (!s) {
      const row = this.db.get<{ data: string }>('SELECT data FROM guild_settings WHERE guild_id = ?', guildId);
      let parsed: unknown;
      try { parsed = row ? JSON.parse(row.data) : undefined; } catch { parsed = undefined; }
      s = deepMerge(defaultSettings(), parsed);
      this.cache.set(guildId, s);
    }
    return s;
  }

  update(guildId: string, fn: (s: GuildSettings) => void): GuildSettings {
    const s = this.get(guildId);
    fn(s);
    this.save(guildId);
    return s;
  }

  save(guildId: string): void {
    const s = this.cache.get(guildId);
    if (!s) return;
    this.db.run(
      'INSERT INTO guild_settings (guild_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      guildId, JSON.stringify(s), Date.now(),
    );
  }

  replace(guildId: string, next: GuildSettings): void {
    this.cache.set(guildId, next);
    this.save(guildId);
  }

  forget(guildId: string): void {
    this.cache.delete(guildId);
  }
}
