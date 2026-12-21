"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageVault = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const http_1 = require("../../core/http");
const logger_1 = require("../../core/logger");
const ratelimit_1 = require("../../core/ratelimit");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('msgvault');
const SINGLE_WIPE = 25; // deletions inside 10 s in one channel
const BULK_WIPE = 30; // messages removed by one bulk delete
const FILE_CAP = 4 * 1024 * 1024;
const FILE_GUILD_CAP = 64 * 1024 * 1024;
const safeName = (n) => (0, util_1.clip)(n.replace(/(clyde|discord)/gi, (m) => `${m[0]}\u200b${m.slice(1)}`), 80) || 'Unknown';
const restorable = (t) => t === discord_js_1.ChannelType.GuildText || t === discord_js_1.ChannelType.GuildAnnouncement;
/**
 * Message vault (inbuilt part of auto-recovery + logging): every message is archived in SQLite, so wiped messages
 * and deleted channels come back with their authors, embeds, pins and (small) attachments intact.
 */
class MessageVault {
    bot;
    buf = [];
    flushTimer;
    deletes = new ratelimit_1.SlidingWindow();
    lastDeleter = new cache_1.TTLCache(60_000, 500);
    intentional = new cache_1.TTLCache(300_000, 5000);
    timers = new Map();
    busy = new Set();
    downloads = new ratelimit_1.ActionQueue(2, 40);
    constructor(bot) {
        this.bot = bot;
    }
    // ------------------------------------------------------------ archive
    archive(m) {
        if (!m.inGuild() || m.system || !restorable(m.channel.type))
            return;
        const cfg = this.bot.settings.get(m.guildId).recovery.messages;
        if (!cfg.enabled || cfg.excluded.includes(m.channelId) || this.bot.vault.isVaultChannel(m.guildId, m.channelId))
            return;
        if (m.author.id === this.bot.user?.id && m.components.length)
            return; // our own panels are re-posted fresh
        const embeds = m.embeds.filter((e) => !e.data.type || e.data.type === 'rich').slice(0, 10).map((e) => e.toJSON());
        const atts = [...m.attachments.values()].map((a) => ({ id: a.id, name: a.name, url: a.url, size: a.size }));
        const stk = [...m.stickers.values()].map((s) => ({ id: s.id, name: s.name, url: s.url }));
        if (!m.content && !embeds.length && !atts.length && !stk.length)
            return;
        this.buf.push({
            id: m.id, guild_id: m.guildId, channel_id: m.channelId, author_id: m.author.id,
            author_name: m.member?.displayName ?? m.author.displayName ?? m.author.username,
            author_avatar: m.member?.displayAvatarURL({ size: 128 }) ?? m.author.displayAvatarURL({ size: 128 }),
            content: m.content || null, embeds: embeds.length ? JSON.stringify(embeds) : null, attachments: atts.length ? JSON.stringify(atts) : null, stickers: stk.length ? JSON.stringify(stk) : null,
            ref: m.reference?.messageId ?? null, pinned: m.pinned ? 1 : 0, created_at: m.createdTimestamp, deleted_at: null,
        });
        if (this.buf.length >= 200)
            this.flush();
        else
            this.flushTimer ??= setTimeout(() => this.flush(), 2000);
        if (cfg.files && (atts.length || stk.length))
            this.cacheFiles(m.guildId, m.id, [...atts, ...stk.map((x) => ({ id: `st-${x.id}`, name: `${x.name}.png`, url: x.url, size: 0 }))]);
    }
    update(m) {
        if (!m.guildId || m.partial)
            return;
        const embeds = m.embeds.filter((e) => !e.data.type || e.data.type === 'rich').slice(0, 10).map((e) => e.toJSON());
        const queued = this.buf.find((r) => r.id === m.id);
        if (queued) {
            queued.content = m.content || null;
            queued.embeds = embeds.length ? JSON.stringify(embeds) : null;
            queued.pinned = m.pinned ? 1 : 0;
        }
        else {
            this.bot.db.run('UPDATE msg_archive SET content = ?, embeds = ?, pinned = ? WHERE id = ?', m.content || null, embeds.length ? JSON.stringify(embeds) : null, m.pinned ? 1 : 0, m.id);
        }
    }
    flush() {
        clearTimeout(this.flushTimer);
        this.flushTimer = undefined;
        if (!this.buf.length)
            return;
        const rows = this.buf.splice(0);
        const db = this.bot.db;
        try {
            db.tx(() => {
                for (const r of rows) {
                    db.run('INSERT OR REPLACE INTO msg_archive (id, guild_id, channel_id, author_id, author_name, author_avatar, content, embeds, attachments, stickers, ref, pinned, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)', r.id, r.guild_id, r.channel_id, r.author_id, r.author_name, r.author_avatar, r.content, r.embeds, r.attachments, r.stickers, r.ref, r.pinned, r.created_at);
                }
            });
        }
        catch (err) {
            log.warn(`message archive flush failed: ${(0, util_1.errMsg)(err)}`);
        }
    }
    cacheFiles(guildId, messageId, atts) {
        for (const a of atts) {
            if (a.size > FILE_CAP || this.downloads.pending > 120)
                continue;
            void this.downloads.add(async () => {
                const buf = await (0, http_1.download)(a.url, FILE_CAP);
                if (buf)
                    this.bot.recovery.saveAsset(guildId, 'file', a.id, a.name, JSON.stringify({ msg: messageId }), buf);
            });
        }
    }
    // ------------------------------------------------------------ intent tracking
    /** Messages AlexZer (or a trusted tool) removes on purpose are never "restored". */
    markIntentional(ids) {
        for (const id of ids)
            this.intentional.set(id, true);
    }
    noteDeleter(channelId, userId) {
        if (channelId)
            this.lastDeleter.set(channelId, userId);
    }
    // ------------------------------------------------------------ deletion handling
    async onDelete(m) {
        if (!m.guildId)
            return;
        this.flush();
        if (this.intentional.has(m.id)) {
            this.bot.db.run('DELETE FROM msg_archive WHERE id = ?', m.id);
            return;
        }
        const hit = this.bot.db.run('UPDATE msg_archive SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL', Date.now(), m.id).changes;
        if (!hit)
            return;
        const cfg = this.bot.settings.get(m.guildId).recovery.messages;
        if (!cfg.enabled)
            return;
        if (cfg.protected.includes(m.channelId))
            return this.scheduleRestore(m.guildId, m.channelId, 1200, 'protected');
        if (this.deletes.hit(m.channelId, 10_000) >= SINGLE_WIPE)
            this.scheduleRestore(m.guildId, m.channelId, 2500, 'wipe');
    }
    async onBulk(messages, guild, channelId) {
        this.flush();
        const ids = [...messages.keys()];
        if (ids.filter((id) => this.intentional.has(id)).length >= ids.length / 2) {
            this.bot.db.tx(() => { for (const id of ids)
                this.bot.db.run('DELETE FROM msg_archive WHERE id = ?', id); });
            return;
        }
        this.bot.db.tx(() => { for (const id of ids)
            this.bot.db.run('UPDATE msg_archive SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL', Date.now(), id); });
        const protectedCh = this.bot.settings.get(guild.id).recovery.messages.protected.includes(channelId);
        if (ids.length >= BULK_WIPE || (protectedCh && ids.length >= 2))
            this.scheduleRestore(guild.id, channelId, 1500, protectedCh ? 'protected' : 'wipe');
    }
    scheduleRestore(guildId, channelId, delay, why) {
        clearTimeout(this.timers.get(channelId));
        this.timers.set(channelId, setTimeout(() => {
            this.timers.delete(channelId);
            const guild = this.bot.guilds.cache.get(guildId);
            if (guild)
                void this.restoreDeleted(guild, channelId, why).catch((e) => log.warn(`restore failed: ${(0, util_1.errMsg)(e)}`));
        }, delay));
    }
    async restoreDeleted(guild, channelId, why) {
        if (this.busy.has(channelId))
            return 0;
        const exec = this.lastDeleter.get(channelId);
        const since = Date.now() - 180_000;
        if (why === 'wipe' && exec && (await this.bot.access.trusted(guild, exec))) {
            this.bot.db.run('DELETE FROM msg_archive WHERE channel_id = ? AND deleted_at IS NOT NULL AND deleted_at >= ?', channelId, since);
            return 0;
        }
        const ch = guild.channels.cache.get(channelId);
        if (!ch || !restorable(ch.type))
            return 0;
        const rows = this.bot.db.all('SELECT * FROM msg_archive WHERE channel_id = ? AND deleted_at IS NOT NULL AND deleted_at >= ? ORDER BY created_at ASC LIMIT 500', channelId, since);
        if (!rows.length)
            return 0;
        this.busy.add(channelId);
        try {
            const n = await this.postRows(ch, rows);
            if (why === 'wipe' && n) {
                await this.bot.logs.alert(guild, 'security', {
                    emoji: 'recover', title: 'Message wipe reversed', color: 'warning',
                    desc: `${(0, util_1.plural)(n, 'message')} deleted in <#${channelId}> ${(0, util_1.plural)(n, 'was', 'were')} restored from the vault${exec ? ` (deleted by <@${exec}>)` : ''}.`,
                });
                if (exec)
                    await this.bot.nuke.note(guild, exec, 'messageWipe', `Wiped messages in <#${channelId}>`);
            }
            return n;
        }
        finally {
            this.busy.delete(channelId);
        }
    }
    /** A channel was rebuilt: put its whole archived history back. */
    async restoreChannel(oldId, ch) {
        this.flush();
        const limit = this.bot.settings.get(ch.guild.id).recovery.messages.perChannel;
        const rows = this.bot.db.all('SELECT * FROM msg_archive WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?', oldId, limit).reverse();
        if (!rows.length)
            return 0;
        this.bot.db.run('UPDATE msg_archive SET channel_id = ? WHERE channel_id = ?', ch.id, oldId);
        return this.postRows(ch, rows);
    }
    /**
     * Re-posts archived messages through a throw-away webhook so author names, avatars, embeds, attachments and stickers
     * (as images) survive. Runs of plain text from one author are merged into a single post: fewer requests, same look.
     */
    async postRows(ch, rows) {
        const hook = await ch.createWebhook({ name: 'AlexZer Restore', reason: 'AlexZer: restoring messages' }).catch(() => null);
        if (!hook)
            return 0;
        const db = this.bot.db;
        const plain = (r) => !r.attachments && !r.stickers && !r.embeds && !r.pinned && !db.get('SELECT 1 AS x FROM reaction_roles WHERE message_id = ?', r.id);
        const groups = [];
        for (const r of rows) {
            const g = groups[groups.length - 1];
            const last = g?.[g.length - 1];
            if (g && last && plain(r) && plain(last) && last.author_id === r.author_id && r.created_at - last.created_at < 300_000 && g.reduce((n, x) => n + (x.content?.length ?? 0) + 1, 0) + (r.content?.length ?? 0) < 1800)
                g.push(r);
            else
                groups.push([r]);
        }
        const pins = [];
        let n = 0;
        try {
            for (const g of groups) {
                const r = g[0];
                const files = [];
                const links = [];
                const cached = (id) => db.get("SELECT data FROM assets WHERE guild_id = ? AND kind = 'file' AND asset_id = ?", r.guild_id, id);
                for (const a of r.attachments ? JSON.parse(r.attachments) : []) {
                    const c = files.length < 10 ? cached(a.id) : undefined;
                    if (c?.data)
                        files.push(new discord_js_1.AttachmentBuilder(Buffer.from(c.data), { name: a.name }));
                    else
                        links.push(`[${a.name}](${a.url})`);
                }
                for (const s of r.stickers ? JSON.parse(r.stickers) : []) {
                    const c = files.length < 10 ? (cached(`st-${s.id}`) ?? this.bot.db.get("SELECT data FROM assets WHERE guild_id = ? AND kind = 'sticker' AND asset_id = ?", r.guild_id, s.id)) : undefined;
                    if (c?.data)
                        files.push(new discord_js_1.AttachmentBuilder(Buffer.from(c.data), { name: `${s.name}.png` }));
                    else
                        links.push(`[sticker: ${s.name}](${s.url})`);
                }
                const embeds = r.embeds ? JSON.parse(r.embeds).slice(0, 10).map((e) => new discord_js_1.EmbedBuilder(e)) : [];
                const base = {
                    content: (0, util_1.clip)([`-# ${(0, util_1.ts)(r.created_at, 'f')}`, g.map((x) => x.content ?? '').filter(Boolean).join('\n'), links.join('\n')].filter(Boolean).join('\n'), 2000),
                    embeds, files, allowedMentions: { parse: [] },
                };
                let sent = null;
                try {
                    sent = await hook.send({ ...base, username: safeName(r.author_name), avatarURL: r.author_avatar ?? undefined });
                }
                catch {
                    sent = await hook.send({ ...base, username: 'Restored message' }).catch((e) => { log.debug(`webhook send failed: ${(0, util_1.errMsg)(e)}`); return null; });
                }
                if (!sent)
                    continue;
                n += g.length;
                db.run('UPDATE msg_archive SET id = ?, channel_id = ?, deleted_at = NULL WHERE id = ?', sent.id, ch.id, r.id);
                for (const extra of g.slice(1))
                    db.run('DELETE FROM msg_archive WHERE id = ?', extra.id);
                if (r.pinned)
                    pins.push(sent.id);
                const rr = db.all('SELECT emoji FROM reaction_roles WHERE message_id = ?', r.id);
                if (rr.length) {
                    db.run('UPDATE reaction_roles SET message_id = ?, channel_id = ? WHERE message_id = ?', sent.id, ch.id, r.id);
                    for (const x of rr)
                        await sent.react(x.emoji).catch(() => undefined);
                }
            }
        }
        finally {
            await hook.delete('AlexZer: restore finished').catch(() => undefined);
        }
        for (const id of pins.slice(0, 50))
            await ch.messages.pin(id).catch(() => undefined);
        return n;
    }
    // ------------------------------------------------------------ maintenance
    trim() {
        this.flush();
        const db = this.bot.db;
        const guilds = db.all('SELECT guild_id, COUNT(*) AS n FROM msg_archive GROUP BY guild_id');
        for (const g of guilds) {
            const cfg = this.bot.settings.get(g.guild_id).recovery.messages;
            db.run('DELETE FROM msg_archive WHERE rowid IN (SELECT rowid FROM (SELECT rowid, ROW_NUMBER() OVER (PARTITION BY channel_id ORDER BY created_at DESC) AS rn FROM msg_archive WHERE guild_id = ? AND deleted_at IS NULL) WHERE rn > ?)', g.guild_id, cfg.perChannel);
            if (g.n > cfg.perGuild)
                db.run('DELETE FROM msg_archive WHERE rowid IN (SELECT rowid FROM msg_archive WHERE guild_id = ? ORDER BY created_at ASC LIMIT ?)', g.guild_id, g.n - cfg.perGuild);
        }
        db.run('DELETE FROM msg_archive WHERE deleted_at IS NOT NULL AND deleted_at < ?', Date.now() - 6 * 3_600_000);
        const sizes = db.all("SELECT guild_id, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM assets WHERE kind = 'file' GROUP BY guild_id");
        for (const s of sizes) {
            if (s.bytes <= FILE_GUILD_CAP)
                continue;
            db.run("DELETE FROM assets WHERE rowid IN (SELECT rowid FROM assets WHERE guild_id = ? AND kind = 'file' ORDER BY created_at ASC LIMIT (SELECT COUNT(*) / 4 FROM assets WHERE guild_id = ? AND kind = 'file'))", s.guild_id, s.guild_id);
        }
        db.run("DELETE FROM assets WHERE kind = 'file' AND created_at < ?", Date.now() - 31 * 86_400_000);
    }
    stats(guildId) {
        return {
            messages: this.bot.db.get('SELECT COUNT(*) AS n FROM msg_archive WHERE guild_id = ? AND deleted_at IS NULL', guildId)?.n ?? 0,
            files: this.bot.db.get("SELECT COUNT(*) AS n FROM assets WHERE guild_id = ? AND kind = 'file'", guildId)?.n ?? 0,
        };
    }
}
exports.MessageVault = MessageVault;
//# sourceMappingURL=messages.js.map