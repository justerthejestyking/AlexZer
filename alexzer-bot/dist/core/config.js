"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Colors = exports.config = exports.ROOT = void 0;
const node_path_1 = __importDefault(require("node:path"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config({ quiet: true });
/** Built-in bot owner: this account can run every command in every server and bypasses all checks. */
const BUILT_IN_OWNERS = ['1270061125446275123'];
const list = (v) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const flag = (v, d) => v === undefined || v.trim() === '' ? d : !['0', 'false', 'no', 'off'].includes(v.trim().toLowerCase());
/** Project root (works from both src/ via tsx and dist/ after build). */
exports.ROOT = node_path_1.default.resolve(__dirname, '..', '..');
exports.config = {
    token: process.env.DISCORD_TOKEN?.trim() ?? '',
    ownerIds: Array.from(new Set([...BUILT_IN_OWNERS, ...list(process.env.OWNER_IDS)])),
    devGuildId: process.env.DEV_GUILD_ID?.trim() || undefined,
    dbPath: process.env.DATABASE_PATH?.trim() || node_path_1.default.join(exports.ROOT, 'data', 'alexzer.db'),
    logLevel: (process.env.LOG_LEVEL ?? 'info').toLowerCase(),
    emojiSync: flag(process.env.EMOJI_SYNC, true),
    scamFeedUrl: process.env.ANTISCAM_FEED_URL?.trim() ?? 'https://phish.sinking.yachts/v2/all',
    scamFeedIdentity: process.env.ANTISCAM_FEED_IDENTITY?.trim() || 'AlexZer Discord security bot',
    brand: process.env.BOT_NAME?.trim() || 'AlexZer',
};
exports.Colors = {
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
};
//# sourceMappingURL=config.js.map