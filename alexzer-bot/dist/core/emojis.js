"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmojiManager = exports.EMOJI_KEYS = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const config_1 = require("./config");
const logger_1 = require("./logger");
const util_1 = require("./util");
const log = (0, logger_1.createLogger)('emoji');
/** Every key has a matching assets/emojis/<key>.gif (checked by the test-suite). */
exports.EMOJI_KEYS = [
    'success', 'error', 'warning', 'info', 'loading', 'shield', 'lock', 'unlock', 'siren', 'ban', 'kick', 'timeout',
    'warn', 'scan', 'nuke', 'raid', 'spam', 'scam', 'alt', 'verified', 'automod', 'logs', 'ticket', 'role', 'recover',
    'setup', 'bolt', 'crown', 'sparkle', 'online', 'offline', 'idle', 'arrow', 'user', 'channel', 'clock', 'ping',
    'trash', 'unnsfw', 'vault',
];
const PREFIX = 'ax_';
const TAG = /^<(a?):(\w{2,32}):(\d{15,25})>$/;
const isKey = (k) => exports.EMOJI_KEYS.includes(k);
/**
 * AlexZer never falls back to Discord's stock unicode emoji: a missing custom emoji simply renders as nothing.
 * Sources (in priority order): data/emoji-overrides.json -> application emojis uploaded from assets/emojis.
 */
class EmojiManager {
    bot;
    map = new Map();
    pinned = new Set();
    constructor(bot) {
        this.bot = bot;
        this.loadOverrides();
    }
    loadOverrides() {
        const file = node_path_1.default.join(config_1.ROOT, 'data', 'emoji-overrides.json');
        try {
            if (!node_fs_1.default.existsSync(file))
                return;
            const json = JSON.parse(node_fs_1.default.readFileSync(file, 'utf8'));
            for (const [k, v] of Object.entries(json)) {
                const m = TAG.exec(String(v).trim());
                if (m && isKey(k)) {
                    this.map.set(k, { animated: m[1] === 'a', name: m[2], id: m[3] });
                    this.pinned.add(k);
                }
            }
            log.info(`loaded ${this.pinned.size} emoji override(s) from data/emoji-overrides.json`);
        }
        catch (err) {
            log.warn('data/emoji-overrides.json is not valid JSON; ignoring it', err);
        }
    }
    get size() {
        return this.map.size;
    }
    /** Inline emoji markup for message/embed text ('' when unavailable). */
    str(key) {
        const e = this.map.get(key);
        return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : '';
    }
    /** Emoji object for buttons / select options (undefined when unavailable). */
    comp(key) {
        return this.map.get(key);
    }
    /** CDN image of the emoji, used as the animated card thumbnail. */
    url(key, size = 128) {
        const e = this.map.get(key);
        return e ? `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}?size=${size}&quality=lossless` : undefined;
    }
    /** Uploads missing emojis as *application emojis* (usable in every server; no server slots used). */
    async sync() {
        const app = this.bot.application;
        if (!app)
            return;
        const dir = node_path_1.default.join(config_1.ROOT, 'assets', 'emojis');
        const files = node_fs_1.default.existsSync(dir) ? node_fs_1.default.readdirSync(dir).filter((f) => /\.(gif|png)$/i.test(f)) : [];
        const existing = await app.emojis.fetch();
        for (const e of existing.values()) {
            const key = e.name?.startsWith(PREFIX) ? e.name.slice(PREFIX.length) : '';
            if (isKey(key) && !this.pinned.has(key))
                this.map.set(key, { id: e.id, name: e.name ?? PREFIX + key, animated: !!e.animated });
        }
        let created = 0;
        for (const file of files) {
            const key = node_path_1.default.parse(file).name;
            if (!isKey(key) || this.map.has(key))
                continue;
            try {
                const e = await app.emojis.create({ attachment: node_path_1.default.join(dir, file), name: PREFIX + key });
                this.map.set(key, { id: e.id, name: e.name ?? PREFIX + key, animated: !!e.animated });
                created++;
            }
            catch (err) {
                log.warn(`could not upload emoji "${key}": ${(0, util_1.errMsg)(err)}`);
            }
        }
        log.info(`emoji pack ready: ${this.map.size}/${exports.EMOJI_KEYS.length} (${created} uploaded this run)`);
        const missing = exports.EMOJI_KEYS.filter((k) => !this.map.has(k));
        if (missing.length)
            log.warn(`missing emojis (UI will omit them): ${missing.join(', ')}`);
    }
}
exports.EmojiManager = EmojiManager;
//# sourceMappingURL=emojis.js.map