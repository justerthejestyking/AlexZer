"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AntiNukeService = void 0;
const discord_js_1 = require("discord.js");
const discord_js_2 = require("discord.js");
const access_1 = require("../../core/access");
const cache_1 = require("../../core/cache");
const logger_1 = require("../../core/logger");
const ratelimit_1 = require("../../core/ratelimit");
const settings_1 = require("../../core/settings");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const service_1 = require("../recovery/service");
const log = (0, logger_1.createLogger)('antinuke');
const COUNTED = {
    [discord_js_1.AuditLogEvent.ChannelDelete]: 'channelDelete', [discord_js_1.AuditLogEvent.ChannelCreate]: 'channelCreate',
    [discord_js_1.AuditLogEvent.RoleDelete]: 'roleDelete', [discord_js_1.AuditLogEvent.RoleCreate]: 'roleCreate',
    [discord_js_1.AuditLogEvent.MemberBanAdd]: 'memberBan', [discord_js_1.AuditLogEvent.MemberKick]: 'memberKick',
    [discord_js_1.AuditLogEvent.WebhookCreate]: 'webhookCreate', [discord_js_1.AuditLogEvent.EmojiDelete]: 'emojiDelete', [discord_js_1.AuditLogEvent.StickerDelete]: 'emojiDelete',
};
const SPECIAL = new Set([
    discord_js_1.AuditLogEvent.BotAdd, discord_js_1.AuditLogEvent.MemberPrune, discord_js_1.AuditLogEvent.RoleUpdate, discord_js_1.AuditLogEvent.MemberRoleUpdate, discord_js_1.AuditLogEvent.GuildUpdate, discord_js_1.AuditLogEvent.MessageDelete, discord_js_1.AuditLogEvent.MessageBulkDelete,
    discord_js_1.AuditLogEvent.ChannelUpdate, discord_js_1.AuditLogEvent.ChannelOverwriteCreate, discord_js_1.AuditLogEvent.ChannelOverwriteUpdate, discord_js_1.AuditLogEvent.ChannelOverwriteDelete,
    discord_js_1.AuditLogEvent.AutoModerationRuleDelete, discord_js_1.AuditLogEvent.AutoModerationRuleUpdate,
]);
/**
 * Anti-nuke. Everything is driven by the real-time audit-log stream (GuildAuditLogEntryCreate): the executor is
 * verified by Discord itself, so only the person who actually did the damage is ever punished.
 */
