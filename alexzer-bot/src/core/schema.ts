import { NUKE_LABELS, type GuildSettings, type NukeAction } from './settings';

export type FieldType = 'bool' | 'int' | 'enum' | 'channel' | 'role' | 'list' | 'text';
export interface Field {
  path: string; label: string; mod: string; type: FieldType;
  min?: number; max?: number; options?: string[]; owner?: boolean; ids?: 'channel' | 'role' | 'user';
}

export const MODULES = ['antinuke', 'antiraid', 'antispam', 'antiscam', 'antialt', 'automod', 'verification', 'unnsfw', 'logging', 'vault', 'recovery', 'tickets', 'moderation'] as const;
const ACTIONS = ['delete', 'warn', 'timeout', 'kick', 'softban', 'ban'];

const b = (mod: string, path: string, label: string, owner = false): Field => ({ mod, path, label, type: 'bool', owner });
const i = (mod: string, path: string, label: string, min: number, max: number): Field => ({ mod, path, label, type: 'int', min, max });
const e = (mod: string, path: string, label: string, options: string[]): Field => ({ mod, path, label, type: 'enum', options });
const l = (mod: string, path: string, label: string, ids?: 'channel' | 'role' | 'user'): Field => ({ mod, path, label, type: 'list', ids });
const c = (mod: string, path: string, label: string): Field => ({ mod, path, label, type: 'channel' });

