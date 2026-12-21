import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

/** Built-in bot owner: this account can run every command in every server and bypasses all checks. */
const BUILT_IN_OWNERS = ['1270061125446275123'];

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const flag = (v: string | undefined, d: boolean) =>
  v === undefined || v.trim() === '' ? d : !['0', 'false', 'no', 'off'].includes(v.trim().toLowerCase());

/** Project root (works from both src/ via tsx and dist/ after build). */
export const ROOT = path.resolve(__dirname, '..', '..');

export const config = {
  token: process.env.DISCORD_TOKEN?.trim() ?? '',
  ownerIds: Array.from(new Set([...BUILT_IN_OWNERS, ...list(process.env.OWNER_IDS)])),
  devGuildId: process.env.DEV_GUILD_ID?.trim() || undefined,
  dbPath: process.env.DATABASE_PATH?.trim() || path.join(ROOT, 'data', 'alexzer.db'),
  logLevel: (process.env.LOG_LEVEL ?? 'info').toLowerCase(),
  emojiSync: flag(process.env.EMOJI_SYNC, true),
  scamFeedUrl: process.env.ANTISCAM_FEED_URL?.trim() ?? 'https://phish.sinking.yachts/v2/all',
  scamFeedIdentity: process.env.ANTISCAM_FEED_IDENTITY?.trim() || 'AlexZer Discord security bot',
  brand: process.env.BOT_NAME?.trim() || 'AlexZer',
} as const;

export const Colors = {
  brand: 0x7c5cff,
  success: 0x2ecc71,
  danger: 0xff4757,
  warning: 0xffb020,
  info: 0x3da5ff,
  security: 0xff3b6b,
  neutral: 0x2b2d31,
  mod: 0xff7849,
  cyan: 0x00d1ff,
  gold: 0xffd23f,
} as const;
export type ColorKey = keyof typeof Colors;
