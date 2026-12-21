"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QUICK = exports.BUILTIN_ALLOW = exports.TRUSTED_IMAGE_HOSTS = exports.SHORTENERS = exports.SCAM_DOMAINS = exports.IP_LOGGER_DOMAINS = void 0;
exports.extractLinks = extractLinks;
exports.hostIs = hostIs;
exports.matchesDomain = matchesDomain;
exports.analyzeLink = analyzeLink;
const util_1 = require("../../core/util");
/** Known IP-logger / IP-grabber infrastructure (checked locally: no API keys, no network). */
exports.IP_LOGGER_DOMAINS = new Set([
    'grabify.link', 'iplogger.org', 'iplogger.com', 'iplogger.ru', '2no.co', 'yip.su', 'ipgrabber.ru', 'ipgraber.ru', 'iplis.ru',
    'ip-tracker.org', 'blasze.com', 'blasze.tk', 'lovebird.guru', 'trulove.guru', 'dateing.club', 'shrekis.life', 'datauth.xyz',
    'headshot.monster', 'gaming-at-my.best', 'progaming.monster', 'yourmy.monster', 'screenshare.host', 'imageshare.best',
    'screenshot.best', 'gamingfun.me', 'catsnthings.fun', 'catsnthing.com', 'leancoding.co', 'stopify.co', 'freegiftcards.co',
    'joinmy.site', 'curiouscat.club', 'fortnight.space', 'fortnitechat.site', 'ps3cfw.com', 'bmwforum.co', 'quickmessage.us', 'spottyfly.com',
    'ezstat.ru', 'otherhalf.life', 'screenshare.pics', 'starbucksiswrong.com', 'bucks.as',
]);
/** Static known-bad domains (the live community feed is merged on top at runtime). */
exports.SCAM_DOMAINS = new Set([
    'discord-nitro.com', 'discordnitro.com', 'discord-gift.com', 'discordgift.com', 'discord-gifts.com', 'free-discordnitro.com', 'discordnitro.link', 'nitro-discord.com',
    'discordnitrofree.com', 'discord-free-nitro.com', 'discordnitro.gift', 'discord-give.com', 'steamcommunilty.com', 'steamcommunnity.com', 'steamcomunnity.com', 'steamcommunity.ru',
    'steamcommunlty.com', 'steampowered.ru', 'steamgifts.ru', 'roblox-free.com', 'free-robux.com', 'robuxfree.com', 'discord-airdrop.com', 'discord-promo.com', 'dlscord.org', 'dlscord.com',
    'discorcl.com', 'discourd.com', 'discrod.com', 'discordapp.gift', 'nitrodrop.com', 'nitro-gift.com', 'claimnitro.com', 'airdrop-nitro.com', 'discordgift.ru', 'discord-nitro.ru',
    'discordnitro.ru', 'dlscord-app.com', 'discords-nitro.com', 'discordnitrogift.com', 'discord-freenitro.com',
]);
const LOGGER_NAME = /(?:grabify|iplog|ipgrab|ip-?track|ipstealer|ip-?catcher|logip|trackip|ipfinder|whatismyip.*grab)/;
exports.SHORTENERS = new Set([
    'bit.ly', 'bit.do', 'tinyurl.com', 'tiny.cc', 'tiny.one', 'cutt.ly', 'is.gd', 'v.gd', 'rb.gy', 'shorturl.at', 'ow.ly', 't.ly',
    'rebrand.ly', 'lnkd.in', 'buff.ly', 'clck.ru', 'u.to', 'shorturl.asia', 'urlz.fr',
]);
exports.TRUSTED_IMAGE_HOSTS = new Set([
    'cdn.discordapp.com', 'media.discordapp.net', 'images-ext-1.discordapp.net', 'images-ext-2.discordapp.net', 'i.imgur.com', 'imgur.com',
    'media.tenor.com', 'tenor.com', 'media.giphy.com', 'giphy.com', 'i.redd.it', 'preview.redd.it', 'pbs.twimg.com', 'upload.wikimedia.org',
    'raw.githubusercontent.com', 'user-images.githubusercontent.com', 'avatars.githubusercontent.com',
]);
exports.BUILTIN_ALLOW = new Set([
    'discord.com', 'discord.gg', 'discord.gift', 'discord.new', 'discord.media', 'discordapp.com', 'discordapp.net', 'discordstatus.com', 'dis.gd',
    'steampowered.com', 'steamcommunity.com', 'roblox.com', 'youtube.com', 'youtu.be', 'twitch.tv', 'google.com', 'github.com', 'githubusercontent.com',
    'wikipedia.org', 'reddit.com', 'twitter.com', 'x.com', 'spotify.com', 'tenor.com', 'giphy.com', 'imgur.com', 'microsoft.com', 'apple.com',
    'amazon.com', 'paypal.com', 'npmjs.com', 'stackoverflow.com', 'instagram.com', 'facebook.com', 'tiktok.com', 'epicgames.com', 'minecraft.net', 'mojang.com',
]);
const BRANDS = ['discord', 'discordapp', 'steamcommunity', 'steampowered', 'roblox', 'epicgames', 'twitch', 'paypal', 'binance', 'coinbase', 'metamask', 'opensea', 'nitro'];
const BRAND_WORDS = /(?:discord|steam|roblox|epicgames|nitro|twitch)/;
const BAIT_WORDS = /(?:gift|nitro|free|promo|drop|airdrop|claim|giveaway|verify|support|reward|prize|trade|offer)/;
const IMG_EXT = /\.(?:png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i;
const IP_HOST = /^(?:\d{1,3}\.){3}\d{1,3}$|^0x[0-9a-f]+$|^\d{8,10}$/i;
const SUS_PATH = /\/(?:gift|nitro|airdrop|claim|promo|verify|login|oauth2|steam|trade)/i;
const HOMOGLYPH = { '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '!': 'i' };
const TLDS = 'com|net|org|gg|io|me|co|xyz|ru|club|app|site|online|link|ly|info|biz|top|vip|shop|live|store|click|cc|tk|ml|ga|cf|gq|pw|ws|to|su|us|uk|de|fr|fun|best|monster|space|life|guru|host|lol|icu|cyou|cfd|sbs|gift|ink|rip|zip|mov';
const LINK_RE = new RegExp(`(?:https?:\\/\\/|www\\.)[^\\s<>()\\[\\]"']+|\\b(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b(?:\\/[^\\s<>()\\[\\]"']*)?`, 'gi');
exports.QUICK = /[a-z0-9]\.[a-z]{2,}|:\/\//i;
function extractLinks(text, extra = []) {
    const seen = new Set();
    const out = [];
    for (const raw of [...(text.match(LINK_RE) ?? []), ...extra]) {
        try {
            const u = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
            const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
            const key = host + u.pathname;
            if (!host.includes('.') || seen.has(key))
                continue;
            seen.add(key);
            out.push({ url: u.href, host, path: u.pathname + u.search });
        }
        catch { /* not a URL */ }
    }
    return out;
}
function hostIs(host, domain) {
    const d = domain.toLowerCase().replace(/^www\./, '');
    return host === d || host.endsWith(`.${d}`);
}
function matchesDomain(host, set) {
    const labels = host.split('.');
    for (let i = 0; i < labels.length - 1; i++)
        if (set.has(labels.slice(i).join('.')))
            return true;
    return false;
}
function sld(host) {
    const labels = host.split('.');
    return labels.length >= 2 ? labels[labels.length - 2] : host;
}
/** Local, key-free link analysis: logger lists + name patterns + lookalike brands + disguised-image / raw-IP heuristics. */
function analyzeLink(l, o) {
    const r = { score: 0, reasons: [], logger: false };
    const name = sld(l.host);
    if (o.ipShield) {
        if (matchesDomain(l.host, exports.IP_LOGGER_DOMAINS) || LOGGER_NAME.test(l.host.replace(/\.[a-z]+$/, ''))) {
            r.logger = true;
            r.score = 10;
            r.reasons.push(`IP-logger domain: ${l.host}`);
            return r;
        }
        if (IP_HOST.test(l.host)) {
            r.score += 4;
            r.reasons.push('Raw IP address link (IP-grabber style)');
        }
        if (IMG_EXT.test(l.path) && !matchesDomain(l.host, exports.TRUSTED_IMAGE_HOSTS)) {
            r.score += 3;
            r.reasons.push('Image link on an untrusted host (possible tracking pixel)');
        }
    }
    if (l.host.includes('xn--')) {
        r.score += 3;
        r.reasons.push('Punycode / lookalike-character domain');
    }
    const folded = name.replace(/[01345!7]/g, (c) => HOMOGLYPH[c]).replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/-/g, '');
    const flat = name.replace(/-/g, '');
    for (const brand of BRANDS) {
        if (flat === brand)
            break;
        if ((0, util_1.levenshtein)(folded, brand) <= (brand.length >= 8 ? 2 : 1)) {
            r.score += 6;
            r.reasons.push(`Lookalike of "${brand}": ${l.host}`);
            break;
        }
    }
    if (!r.reasons.some((x) => x.startsWith('Lookalike')) && BRAND_WORDS.test(name) && BAIT_WORDS.test(name)) {
        r.score += 6;
        r.reasons.push(`Brand + bait wording in domain: ${l.host}`);
    }
    if (SUS_PATH.test(l.path)) {
        r.score += 2;
        r.reasons.push('Gift / login style path');
    }
    if (exports.SHORTENERS.has(l.host)) {
        r.score += 1;
        r.reasons.push('Link shortener');
    }
    if (l.host.split('.').length >= 5 || (name.length >= 18 && /\d/.test(name))) {
        r.score += 1;
        r.reasons.push('Odd, machine-made looking domain');
    }
    return r;
}
//# sourceMappingURL=ipshield.js.map