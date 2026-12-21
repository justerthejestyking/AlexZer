"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VaultService = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const config_1 = require("../../core/config");
const logger_1 = require("../../core/logger");
const util_1 = require("../../core/util");
const service_1 = require("./service");
const log = (0, logger_1.createLogger)('vault');
const MAX_FILE = 150 * 1024;
/** Everything that would let someone edit, delete or post into a log channel. */
const LOCK = discord_js_1.PermissionFlagsBits.SendMessages | discord_js_1.PermissionFlagsBits.AddReactions | discord_js_1.PermissionFlagsBits.ManageMessages | discord_js_1.PermissionFlagsBits.ManageChannels | discord_js_1.PermissionFlagsBits.ManageWebhooks | discord_js_1.PermissionFlagsBits.ManageRoles |
    discord_js_1.PermissionFlagsBits.CreateInstantInvite | discord_js_1.PermissionFlagsBits.MentionEveryone | discord_js_1.PermissionFlagsBits.SendMessagesInThreads | discord_js_1.PermissionFlagsBits.CreatePublicThreads | discord_js_1.PermissionFlagsBits.CreatePrivateThreads;
const READ = discord_js_1.PermissionFlagsBits.ViewChannel | discord_js_1.PermissionFlagsBits.ReadMessageHistory;
const embedSize = (e) => (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0) + (e.author?.name.length ?? 0) +
    (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0);
/**
 * Log Vault: every log entry is archived in SQLite before it is posted, log channels are locked down, and if a
 * log message or channel is deleted/wiped (raid, nuke, rogue admin) the entries are re-posted in order.
 */
