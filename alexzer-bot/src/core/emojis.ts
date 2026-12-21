import fs from 'node:fs';
import path from 'node:path';
import type { Bot } from '../client';
import { ROOT } from './config';
import { createLogger } from './logger';
import { errMsg } from './util';

const log = createLogger('emoji');

/** Every key has a matching assets/emojis/<key>.gif (checked by the test-suite). */
export const EMOJI_KEYS = [
  'success', 'error', 'warning', 'info', 'loading', 'shield', 'lock', 'unlock', 'siren', 'ban', 'kick', 'timeout',
  'warn', 'scan', 'nuke', 'raid', 'spam', 'scam', 'alt', 'verified', 'automod', 'logs', 'ticket', 'role', 'recover',
  'setup', 'bolt', 'crown', 'sparkle', 'online', 'offline', 'idle', 'arrow', 'user', 'channel', 'clock', 'ping',
  'trash', 'unnsfw', 'vault',
] as const;
export type EmojiKey = (typeof EMOJI_KEYS)[number];

const PREFIX = 'ax_';
const TAG = /^<(a?):(\w{2,32}):(\d{15,25})>$/;
const isKey = (k: string): k is EmojiKey => (EMOJI_KEYS as readonly string[]).includes(k);

export interface EmojiRef { id: string; name: string; animated: boolean }

/**
 * AlexZer never falls back to Discord's stock unicode emoji: a missing custom emoji simply renders as nothing.
 * Sources (in priority order): data/emoji-overrides.json -> application emojis uploaded from assets/emojis.
 */
export class EmojiManager {
  private readonly map = new Map<EmojiKey, EmojiRef>();
  private readonly pinned = new Set<EmojiKey>();

  constructor(private readonly bot: Bot) {
    this.loadOverrides();
  }

  private loadOverrides(): void {
    const file = path.join(ROOT, 'data', 'emoji-overrides.json');
    try {
      if (!fs.existsSync(file)) return;
      const json = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
      for (const [k, v] of Object.entries(json)) {
        const m = TAG.exec(String(v).trim());
        if (m && isKey(k)) {
          this.map.set(k, { animated: m[1] === 'a', name: m[2], id: m[3] });
          this.pinned.add(k);
        }
      }
      log.info(`loaded ${this.pinned.size} emoji override(s) from data/emoji-overrides.json`);
    } catch (err) {
      log.warn('data/emoji-overrides.json is not valid JSON; ignoring it', err);
    }
  }

  get size(): number {
    return this.map.size;
  }

  /** Inline emoji markup for message/embed text ('' when unavailable). */
  str(key: EmojiKey): string {
    const e = this.map.get(key);
    return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : '';
  }

  /** Emoji object for buttons / select options (undefined when unavailable). */
  comp(key: EmojiKey): { id: string; name: string; animated: boolean } | undefined {
    return this.map.get(key);
  }

  /** CDN image of the emoji, used as the animated card thumbnail. */
  url(key: EmojiKey, size = 128): string | undefined {
    const e = this.map.get(key);
    return e ? `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}?size=${size}&quality=lossless` : undefined;
  }

  /** Uploads missing emojis as *application emojis* (usable in every server; no server slots used). */
  async sync(): Promise<void> {
    const app = this.bot.application;
    if (!app) return;
    const dir = path.join(ROOT, 'assets', 'emojis');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(gif|png)$/i.test(f)) : [];
    const existing = await app.emojis.fetch();
    for (const e of existing.values()) {
      const key = e.name?.startsWith(PREFIX) ? e.name.slice(PREFIX.length) : '';
      if (isKey(key) && !this.pinned.has(key)) this.map.set(key, { id: e.id, name: e.name ?? PREFIX + key, animated: !!e.animated });
    }
    let created = 0;
    for (const file of files) {
      const key = path.parse(file).name;
      if (!isKey(key) || this.map.has(key)) continue;
      try {
        const e = await app.emojis.create({ attachment: path.join(dir, file), name: PREFIX + key });
        this.map.set(key, { id: e.id, name: e.name ?? PREFIX + key, animated: !!e.animated });
        created++;
      } catch (err) {
        log.warn(`could not upload emoji "${key}": ${errMsg(err)}`);
      }
    }
    log.info(`emoji pack ready: ${this.map.size}/${EMOJI_KEYS.length} (${created} uploaded this run)`);
    const missing = EMOJI_KEYS.filter((k) => !this.map.has(k));
    if (missing.length) log.warn(`missing emojis (UI will omit them): ${missing.join(', ')}`);
  }
}