/** Single source of truth for every editable setting: drives /config and the dashboard forms. */
export const FIELDS: Field[] = [
  b('antinuke', 'antiNuke.enabled', 'Anti-Nuke enabled', true),
  e('antinuke', 'antiNuke.punishment', 'Punishment', ['ban', 'kick', 'quarantine', 'strip']),
  b('antinuke', 'antiNuke.protectBots', 'Block unauthorised bots'), b('antinuke', 'antiNuke.protectPermissions', 'Revert dangerous permission grants'),
  b('antinuke', 'antiNuke.protectGuild', 'Revert server setting changes'), b('antinuke', 'antiNuke.protectWebhooks', 'Delete unauthorised webhooks'),
  b('antinuke', 'antiNuke.autoRecover', 'Auto-recover after an attack'), b('antinuke', 'antiNuke.beastMode', 'Beast mode'),
  i('antinuke', 'antiNuke.beastPoints', 'Beast mode risk points', 2, 100), i('antinuke', 'antiNuke.beastMinutes', 'Beast mode minutes', 1, 240),
  b('antinuke', 'antiNuke.autoEmergency', 'Auto emergency mode'), i('antinuke', 'antiNuke.emergencyMinutes', 'Emergency minutes', 1, 240),
  b('antinuke', 'antiNuke.antiBetray', 'Anti-betray (limit trusted users)', true), b('antinuke', 'antiNuke.zeroTrust', 'Zero Trust (limit everyone but the owner)', true),
  b('antinuke', 'antiNuke.vanityGuard', 'Vanity URL guard'), b('antinuke', 'antiNuke.slowBurn', 'Slow-burn guard'), i('antinuke', 'antiNuke.earlyWarn', 'Gateway early-warning surge size', 2, 20),
  ...(Object.keys(NUKE_LABELS) as NukeAction[]).flatMap((a) => [
    i('antinuke', `antiNuke.limits.${a}.count`, `${NUKE_LABELS[a]}: allowed`, 0, 50), i('antinuke', `antiNuke.limits.${a}.seconds`, `${NUKE_LABELS[a]}: window (s)`, 3, 600),
  ]),
  b('antiraid', 'antiRaid.enabled', 'Anti-Raid enabled'), i('antiraid', 'antiRaid.joinThreshold', 'Joins that trigger a raid', 2, 200), i('antiraid', 'antiRaid.windowSec', 'Join window (s)', 2, 120),
  e('antiraid', 'antiRaid.action', 'Action on raiders', ['kick', 'ban', 'timeout']), i('antiraid', 'antiRaid.raidMinutes', 'Raid mode minutes', 1, 240),
  b('antiraid', 'antiRaid.lockdown', 'Lock channels during a raid'), b('antiraid', 'antiRaid.pauseInvites', 'Pause invites during a raid'), b('antiraid', 'antiRaid.raiseVerification', 'Raise verification level'),
  i('antiraid', 'antiRaid.minScore', 'Minimum risk score to punish', 0, 60), i('antiraid', 'antiRaid.safeAgeDays', 'Accounts older than this are never punished (days)', 0, 3650),
  c('antiraid', 'antiRaid.honeypotChannelId', 'Honeypot channel'), e('antiraid', 'antiRaid.honeypotAction', 'Honeypot action', ACTIONS),
  b('antispam', 'antiSpam.enabled', 'Anti-Spam enabled'), i('antispam', 'antiSpam.windowSec', 'Window (s)', 2, 60), i('antispam', 'antiSpam.warnAt', 'Warn at messages', 2, 50), i('antispam', 'antiSpam.punishAt', 'Punish at messages', 3, 100),
  i('antispam', 'antiSpam.dupWarn', 'Warn at duplicates', 2, 20), i('antispam', 'antiSpam.dupPunish', 'Punish at duplicates', 2, 50), i('antispam', 'antiSpam.maxMentions', 'Max mentions per message', 1, 50),
  i('antispam', 'antiSpam.maxEmojis', 'Max emojis per message', 1, 100), i('antispam', 'antiSpam.maxCapsPercent', 'Max caps %', 30, 100), i('antispam', 'antiSpam.maxLines', 'Max lines per message', 3, 100),
  e('antispam', 'antiSpam.action', 'Action', ACTIONS), i('antispam', 'antiSpam.timeoutMinutes', 'Base timeout minutes', 1, 1440), i('antispam', 'antiSpam.strikeDecayMin', 'Strike decay minutes', 1, 1440),
  l('antispam', 'antiSpam.ignoredChannels', 'Ignored channels', 'channel'), l('antispam', 'antiSpam.ignoredRoles', 'Ignored roles', 'role'),
  b('antiscam', 'antiScam.enabled', 'Anti-Scam enabled'), b('antiscam', 'antiScam.ipShield', 'IP-logger shield'), b('antiscam', 'antiScam.resolveShorteners', 'Resolve link shorteners'),
  e('antiscam', 'antiScam.sensitivity', 'Sensitivity', ['low', 'medium', 'high']), e('antiscam', 'antiScam.action', 'Action on confirmed scams / loggers', ACTIONS),
  e('antiscam', 'antiScam.heuristicAction', 'Action on suspicious links', ACTIONS), i('antiscam', 'antiScam.timeoutMinutes', 'Timeout minutes', 1, 40320),
  l('antiscam', 'antiScam.blockedDomains', 'Blocked domains'), l('antiscam', 'antiScam.allowedDomains', 'Allowed domains'),
  b('antialt', 'antiAlt.enabled', 'Anti-Alt enabled'), i('antialt', 'antiAlt.minAgeDays', 'Minimum account age (days)', 0, 365), e('antialt', 'antiAlt.action', 'Action', ['timeout', 'kick', 'ban', 'quarantine', 'log']),
  b('antialt', 'antiAlt.banEvasion', 'Ban-evasion detection'), l('antialt', 'antiAlt.allowIds', 'Never touch these users', 'user'), l('antialt', 'antiAlt.blockedNames', 'Blocked usernames'),
  b('automod', 'autoMod.enabled', 'Auto-Mod enabled'), b('automod', 'autoMod.blockInvites', 'Block other servers\' invites'), b('automod', 'autoMod.blockLinks', 'Block all links'),
  e('automod', 'autoMod.action', 'Action', ACTIONS), l('automod', 'autoMod.words', 'Blocked words (end with * for prefixes)'), l('automod', 'autoMod.allowedDomains', 'Allowed domains'), l('automod', 'autoMod.allowedInviteGuilds', 'Allowed invite servers'),
  b('verification', 'verification.enabled', 'Verification enabled'), e('verification', 'verification.mode', 'Mode', ['adaptive', 'icon', 'math', 'button']), i('verification', 'verification.kickAfterMin', 'Kick unverified after (min, 0 = never)', 0, 10080),
  b('unnsfw', 'unNsfw.enabled', 'Auto un-NSFW enabled'), l('unnsfw', 'unNsfw.allowed', 'Channels allowed to be age-restricted', 'channel'),
  b('logging', 'logging.enabled', 'Logging enabled'), l('logging', 'logging.ignoredChannels', 'Channels not logged', 'channel'),
  b('vault', 'vault.enabled', 'Log Vault enabled', true), i('vault', 'vault.replayLimit', 'Entries replayed after a wipe', 10, 5000), i('vault', 'vault.retention', 'Entries kept per server', 500, 100000), b('vault', 'vault.punishTamper', 'Punish log tampering'),
  b('recovery', 'recovery.enabled', 'Auto-Recovery enabled'), i('recovery', 'recovery.intervalMin', 'Snapshot every (min)', 5, 1440), b('recovery', 'recovery.saveRoleMembers', 'Remember role members'),
  b('recovery', 'recovery.messages.enabled', 'Message vault'), i('recovery', 'recovery.messages.perChannel', 'Messages kept per channel', 20, 2000), i('recovery', 'recovery.messages.perGuild', 'Messages kept per server', 500, 200000),
  b('recovery', 'recovery.messages.files', 'Keep attachment copies'), l('recovery', 'recovery.messages.excluded', 'Channels not archived', 'channel'), l('recovery', 'recovery.messages.protected', 'Channels whose deletions are always restored', 'channel'),
  b('tickets', 'tickets.enabled', 'Tickets enabled'), i('tickets', 'tickets.maxOpen', 'Open tickets per member', 1, 20), b('tickets', 'tickets.transcripts', 'DM transcripts'),
  c('tickets', 'tickets.categoryId', 'Ticket category'), l('tickets', 'tickets.supportRoleIds', 'Support roles', 'role'),
  b('moderation', 'moderation.dmOnAction', 'DM members about punishments'),
];
export const FIELD_MAP = new Map(FIELDS.map((f) => [f.path, f]));

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}
export function setPath(obj: GuildSettings, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop() as string;
  let o: Record<string, unknown> = obj as unknown as Record<string, unknown>;
  for (const k of keys) o = o[k] as Record<string, unknown>;
  o[last] = value;
}