class VaultService {
    bot;
    rebuilt = new cache_1.TTLCache(3_600_000, 200);
    locks = new Set();
    healTimers = new Map();
    constructor(bot) {
        this.bot = bot;
    }
    cfg(guildId) {
        return this.bot.settings.get(guildId);
    }
    isVaultChannel(guildId, channelId) {
        return Object.values(this.cfg(guildId).logging.channels).includes(channelId);
    }
    /** True for a log channel that was already recreated (used to stop duplicate restores). */
    isReplaced(channelId) {
        return this.rebuilt.has(channelId);
    }
    categoriesOf(guildId, channelId) {
        return Object.entries(this.cfg(guildId).logging.channels).filter(([, id]) => id === channelId).map(([c]) => c);
    }
    // ---------------------------------------------------------------- archive
    archive(guildId, category, channelId, embed, files = []) {
        const stored = { embed: embed.toJSON() };
        const kept = [];
        for (const f of files) {
            const buf = f.attachment;
            if (Buffer.isBuffer(buf) && buf.length <= MAX_FILE)
                kept.push({ name: f.name ?? 'file.txt', b64: buf.toString('base64') });
        }
        if (kept.length)
            stored.files = kept;
        return this.bot.db.run('INSERT INTO log_archive (guild_id, category, channel_id, message_id, payload, created_at) VALUES (?, ?, ?, NULL, ?, ?)', guildId, category, channelId, JSON.stringify(stored), Date.now()).lastId;
    }
    setMessage(rowId, messageId) {
        this.bot.db.run('UPDATE log_archive SET message_id = ? WHERE id = ?', messageId, rowId);
    }
    /** Keeps the archive in sync when a log message is edited (e.g. a case reason changes). */
    updatePayload(messageId, embed) {
        this.bot.db.run('UPDATE log_archive SET payload = ? WHERE message_id = ? AND payload NOT LIKE \'%"files"%\'', JSON.stringify({ embed: embed.toJSON() }), messageId);
    }
    count(guildId, category) {
        return category
            ? (this.bot.db.get('SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ? AND category = ?', guildId, category)?.n ?? 0)
            : (this.bot.db.get('SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ?', guildId)?.n ?? 0);
    }
    trim() {
        const guilds = this.bot.db.all('SELECT guild_id FROM log_archive GROUP BY guild_id HAVING COUNT(*) > 500');
        for (const { guild_id } of guilds) {
            const keep = this.cfg(guild_id).vault.retention;
            this.bot.db.run('DELETE FROM log_archive WHERE guild_id = ? AND id NOT IN (SELECT id FROM log_archive WHERE guild_id = ? ORDER BY id DESC LIMIT ?)', guild_id, guild_id, keep);
        }
    }
    // ---------------------------------------------------------------- protection
    desiredOverwrites(guild, existing) {
        const viewers = this.cfg(guild.id).vault.viewerRoles.filter((id) => guild.roles.cache.has(id));
        const list = [
            { id: guild.id, type: discord_js_1.OverwriteType.Role, allow: 0n, deny: discord_js_1.PermissionFlagsBits.ViewChannel | LOCK },
            ...viewers.map((id) => ({ id, type: discord_js_1.OverwriteType.Role, allow: READ, deny: LOCK })),
        ];
        const me = this.bot.user?.id;
        if (me) {
            list.push({ id: me, type: discord_js_1.OverwriteType.Member, allow: READ | discord_js_1.PermissionFlagsBits.SendMessages | discord_js_1.PermissionFlagsBits.EmbedLinks | discord_js_1.PermissionFlagsBits.AttachFiles | discord_js_1.PermissionFlagsBits.ManageChannels | discord_js_1.PermissionFlagsBits.ManageRoles, deny: 0n });
        }
        const taken = new Set(list.map((o) => (typeof o === 'object' && 'id' in o ? String(o.id) : '')));
        for (const o of existing?.permissionOverwrites.cache.values() ?? []) {
            if (taken.has(o.id))
                continue;
            list.push({ id: o.id, type: o.type, allow: o.allow.bitfield & ~LOCK, deny: o.deny.bitfield | LOCK });
        }
        return list;
    }
    isProtected(guild, ch) {
        const everyone = ch.permissionOverwrites.cache.get(guild.id);
        const me = this.bot.user ? ch.permissionOverwrites.cache.get(this.bot.user.id) : undefined;
        return !!everyone?.deny.has(discord_js_1.PermissionFlagsBits.ViewChannel) && !!everyone.deny.has(discord_js_1.PermissionFlagsBits.ManageMessages) && !!me?.allow.has(discord_js_1.PermissionFlagsBits.SendMessages);
    }
    async protect(guild, ch) {
        await ch.permissionOverwrites.set(this.desiredOverwrites(guild, ch), 'AlexZer Vault: protect log channel');
    }
    /** Creates (or reuses) the log channel for `category` and keeps it locked down. */
    async ensureChannel(guild, category, parentId) {
        const cfg = this.cfg(guild.id);
        const existing = cfg.logging.channels[category];
        const found = existing ? guild.channels.cache.get(existing) : undefined;
        if (found?.type === discord_js_1.ChannelType.GuildText) {
            if (!this.isProtected(guild, found))
                await this.protect(guild, found).catch((e) => log.warn(`protect failed: ${(0, util_1.errMsg)(e)}`));
            return found;
        }
        const ch = await guild.channels.create({
            name: service_1.LOG_CATEGORIES[category].channel,
            type: discord_js_1.ChannelType.GuildText,
            parent: parentId ?? cfg.logging.categoryId,
            topic: `${service_1.LOG_CATEGORIES[category].blurb} | Protected by AlexZer Vault`,
            permissionOverwrites: this.desiredOverwrites(guild, null),
            reason: 'AlexZer: log channel',
        });
        this.bot.settings.update(guild.id, (s) => {
            s.logging.channels[category] = ch.id;
            s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic };
        });
        return ch;
    }
    // ---------------------------------------------------------------- restore
    async repost(ch, rows) {
        let sent = 0;
        let batch = [];
        let size = 0;
        const flush = async () => {
            if (!batch.length)
                return;
            const rs = batch;
            batch = [];
            size = 0;
            const embeds = [];
            const files = [];
            for (const r of rs) {
                const p = JSON.parse(r.payload);
                const e = new discord_js_1.EmbedBuilder(p.embed);
                e.setFooter({ text: (0, util_1.clip)(`${e.data.footer?.text ?? config_1.config.brand} • restored by Vault`, 2000), iconURL: e.data.footer?.icon_url });
                embeds.push(e);
                for (const f of p.files ?? [])
                    files.push(new discord_js_1.AttachmentBuilder(Buffer.from(f.b64, 'base64'), { name: f.name }));
            }
            try {
                const msg = await this.bot.keyed.run(`log:${ch.id}`, () => ch.send({ embeds, files }), 400);
                this.bot.db.tx(() => { for (const r of rs)
                    this.bot.db.run('UPDATE log_archive SET message_id = ?, channel_id = ? WHERE id = ?', msg.id, ch.id, r.id); });
                sent += rs.length;
            }
            catch (err) {
                log.warn(`could not restore ${(0, util_1.plural)(rs.length, 'log entry', 'log entries')}: ${(0, util_1.errMsg)(err)}`);
            }
        };
        for (const r of rows) {
            let p;
            try {
                p = JSON.parse(r.payload);
            }
            catch {
                continue;
            }
            if (p.files?.length) {
                await flush();
                batch = [r];
                await flush();
                continue;
            }
            const sz = embedSize(p.embed);
            if (batch.length >= 10 || size + sz > 5600)
                await flush();
            batch.push(r);
            size += sz;
        }
        await flush();
        return sent;
    }
    /** A single log message vanished: put it back. */
    async onMessagesDeleted(guildId, channelId, messageIds) {
        const cfg = this.cfg(guildId);
        if (!cfg.vault.enabled || !this.isVaultChannel(guildId, channelId) || !messageIds.length)
            return;
        const guild = this.bot.guilds.cache.get(guildId);
        const ch = guild?.channels.cache.get(channelId);
        if (!guild || !ch?.isSendable())
            return;
        const rows = [];
        for (const ids of (0, util_1.chunk)(messageIds, 200)) {
            rows.push(...this.bot.db.all(`SELECT * FROM log_archive WHERE guild_id = ? AND message_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, guildId, ...ids));
        }
        if (!rows.length)
            return;
        const restored = await this.repost(ch, rows);
        if (restored)
            log.info(`restored ${restored} deleted log entr${restored === 1 ? 'y' : 'ies'} in ${guild.name}`);
    }
    /** Re-post the newest archived entries of `categories` into `ch` (oldest first). */
    async replay(guild, ch, categories) {
        if (!categories.length)
            return 0;
        const limit = this.cfg(guild.id).vault.replayLimit;
        const marks = categories.map(() => '?').join(',');
        const rows = this.bot.db.all(`SELECT * FROM (SELECT * FROM log_archive WHERE guild_id = ? AND category IN (${marks}) ORDER BY id DESC LIMIT ?) ORDER BY id ASC`, guild.id, ...categories, limit);
        return this.repost(ch, rows);
    }
    /** A log channel was deleted: recreate it (locked down) and replay its history. */
    async handleChannelDeleted(guild, channelId) {
        const cfg = this.cfg(guild.id);
        if (!cfg.vault.enabled || !this.isVaultChannel(guild.id, channelId) || this.locks.has(channelId))
            return null;
        this.locks.add(channelId);
        try {
            const cats = this.categoriesOf(guild.id, channelId);
            const meta = cfg.vault.channelMeta[channelId];
            const parent = meta?.parentId && guild.channels.cache.has(meta.parentId) ? meta.parentId : cfg.logging.categoryId && guild.channels.cache.has(cfg.logging.categoryId) ? cfg.logging.categoryId : undefined;
            const ch = await guild.channels.create({
                name: meta?.name ?? service_1.LOG_CATEGORIES[cats[0]].channel,
                type: discord_js_1.ChannelType.GuildText,
                parent,
                topic: meta?.topic ?? `${service_1.LOG_CATEGORIES[cats[0]].blurb} | Protected by AlexZer Vault`,
                permissionOverwrites: this.desiredOverwrites(guild, null),
                reason: 'AlexZer Vault: log channel was deleted, restoring it',
            });
            this.rebuilt.set(channelId, true);
            this.bot.settings.update(guild.id, (s) => {
                for (const c of cats)
                    s.logging.channels[c] = ch.id;
                s.vault.channelMeta[ch.id] = { name: ch.name, parentId: ch.parentId, topic: ch.topic };
                delete s.vault.channelMeta[channelId];
            });
            this.bot.db.run('UPDATE log_archive SET channel_id = ? WHERE guild_id = ? AND channel_id = ?', ch.id, guild.id, channelId);
            const restored = await this.replay(guild, ch, cats);
            await this.bot.logs.alert(guild, 'security', {
                emoji: 'vault', title: 'Log channel restored', color: 'success',
                desc: `A protected log channel was deleted. AlexZer recreated <#${ch.id}> and replayed ${(0, util_1.plural)(restored, 'entry', 'entries')} from the vault.`,
            });
            log.info(`rebuilt log channel #${ch.name} in ${guild.name} (${restored} entries replayed)`);
            return ch;
        }
        catch (err) {
            log.error(`could not rebuild log channel in ${guild.id}: ${(0, util_1.errMsg)(err)}`);
            return null;
        }
        finally {
            this.locks.delete(channelId);
        }
    }
    /** A trusted admin removed a log channel on purpose: stop protecting it (the archive is kept). */
    release(guild, channelId) {
        const cats = this.categoriesOf(guild.id, channelId);
        if (!cats.length)
            return;
        this.bot.settings.update(guild.id, (s) => { for (const c of cats)
            delete s.logging.channels[c]; delete s.vault.channelMeta[channelId]; });
        log.info(`log channel ${channelId} removed by a trusted user; mapping released for ${guild.id}`);
    }
    requestHeal(guild) {
        if (this.healTimers.has(guild.id))
            return;
        this.healTimers.set(guild.id, setTimeout(() => {
            this.healTimers.delete(guild.id);
            void this.heal(guild).catch((e) => log.warn(`heal failed: ${(0, util_1.errMsg)(e)}`));
        }, 5000));
    }
    /** Make sure every log channel exists, is locked down and still has its history. `deep` also checks for wiped channels. */
    async heal(guild, deep = false) {
        const out = { rebuilt: 0, protectedNow: 0, replayed: 0 };
        const cfg = this.cfg(guild.id);
        if (!cfg.vault.enabled)
            return out;
        for (const channelId of new Set(Object.values(cfg.logging.channels))) {
            const ch = guild.channels.cache.get(channelId);
            if (!ch) {
                if (await this.handleChannelDeleted(guild, channelId))
                    out.rebuilt++;
                continue;
            }
            if (ch.type !== discord_js_1.ChannelType.GuildText)
                continue;
            if (!this.isProtected(guild, ch)) {
                await this.protect(guild, ch).then(() => out.protectedNow++).catch((e) => log.warn(`protect failed: ${(0, util_1.errMsg)(e)}`));
            }
            if (deep) {
                const latest = await ch.messages.fetch({ limit: 1 }).catch(() => null);
                const cats = this.categoriesOf(guild.id, channelId);
                const had = this.bot.db.get(`SELECT COUNT(*) AS n FROM log_archive WHERE guild_id = ? AND channel_id = ? AND message_id IS NOT NULL`, guild.id, channelId)?.n ?? 0;
                if (latest && latest.size === 0 && had > 0)
                    out.replayed += await this.replay(guild, ch, cats);
            }
        }
        return out;
    }
}
exports.VaultService = VaultService;
//# sourceMappingURL=vault.js.map