class AntiNukeService {
    bot;
    windows = new ratelimit_1.SlidingWindow();
    risk = new ratelimit_1.SlidingWindow();
    beast = new Map();
    slow = new ratelimit_1.SlidingWindow();
    pool = new ratelimit_1.SlidingWindow();
    poolWho = new cache_1.TTLCache(60_000, 300);
    events = new ratelimit_1.SlidingWindow();
    healthAlerted = new Map();
    resync = new Map();
    ledgers = new cache_1.TTLCache(15 * 60_000, 300);
    punished = new cache_1.TTLCache(5 * 60_000, 300);
    incident = new Map();
    timers = new Map();
    constructor(bot) {
        this.bot = bot;
    }
    inIncident(guildId) {
        return (this.incident.get(guildId) ?? 0) > Date.now();
    }
    sweep() {
        this.windows.sweep();
        this.ledgers.sweep();
        for (const [g, t] of this.incident)
            if (t < Date.now())
                this.incident.delete(g);
    }
    ledger(guildId, uid) {
        const key = `${guildId}:${uid}`;
        return this.ledgers.get(key) ?? this.ledgers.set(key, (0, service_1.newLedger)());
    }
    async handle(e, guild) {
        const n = this.bot.settings.get(guild.id).antiNuke;
        const uid = e.executorId;
        if (!n.enabled || uid === this.bot.user?.id)
            return;
        if (!uid) {
            // Linked-role / system grants carry no executor: dangerous roles handed out that way are taken straight back.
            if (e.action === discord_js_1.AuditLogEvent.MemberRoleUpdate && n.protectPermissions)
                await this.onMemberRoles(guild, e, null);
            return;
        }
        let counted = COUNTED[e.action];
        if (e.action === discord_js_1.AuditLogEvent.MemberUpdate)
            counted = e.changes.some((c) => c.key === 'communication_disabled_until' && c.new) ? 'memberTimeout' : undefined;
        if (!counted && !SPECIAL.has(e.action))
            return;
        const vaultDelete = e.action === discord_js_1.AuditLogEvent.ChannelDelete && !!e.targetId && this.bot.vault.isVaultChannel(guild.id, e.targetId);
        if (this.bot.access.isOwnerLevel(guild, uid)) {
            if (vaultDelete && e.targetId)
                this.bot.vault.release(guild, e.targetId);
            return;
        }
        let mult = 1;
        if (await this.bot.access.trusted(guild, uid)) {
            if (vaultDelete && e.targetId) {
                this.bot.vault.release(guild, e.targetId);
                return;
            }
            if (n.maintenanceUntil > Date.now() || !(n.zeroTrust || n.antiBetray))
                return;
            if (!n.zeroTrust) {
                // Anti-betray: whitelisted accounts can be hacked too, so they keep (x3) limits on destructive actions.
                if (!counted)
                    return;
                mult = 3;
            }
        }
        switch (e.action) {
            case discord_js_1.AuditLogEvent.BotAdd:
                if (n.protectBots)
                    await this.onBotAdd(guild, e, uid);
                return;
            case discord_js_1.AuditLogEvent.MemberPrune:
                await this.trigger(guild, uid, 'Member prune');
                return;
            case discord_js_1.AuditLogEvent.RoleUpdate:
                if (n.protectPermissions)
                    await this.onRoleUpdate(guild, e, uid);
                return;
            case discord_js_1.AuditLogEvent.MemberRoleUpdate:
                await this.onMemberRoles(guild, e, uid);
                return;
            case discord_js_1.AuditLogEvent.GuildUpdate:
                if (n.protectGuild)
                    await this.onGuildUpdate(guild, e, uid);
                return;
            case discord_js_1.AuditLogEvent.MessageDelete:
            case discord_js_1.AuditLogEvent.MessageBulkDelete:
                await this.onMessageDelete(guild, e, uid);
                return;
            case discord_js_1.AuditLogEvent.ChannelOverwriteCreate:
            case discord_js_1.AuditLogEvent.ChannelOverwriteUpdate:
                await this.onOverwrite(guild, e, uid);
                await this.onChannelTamper(guild, e);
                return;
            case discord_js_1.AuditLogEvent.ChannelUpdate:
            case discord_js_1.AuditLogEvent.ChannelOverwriteDelete:
                await this.onChannelTamper(guild, e);
                return;
            case discord_js_1.AuditLogEvent.AutoModerationRuleDelete:
            case discord_js_1.AuditLogEvent.AutoModerationRuleUpdate:
                this.scheduleResync(guild);
                return;
            default:
        }
        if (counted)
            await this.onCounted(guild, e, uid, counted, mult);
    }
    /** Counts an action against the configured limit; returns true when it triggered the punishment. */
    async note(guild, uid, action, why, mult = 1) {
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        if (!cfg.enabled || ((await this.bot.access.trusted(guild, uid)) && !cfg.zeroTrust && mult === 1))
            return false;
        const lim = cfg.limits[action];
        const key = `${guild.id}:${uid}:${action}`;
        const allowed = this.isBeast(guild.id) ? 0 : lim.count * mult;
        const n = this.windows.hit(key, lim.seconds * 1000);
        let breach = n > allowed ? `${n} in ${lim.seconds}s, limit ${allowed}${this.isBeast(guild.id) ? ', beast mode' : ''}` : '';
        if (!breach && cfg.slowBurn) {
            // Slow-burn guard: spreading the damage out to stay under the burst limit still adds up over minutes and hours.
            const m5 = this.slow.hit(`${key}:5m`, 300_000);
            const h1 = this.slow.hit(`${key}:1h`, 3_600_000);
            if (m5 > lim.count * 3 * mult)
                breach = `${m5} in 5 minutes (slow-burn)`;
            else if (h1 > lim.count * 6 * mult)
                breach = `${h1} in 1 hour (slow-burn)`;
        }
        if (breach) {
            await this.trigger(guild, uid, `${settings_1.NUKE_LABELS[action]}: ${why} (${breach})`);
            return true;
        }
        // Pooled guard: several accounts that each stay below their own limit are still one attack.
        const pk = `${guild.id}:${action}`;
        const pooled = this.pool.hit(pk, lim.seconds * 1000);
        const who = this.poolWho.get(pk) ?? this.poolWho.set(pk, new Set());
        who.add(uid);
        if (who.size >= 2 && pooled > lim.count * 2) {
            this.engageBeast(guild, `coordinated ${settings_1.NUKE_LABELS[action].toLowerCase()}`, true);
            for (const u of who)
                await this.trigger(guild, u, `Coordinated ${settings_1.NUKE_LABELS[action].toLowerCase()}: ${pooled} actions by ${who.size} accounts in ${lim.seconds}s`);
            return true;
        }
        return false;
    }
    /** Server-wide high-alert: for a while the first destructive action by anyone untrusted is punished on sight. */
    engageBeast(guild, why, emergency) {
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        if (!cfg.beastMode || this.isBeast(guild.id))
            return;
        this.beast.set(guild.id, Date.now() + cfg.beastMinutes * 60_000);
        void this.bot.logs.alert(guild, 'security', { emoji: 'nuke', title: 'Beast mode engaged', color: 'security', desc: `${why}. For ${cfg.beastMinutes} minutes the first destructive action by anyone untrusted is punished on sight.` });
        if (emergency && cfg.autoEmergency)
            void this.emergency(guild, true, `Beast mode: ${why}`);
    }
    /**
     * Early warning straight from the gateway, independent of the audit log: if the audit stream is delayed, blocked
     * or the bot lost View Audit Log, a surge of deletions still puts the server on high alert.
     */
    onGatewayDestruction(guild, kind) {
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        if (!cfg.enabled || !cfg.beastMode)
            return;
        if (this.events.hit(`${guild.id}:${kind}`, 5000) >= cfg.earlyWarn)
            this.engageBeast(guild, `${kind} surge detected`, false);
    }
    scheduleResync(guild) {
        clearTimeout(this.resync.get(guild.id));
        this.resync.set(guild.id, setTimeout(() => { this.resync.delete(guild.id); void this.bot.automod.syncNative(guild); }, 2000));
    }
    /** Channel permission overwrites that hand out management rights are stripped again. */
    async onOverwrite(guild, e, uid) {
        const ch = e.targetId ? guild.channels.cache.get(e.targetId) : undefined;
        const id = e.extra?.id;
        if (!ch || !id || !('permissionOverwrites' in ch))
            return;
        const ow = ch.permissionOverwrites.cache.get(id);
        if (!ow)
            return;
        const bad = { ManageChannels: discord_js_2.PermissionFlagsBits.ManageChannels, ManageRoles: discord_js_2.PermissionFlagsBits.ManageRoles, ManageWebhooks: discord_js_2.PermissionFlagsBits.ManageWebhooks, MentionEveryone: discord_js_2.PermissionFlagsBits.MentionEveryone };
        const opts = {};
        for (const [k, bit] of Object.entries(bad))
            if (ow.allow.has(bit))
                opts[k] = null;
        if (!Object.keys(opts).length)
            return;
        await ow.edit(opts, '[AlexZer] reverted a management-permission grant').catch(() => undefined);
        await this.bot.logs.alert(guild, 'security', { emoji: 'shield', title: 'Channel permission grant reverted', color: 'warning', desc: `<@${uid}> gave <#${ch.id}> management rights to \`${id}\`. They were removed again.` });
        if (this.windows.hit(`${guild.id}:${uid}:perm`, 60_000) >= 2)
            await this.trigger(guild, uid, 'Repeated dangerous permission grants');
    }
    // ---------------------------------------------------------------- self-protection
    /** Alerts when AlexZer itself is crippled (lost permissions, outranked): the most common way a bypass starts. */
    async checkHealth(guild, force = false) {
        const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
        if (!me)
            return [];
        const problems = [];
        if (!me.permissions.has(discord_js_2.PermissionFlagsBits.Administrator)) {
            const need = discord_js_2.PermissionFlagsBits.ViewAuditLog | discord_js_2.PermissionFlagsBits.BanMembers | discord_js_2.PermissionFlagsBits.KickMembers | discord_js_2.PermissionFlagsBits.ManageRoles | discord_js_2.PermissionFlagsBits.ManageChannels | discord_js_2.PermissionFlagsBits.ManageGuild | discord_js_2.PermissionFlagsBits.ManageWebhooks | discord_js_2.PermissionFlagsBits.ModerateMembers | discord_js_2.PermissionFlagsBits.ManageMessages;
            const miss = (0, access_1.permNames)(need & ~me.permissions.bitfield);
            if (miss.length)
                problems.push(`Missing permissions: ${miss.join(', ')}`);
        }
        const exposed = guild.members.cache.filter((m) => !m.user.bot && m.id !== guild.ownerId && (0, access_1.hasDangerous)(m.permissions.bitfield) && m.roles.highest.comparePositionTo(me.roles.highest) >= 0 && !this.bot.access.quickTrusted(guild, m.id));
        if (exposed.size)
            problems.push(`${exposed.size} member(s) with dangerous permissions rank at or above my role, so I could not punish them. Move my role to the very top.`);
        const key = problems.join('|');
        const prev = this.healthAlerted.get(guild.id);
        if (problems.length && (force || !prev || prev.key !== key || Date.now() - prev.at > 12 * 3_600_000)) {
            this.healthAlerted.set(guild.id, { key, at: Date.now() });
            const embed = { emoji: 'warning', title: 'Protection is degraded', color: 'security', desc: problems.map((p) => `- ${p}`).join('\n') };
            void this.bot.logs.alert(guild, 'security', embed);
            const owner = await guild.fetchOwner().catch(() => null);
            await owner?.send({ embeds: [(0, ui_1.card)(this.bot, embed)] }).catch(() => undefined);
        }
        else if (!problems.length)
            this.healthAlerted.delete(guild.id);
        return problems;
    }
    async healthTick() {
        for (const g of this.bot.guilds.cache.values())
            await this.checkHealth(g).catch(() => undefined);
    }
    /** A moderator using AlexZer's own /ban and /kick is limited as well (a hacked moderator cannot mass-ban through the bot). */
    staffAllowed(guild, userId, action) {
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        if (!cfg.enabled || this.bot.access.quickTrusted(guild, userId))
            return true;
        const lim = cfg.limits[action];
        return this.windows.hit(`${guild.id}:${userId}:cmd:${action}`, lim.seconds * 4000) <= lim.count * 4;
    }
    isBeast(guildId) {
        return (this.beast.get(guildId) ?? 0) > Date.now();
    }
    // ---------------------------------------------------------------- emergency mode
    /** Emergency mode: pauses invites, locks channels and strips dangerous permissions from non-trusted roles (restored exactly afterwards). */
    async emergency(guild, on, why) {
        const s = this.bot.settings.get(guild.id);
        const tasks = [];
        let touched = 0;
        if (on) {
            const stripped = { ...s.antiNuke.emergencyStripped };
            const me = guild.members.me;
            for (const role of guild.roles.cache.values()) {
                if (role.managed || s.trustedRoles.includes(role.id) || !(0, access_1.hasDangerous)(role.permissions.bitfield))
                    continue;
                if (me && role.id !== guild.id && role.comparePositionTo(me.roles.highest) >= 0)
                    continue;
                stripped[role.id] = stripped[role.id] ?? role.permissions.bitfield.toString();
                tasks.push(this.bot.queue.add(() => role.setPermissions(role.permissions.bitfield & ~access_1.DANGEROUS_PERMS, `[AlexZer] emergency mode: ${why}`)));
                touched++;
            }
            this.bot.settings.update(guild.id, (x) => { x.antiNuke.emergencyUntil = Date.now() + x.antiNuke.emergencyMinutes * 60_000; x.antiNuke.emergencyStripped = stripped; });
            tasks.push(guild.disableInvites(true));
            tasks.push(this.bot.antiraid.lockGuild(guild, this.bot.user?.id ?? '0', s.antiNuke.emergencyMinutes, 'Emergency mode'));
        }
        else {
            for (const [id, bits] of Object.entries(s.antiNuke.emergencyStripped)) {
                const role = guild.roles.cache.get(id);
                if (role) {
                    tasks.push(this.bot.queue.add(() => role.setPermissions(BigInt(bits), '[AlexZer] emergency mode ended')));
                    touched++;
                }
            }
            this.bot.settings.update(guild.id, (x) => { x.antiNuke.emergencyUntil = 0; x.antiNuke.emergencyStripped = {}; });
            if (!s.antiRaid.invitesPaused)
                tasks.push(guild.disableInvites(false));
            tasks.push(this.bot.antiraid.unlockGuild(guild));
        }
        const res = await Promise.allSettled(tasks);
        for (const r of res)
            if (r.status === 'rejected')
                log.debug(`emergency step failed: ${(0, util_1.errMsg)(r.reason)}`);
        await this.bot.logs.alert(guild, 'security', {
            emoji: on ? 'siren' : 'unlock', title: on ? 'Emergency mode ON' : 'Emergency mode OFF', color: on ? 'security' : 'success',
            desc: on ? `${why}\nInvites paused, channels locked and ${touched} risky role(s) stripped of dangerous permissions until <t:${Math.floor((s.antiNuke.emergencyUntil || Date.now() + s.antiNuke.emergencyMinutes * 60_000) / 1000)}:R>.` : `${why}\nPermissions of ${touched} role(s) restored, channels unlocked.`,
        });
        return touched;
    }
    async tick() {
        const now = Date.now();
        for (const g of this.bot.guilds.cache.values()) {
            const n = this.bot.settings.get(g.id).antiNuke;
            if (n.emergencyUntil && n.emergencyUntil <= now)
                await this.emergency(g, false, 'Emergency mode expired.').catch((e) => log.warn((0, util_1.errMsg)(e)));
        }
    }
    async onCounted(guild, e, uid, action, mult) {
        const cfg = this.bot.settings.get(guild.id);
        const led = this.ledger(guild.id, uid);
        const t = e.targetId;
        led.touched++;
        if (t) {
            if (action === 'channelDelete')
                led.channels.add(t);
            else if (action === 'channelCreate')
                led.createdChannels.add(t);
            else if (action === 'roleDelete')
                led.roles.add(t);
            else if (action === 'roleCreate')
                led.createdRoles.add(t);
            else if (action === 'memberBan')
                led.bans.add(t);
            else if (action === 'emojiDelete')
                (e.action === discord_js_1.AuditLogEvent.StickerDelete ? led.stickers : led.emojis).add(t);
        }
        if (action === 'webhookCreate' && cfg.antiNuke.protectWebhooks && t) {
            const hook = await this.bot.fetchWebhook(t).catch(() => null);
            await hook?.delete('[AlexZer] unauthorised webhook').catch(() => undefined);
        }
        if (action === 'channelDelete' && t && cfg.vault.punishTamper && this.bot.vault.isVaultChannel(guild.id, t)) {
            await this.trigger(guild, uid, 'Deleted a protected log channel');
            return;
        }
        if (this.risk.hit(guild.id, 60_000) >= cfg.antiNuke.beastPoints)
            this.engageBeast(guild, 'server-wide risk is high', true);
        if (await this.note(guild, uid, action, 'burst', mult))
            return;
        if (this.punished.has(`${guild.id}:${uid}`))
            this.scheduleRecovery(guild, uid);
    }
    async onBotAdd(guild, e, uid) {
        if (!e.targetId)
            return;
        const bot = await guild.members.fetch(e.targetId).catch(() => null);
        const out = await bot?.kick('[AlexZer] bot added by an untrusted user').then(() => 'and was kicked', () => 'but could not be kicked (role hierarchy)') ?? 'but could not be found';
        await this.bot.logs.alert(guild, 'security', {
            emoji: 'warning', title: 'Unauthorised bot blocked', color: 'warning',
            desc: `<@${uid}> added <@${e.targetId}> ${out}. Add the person to the whitelist with \`/whitelist add\` if this was intended.`,
        });
    }
    async onRoleUpdate(guild, e, uid) {
        const ch = e.changes.find((c) => c.key === 'permissions');
        if (!ch || !e.targetId)
            return;
        const before = BigInt(String(ch.old ?? 0));
        const after = BigInt(String(ch.new ?? 0));
        if (!(0, access_1.hasDangerous)(after & ~before))
            return;
        await guild.roles.cache.get(e.targetId)?.setPermissions(before, '[AlexZer] reverted a dangerous permission grant').catch(() => undefined);
        await this.bot.logs.alert(guild, 'security', { emoji: 'shield', title: 'Dangerous permission grant reverted', color: 'warning', desc: `<@${uid}> gave <@&${e.targetId}> dangerous permissions. The change was undone.` });
        if (this.windows.hit(`${guild.id}:${uid}:perm`, 60_000) >= 2)
            await this.trigger(guild, uid, 'Repeated dangerous permission grants');
    }
    async onMemberRoles(guild, e, uid) {
        const removed = e.changes.find((c) => c.key === '$remove')?.new ?? [];
        if (uid && removed.length && e.targetId && !e.changes.some((c) => c.key === '$add')) {
            const led = this.ledger(guild.id, uid);
            const set = led.stripped.get(e.targetId) ?? new Set();
            for (const r of removed)
                set.add(r.id);
            led.stripped.set(e.targetId, set);
            if (await this.note(guild, uid, 'roleStrip', 'roles removed from members'))
                return;
            if (this.punished.has(`${guild.id}:${uid}`))
                this.scheduleRecovery(guild, uid);
            return;
        }
        if (!this.bot.settings.get(guild.id).antiNuke.protectPermissions)
            return;
        const added = e.changes.find((c) => c.key === '$add')?.new ?? [];
        const bad = added.map((r) => guild.roles.cache.get(r.id)).filter((r) => r && (0, access_1.hasDangerous)(r.permissions.bitfield));
        if (!bad.length || !e.targetId)
            return;
        const member = await guild.members.fetch(e.targetId).catch(() => null);
        await member?.roles.remove(bad.map((r) => r.id), '[AlexZer] dangerous role granted by an untrusted user').catch(() => undefined);
        await this.bot.logs.alert(guild, 'security', { emoji: 'shield', title: 'Dangerous role grant reverted', color: 'warning', desc: `${uid ? `<@${uid}>` : 'A linked-role / system grant'} gave ${bad.map((r) => `<@&${r.id}>`).join(' ')} to <@${e.targetId}>. It was removed again.` });
        if (uid && this.windows.hit(`${guild.id}:${uid}:perm`, 60_000) >= 2)
            await this.trigger(guild, uid, 'Repeated dangerous role grants');
    }
    async onGuildUpdate(guild, e, uid) {
        const done = await this.bot.recovery.revertGuildChanges(guild, e.changes);
        if (done.length) {
            await this.bot.logs.alert(guild, 'security', { emoji: 'recover', title: 'Server settings restored', color: 'warning', desc: `<@${uid}> changed **${done.join(', ')}**. The previous values were restored.` });
        }
        if (this.windows.hit(`${guild.id}:${uid}:guild`, 60_000) >= 3)
            await this.trigger(guild, uid, 'Repeated unauthorised server changes');
    }
    async onMessageDelete(guild, e, uid) {
        const channelId = e.action === discord_js_1.AuditLogEvent.MessageBulkDelete ? e.targetId : (e.extra?.channel?.id ?? null);
        const count = Number(e.extra?.count ?? 1);
        this.bot.msgs.noteDeleter(channelId, uid);
        if (channelId && this.bot.vault.isVaultChannel(guild.id, channelId) && this.bot.settings.get(guild.id).vault.punishTamper) {
            if (this.windows.hit(`${guild.id}:${uid}:tamper`, 60_000) >= 3)
                await this.trigger(guild, uid, 'Deleting log-channel messages');
            return;
        }
        if (e.action === discord_js_1.AuditLogEvent.MessageBulkDelete && count >= 30)
            await this.note(guild, uid, 'messageWipe', `bulk-deleted ${count} messages`);
    }
    async onChannelTamper(guild, e) {
        if (!e.targetId || !this.bot.vault.isVaultChannel(guild.id, e.targetId))
            return;
        const ch = guild.channels.cache.get(e.targetId);
        if (!ch || !ch.isTextBased() || ch.isThread() || !('permissionOverwrites' in ch))
            return;
        await this.bot.vault.protect(guild, ch).catch(() => undefined);
        await this.bot.logs.alert(guild, 'security', { emoji: 'vault', title: 'Log channel permissions restored', color: 'warning', desc: `<@${e.executorId}> changed <#${e.targetId}>. AlexZer locked it down again.` });
    }
    async punish(guild, uid, mode, why) {
        const reason = (0, util_1.clip)(`[AlexZer Anti-Nuke] ${why}`, 400);
        const cached = guild.members.cache.get(uid);
        const strip = async (m) => {
            const risky = m?.roles.cache.filter((r) => r.id !== guild.id && !r.managed && (0, access_1.hasDangerous)(r.permissions.bitfield));
            if (m && risky?.size)
                await m.roles.remove(risky, reason);
            return risky?.size ?? 0;
        };
        try {
            if (mode === 'ban' || cached?.user.bot || (!cached && mode !== 'kick' && mode !== 'quarantine')) {
                // Fast path: the ban leaves immediately (no member fetch) and role stripping runs next to it as a fallback.
                const [ban] = await Promise.allSettled([guild.members.ban(uid, { reason, deleteMessageSeconds: 0 }), strip(cached)]);
                if (ban.status === 'fulfilled')
                    return 'banned';
                throw ban.reason;
            }
            const member = cached ?? (await guild.members.fetch(uid).catch(() => null));
            if (mode === 'kick' && member) {
                await member.kick(reason);
                return 'kicked';
            }
            if (mode === 'quarantine' && member) {
                try {
                    await this.bot.mod.quarantine(member, this.bot.user?.id ?? '0', reason);
                    return 'quarantined';
                }
                catch { /* no quarantine role: strip instead */ }
            }
            return `stripped of ${(0, util_1.plural)(await strip(member), 'dangerous role')}`;
        }
        catch (err) {
            log.warn(`punishment failed in ${guild.id}: ${(0, util_1.errMsg)(err)}`);
            const stripped = await strip(cached).catch(() => 0);
            return stripped ? `could not be banned (role hierarchy); ${(0, util_1.plural)(stripped, 'dangerous role')} stripped instead` : `NOT punished (${(0, util_1.errMsg)(err)}). Move AlexZer's role above the attacker`;
        }
    }
    async trigger(guild, uid, why) {
        const key = `${guild.id}:${uid}`;
        this.incident.set(guild.id, Date.now() + 10 * 60_000);
        if (this.punished.has(key)) {
            this.scheduleRecovery(guild, uid, 800);
            return;
        }
        this.punished.set(key, true);
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        const t0 = Date.now();
        const punishing = this.punish(guild, uid, cfg.punishment, why);
        this.scheduleRecovery(guild, uid, 0);
        const outcome = await punishing;
        const took = Date.now() - t0;
        const led = this.ledger(guild.id, uid);
        this.bot.db.run('INSERT INTO incidents (guild_id, kind, executor_id, reason, evidence, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', guild.id, 'anti-nuke', uid, why, JSON.stringify({ channels: [...led.channels], roles: [...led.roles], bans: [...led.bans], emojis: [...led.emojis], touched: led.touched }), outcome, Date.now());
        this.scheduleRecovery(guild, uid, 0);
        const embed = (0, ui_1.card)(this.bot, {
            emoji: 'nuke', title: 'Anti-Nuke triggered', color: 'security',
            desc: `<@${uid}> (\`${uid}\`) was **${outcome}** in ${took} ms.\n${why}`,
            fields: [
                { name: 'Channels deleted', value: String(led.channels.size), inline: true },
                { name: 'Roles deleted', value: String(led.roles.size), inline: true },
                { name: 'Members banned', value: String(led.bans.size), inline: true },
            ],
        });
        await this.bot.logs.send(guild, 'security', embed);
        const owner = await guild.fetchOwner().catch(() => null);
        await owner?.send({ embeds: [embed] }).catch(() => undefined);
    }
    scheduleRecovery(guild, uid, delay = 1200) {
        const key = `${guild.id}:${uid}`;
        clearTimeout(this.timers.get(key));
        this.timers.set(key, setTimeout(() => { this.timers.delete(key); void this.recover(guild, uid); }, delay));
    }
    async recover(guild, uid) {
        const cfg = this.bot.settings.get(guild.id).antiNuke;
        const led = this.ledgers.get(`${guild.id}:${uid}`);
        if (!cfg.autoRecover || !led)
            return;
        if (![led.channels, led.roles, led.createdChannels, led.createdRoles, led.bans, led.emojis, led.stickers].some((s) => s.size))
            return;
        try {
            const s = await this.bot.recovery.recoverIncident(guild, led);
            await this.bot.logs.alert(guild, 'security', {
                emoji: 'recover', title: 'Auto-recovery finished', color: 'success',
                desc: `Recovered in ${s.ms} ms: ${s.channels} channels, ${s.roles} roles, ${s.emojis} emojis, ${s.stickers} stickers; cleaned ${s.cleaned} attacker-made items; unbanned ${s.unbanned}. Messages are being re-posted in the background.`,
                fields: s.notes.length ? [{ name: 'Notes', value: (0, util_1.clip)(s.notes.slice(0, 6).join('\n'), 900) }] : undefined,
            });
        }
        catch (err) {
            log.error(`recovery failed in ${guild.id}: ${(0, util_1.errMsg)(err)}`);
        }
    }
}
exports.AntiNukeService = AntiNukeService;
//# sourceMappingURL=service.js.map