const ID = /(\d{16,21})/;
export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

/** Validates and converts raw user input (Discord option or dashboard JSON) for one field. */
export function parseValue(f: Field, raw: unknown): Parsed {
  const text = String(raw ?? '').trim();
  switch (f.type) {
    case 'bool': {
      if (typeof raw === 'boolean') return { ok: true, value: raw };
      if (/^(true|on|yes|1|enable[d]?)$/i.test(text)) return { ok: true, value: true };
      if (/^(false|off|no|0|disable[d]?)$/i.test(text)) return { ok: true, value: false };
      return { ok: false, error: 'Use on/off (true/false).' };
    }
    case 'int': {
      const n = Number(text);
      if (!Number.isInteger(n) || n < (f.min ?? 0) || n > (f.max ?? Number.MAX_SAFE_INTEGER)) return { ok: false, error: `Enter a whole number from ${f.min} to ${f.max}.` };
      return { ok: true, value: n };
    }
    case 'enum': return f.options?.includes(text.toLowerCase()) ? { ok: true, value: text.toLowerCase() } : { ok: false, error: `Choose one of: ${f.options?.join(', ')}.` };
    case 'channel': case 'role': {
      if (!text || /^(none|off|null)$/i.test(text)) return { ok: true, value: undefined };
      const m = ID.exec(text);
      return m ? { ok: true, value: m[1] } : { ok: false, error: 'Mention it or paste its ID (or "none").' };
    }
    case 'list': {
      const items = (Array.isArray(raw) ? raw.map(String) : text.split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean);
      const out = f.ids ? items.map((x) => ID.exec(x)?.[1]).filter((x): x is string => !!x) : items.map((x) => x.toLowerCase().slice(0, 64));
      return out.length > 500 ? { ok: false, error: 'Too many entries (max 500).' } : { ok: true, value: [...new Set(out)] };
    }
    default: return { ok: true, value: text.slice(0, 500) };
  }
}

export function formatValue(f: Field, v: unknown): string {
  if (v === undefined || v === null || v === '') return 'not set';
  if (f.type === 'bool') return v ? 'on' : 'off';
  if (f.type === 'channel') return `<#${v}>`;
  if (f.type === 'role') return `<@&${v}>`;
  if (f.type === 'list') {
    const a = v as string[];
    if (!a.length) return 'empty';
    const fmt = f.ids === 'channel' ? (x: string) => `<#${x}>` : f.ids === 'role' ? (x: string) => `<@&${x}>` : f.ids === 'user' ? (x: string) => `<@${x}>` : (x: string) => `\`${x}\``;
    return a.slice(0, 12).map(fmt).join(' ') + (a.length > 12 ? ` +${a.length - 12} more` : '');
  }
  return String(v);
}
