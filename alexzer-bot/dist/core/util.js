"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.joinSpaced = exports.collapseRepeats = exports.escapeMd = exports.errMsg = exports.SNOWFLAKE = exports.refId = exports.plural = exports.ts = exports.unix = exports.sha1 = exports.clip = exports.sleep = void 0;
exports.chunk = chunk;
exports.parseDuration = parseDuration;
exports.formatDuration = formatDuration;
exports.levenshtein = levenshtein;
exports.foldText = foldText;
exports.deobfuscate = deobfuscate;
exports.joinRisk = joinRisk;
exports.fnv1a = fnv1a;
const node_crypto_1 = require("node:crypto");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
exports.sleep = sleep;
const clip = (s, n = 1000) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
exports.clip = clip;
const sha1 = (s) => (0, node_crypto_1.createHash)('sha1').update(s).digest('hex');
exports.sha1 = sha1;
const unix = (ms) => Math.floor(ms / 1000);
exports.unix = unix;
const ts = (ms, style = 'R') => `<t:${(0, exports.unix)(ms)}:${style}>`;
exports.ts = ts;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
exports.plural = plural;
const refId = () => (0, node_crypto_1.randomBytes)(3).toString('hex');
exports.refId = refId;
exports.SNOWFLAKE = /^\d{16,21}$/;
const errMsg = (e) => (e instanceof Error ? e.message : String(e));
exports.errMsg = errMsg;
const escapeMd = (s) => s.replace(/([\\*_`~|>])/g, '\\$1');
exports.escapeMd = escapeMd;
function chunk(arr, size) {
    const out = [];
    for (let i = 0; i < arr.length; i += size)
        out.push(arr.slice(i, i + size));
    return out;
}
const UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
/** "90s", "15m", "2h30m", "7d" -> milliseconds (null when invalid or zero). */
function parseDuration(input) {
    const text = input.trim().toLowerCase();
    if (!text)
        return null;
    let total = 0;
    let rest = text;
    const re = /(\d+(?:\.\d+)?)\s*([smhdw])/g;
    for (const m of text.matchAll(re)) {
        total += Number(m[1]) * UNITS[m[2]];
        rest = rest.replace(m[0], '');
    }
    if (rest.trim() !== '' || total <= 0)
        return null;
    return Math.round(total);
}
function formatDuration(ms) {
    if (ms < 1000)
        return '0s';
    const parts = [];
    let s = Math.floor(ms / 1000);
    for (const [label, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]) {
        if (s >= size) {
            parts.push(`${Math.floor(s / size)}${label}`);
            s %= size;
        }
    }
    return parts.slice(0, 3).join(' ');
}
function levenshtein(a, b) {
    if (a === b)
        return 0;
    if (!a.length)
        return b.length;
    if (!b.length)
        return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
    }
    return prev[b.length];
}
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };
const CONFUSABLES = {
    а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', һ: 'h', ԁ: 'd', ɡ: 'g',
    α: 'a', ε: 'e', ι: 'i', κ: 'k', ο: 'o', ρ: 'p', τ: 't', υ: 'u', ν: 'v',
};
/** Folds fancy / lookalike text so stylised or lookalike spellings compare against plain words. */
function foldText(input, leet = true) {
    let out = input.normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, '').toLowerCase();
    out = Array.from(out, (ch) => CONFUSABLES[ch] ?? (leet ? (LEET[ch] ?? ch) : ch)).join('');
    return out;
}
/** Collapses stretched letters: "fuuuuck" -> "fuck". */
const collapseRepeats = (s) => s.replace(/(.)\1+/g, '$1');
exports.collapseRepeats = collapseRepeats;
/** Joins letters spread out with separators: "f u c k", "f.u.c.k", "f*u*c*k" -> "fuck". */
const joinSpaced = (s) => s.replace(/(?<![a-z0-9])(?:[a-z][\s._\-*|]+){3,}[a-z](?![a-z0-9])/g, (m) => m.replace(/[\s._\-*|]+/g, ''));
exports.joinSpaced = joinSpaced;
/** Undoes common link obfuscation: hxxp, [.] (.) {.} "dot", spaces around dots and slashes, escaped dots, zero-width characters. */
function deobfuscate(text) {
    return text.normalize('NFKC')
        .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
        .replace(/\\\./g, '.')
        .replace(/hxxp(s?)/gi, 'http$1')
        .replace(/[\[({<]\s*(?:\.|dot)\s*[\])}>]/gi, '.')
        .replace(/\s+dot\s+/gi, '.')
        .replace(/(?<=[a-z0-9-])\s*\.\s*(?=(?:gg|com|net|org|io|me|xyz|ru|link|gift|ly|co|app|site|top|click)\b)/gi, '.')
        .replace(/(\.(?:gg|com|net|org|io|me|xyz|ru|link|gift|ly|co))\s*\/\s*(?=[a-z0-9])/gi, '$1/');
}
/** 0-35 join risk from account age + avatar (shared by anti-raid scoring and adaptive verification). */
function joinRisk(createdTimestamp, hasAvatar) {
    const age = Date.now() - createdTimestamp;
    const day = 86_400_000;
    return (age < day ? 25 : age < 3 * day ? 15 : age < 7 * day ? 8 : age < 30 * day ? 3 : 0) + (hasAvatar ? 0 : 10);
}
/** FNV-1a 32-bit: ~100 ns hash for duplicate-message detection. */
function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}
//# sourceMappingURL=util.js.map