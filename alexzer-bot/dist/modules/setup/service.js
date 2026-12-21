"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SetupService = void 0;
const discord_js_1 = require("discord.js");
const access_1 = require("../../core/access");
const ratelimit_1 = require("../../core/ratelimit");
const util_1 = require("../../core/util");
const service_1 = require("../logging/service");
const REQUIRED = discord_js_1.PermissionFlagsBits.ManageRoles | discord_js_1.PermissionFlagsBits.ManageChannels | discord_js_1.PermissionFlagsBits.ManageGuild | discord_js_1.PermissionFlagsBits.ViewAuditLog | discord_js_1.PermissionFlagsBits.BanMembers | discord_js_1.PermissionFlagsBits.KickMembers | discord_js_1.PermissionFlagsBits.ModerateMembers | discord_js_1.PermissionFlagsBits.ManageMessages | discord_js_1.PermissionFlagsBits.ManageWebhooks | discord_js_1.PermissionFlagsBits.EmbedLinks | discord_js_1.PermissionFlagsBits.AttachFiles;
/** /setup: builds the roles, locked log vault, verification, tickets and switches every protection on. Safe to re-run. */
class SetupService {
    bot;
    running = new Set();
    fast = new ratelimit_1.ActionQueue(8, 0);
    constructor(bot) {
        this.bot = bot;
    }
    busy(guildId) {
        return this.running.has(guildId);
    }
    missing(guild) {
        const me = guild.members.me;
        if (!me)
            return ['everything'];
        return me.permissions.has(discord_js_1.PermissionFlagsBits.Administrator) ? [] : (0, access_1.permNames)(REQUIRED & ~me.permissions.bitfield);
    }
    remember(guild, key, id) {
        this.bot.settings.update(guild.id, (s) => { s.setup.ids[key] = id; });
    }
    async role(guild, key, name, color) {
        const known = this.bot.settings.get(guild.id).setup.ids[key];
        const found = (known ? guild.roles.cache.get(known) : undefined) ?? guild.roles.cache.find((r) => r.name === name && !r.managed);
        const role = found ?? (await guild.roles.create({ name, color, permissions: 0n, reason: 'AlexZer setup' }));
        this.remember(guild, key, role.id);
        return role;
    }
    async category(guild, key, name, overwrites) {
        const known = this.bot.settings.get(guild.id).setup.ids[key];
        const found = (known ? guild.channels.cache.get(known) : undefined) ?? guild.channels.cache.find((c) => c.type === discord_js_1.ChannelType.GuildCategory && c.name === name);
        const cat = found?.type === discord_js_1.ChannelType.GuildCategory ? found : await guild.channels.create({ name, type: discord_js_1.ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: 'AlexZer setup' });
        this.remember(guild, key, cat.id);
        return cat;
    }
    async text(guild, key, name, parent, overwrites, topic) {
        const known = this.bot.settings.get(guild.id).setup.ids[key];
        const found = (known ? guild.channels.cache.get(known) : undefined) ?? guild.channels.cache.find((c) => c.type === discord_js_1.ChannelType.GuildText && c.name === name && c.parentId === (parent ?? null));
        const ch = found?.type === discord_js_1.ChannelType.GuildText ? found : await guild.channels.create({ name, type: discord_js_1.ChannelType.GuildText, parent, topic, permissionOverwrites: overwrites, reason: 'AlexZer setup' });
        this.remember(guild, key, ch.id);
        return ch;
    }
    async run(guild, mode, onStep) {
        if (this.running.has(guild.id))
            throw new Error('Setup is already running in this server.');
        this.running.add(guild.id);
        const steps = [];
        const full = mode === 'full';
        const me = this.bot.user?.id ?? '';
        const step = async (label, fn) => {
            const entry = { label, state: 'run' };
            steps.push(entry);
            await onStep(steps).catch(() => undefined);
            try {
                entry.note = (await fn()) || undefined;
                entry.state = 'ok';
            }
            catch (e) {
                entry.state = 'fail';
                entry.note = (0, util_1.errMsg)(e);
            }
            await onStep(steps).catch(() => undefined);
            return entry.state === 'ok';
        };
        try {
            if (!(await step('Checking my permissions', async () => { const m = this.missing(guild); if (m.length)
                throw new Error(`I am missing: ${m.join(', ')}`); })))
                return steps;
            let staff;
            let verified;
            let unverified;
            let quarantine;
            await step('Creating roles', async () => {
                [staff, verified, unverified, quarantine] = await Promise.all([
                    this.role(guild, 'role-staff', 'AlexZer Staff', 0x7c5cff), this.role(guild, 'role-verified', 'Verified', 0x2ecc71),
                    this.role(guild, 'role-unverified', 'Unverified', 0x95a5a6), this.role(guild, 'role-quarantine', 'Quarantine', 0xff4757),
                ]);
                this.bot.settings.update(guild.id, (s) => {
                    s.roles = { quarantine: quarantine.id, unverified: unverified.id, verified: verified.id };
                    s.tickets.supportRoleIds = [staff.id];
                    s.vault.viewerRoles = [staff.id];
                });
                return 'Staff, Verified, Unverified, Quarantine';
            });
            let logsCat;
            await step('Building the protected log vault', async () => {
                logsCat = await this.category(guild, 'cat-logs', 'AlexZer Logs', [
                    { id: guild.id, deny: [discord_js_1.PermissionFlagsBits.ViewChannel] }, { id: staff.id, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.ReadMessageHistory] },
                    { id: me, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.ManageChannels, discord_js_1.PermissionFlagsBits.ManageRoles] },
                ]);
                this.bot.settings.update(guild.id, (s) => { s.logging.categoryId = logsCat?.id; s.logging.enabled = true; s.vault.enabled = true; });
                for (const key of Object.keys(service_1.LOG_CATEGORIES))
                    await this.bot.vault.ensureChannel(guild, key, logsCat.id);
                await this.bot.vault.heal(guild);
                return `${Object.keys(service_1.LOG_CATEGORIES).length} locked log channels with archive and auto-restore`;
            });
            let verifyId;
            let ticketCat;
            if (full) {
                await step('Setting up verification', async () => {
                    const ch = await this.text(guild, 'chan-verify', 'verify', undefined, [
                        { id: guild.id, deny: [discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.AddReactions] }, { id: unverified.id, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.ReadMessageHistory] },
                        { id: verified.id, deny: [discord_js_1.PermissionFlagsBits.ViewChannel] }, { id: quarantine.id, deny: [discord_js_1.PermissionFlagsBits.ViewChannel] },
                        { id: me, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.EmbedLinks] },
                    ], 'Press Verify to enter the server');
                    verifyId = ch.id;
                    this.bot.settings.update(guild.id, (s) => { s.verification.enabled = true; s.verification.channelId = ch.id; });
                    await this.bot.verification.ensurePanel(guild);
                    return `#${ch.name}`;
                });
                await step('Setting up tickets', async () => {
                    ticketCat = await this.category(guild, 'cat-tickets', 'Tickets', [
                        { id: guild.id, deny: [discord_js_1.PermissionFlagsBits.ViewChannel] }, { id: staff.id, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.ReadMessageHistory] },
                        { id: me, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.ManageChannels] },
                    ]);
                    const ch = await this.text(guild, 'chan-tickets', 'open-a-ticket', undefined, [
                        { id: guild.id, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.ReadMessageHistory], deny: [discord_js_1.PermissionFlagsBits.SendMessages] }, { id: me, allow: [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.EmbedLinks] },
                    ], 'Open a private ticket with the team');
                    this.bot.settings.update(guild.id, (s) => { s.tickets.enabled = true; s.tickets.categoryId = ticketCat?.id; s.tickets.panelChannelId = ch.id; });
                    await this.bot.tickets.ensurePanel(guild);
                    return `#${ch.name}`;
                });
            }
            await step('Switching every protection on', async () => {
                this.bot.settings.update(guild.id, (s) => {
                    s.antiNuke.enabled = true;
                    s.antiRaid.enabled = true;
                    s.antiSpam.enabled = true;
                    s.antiScam.enabled = true;
                    s.antiScam.ipShield = true;
                    s.antiAlt.enabled = true;
                    s.autoMod.enabled = true;
                    s.unNsfw.enabled = true;
                    s.recovery.enabled = true;
                    s.recovery.messages.enabled = true;
                    s.setup.completedAt = Date.now();
                });
                return 'anti-nuke, anti-raid, anti-spam, anti-scam + IP shield, anti-alt, auto-mod, un-NSFW, recovery';
            });
            await step("Syncing Discord's own AutoMod", async () => {
                const done = await this.bot.automod.syncNative(guild);
                return done.length ? `${done.length} native rules` : 'no native rules could be created (limit or permission)';
            });
            if (full) {
                await step('Locking channels for unverified members', async () => {
                    const skip = new Set([verifyId, logsCat?.id, ticketCat?.id].filter(Boolean));
                    const targets = [...guild.channels.cache.values()].filter((c) => !skip.has(c.id) && !(c.parentId && skip.has(c.parentId)) && 'permissionOverwrites' in c);
                    const res = await Promise.allSettled(targets.map((c) => this.fast.add(async () => {
                        const ch = c;
                        await ch.permissionOverwrites.edit(unverified, { ViewChannel: false }, { reason: 'AlexZer verification gate' });
                        await ch.permissionOverwrites.edit(quarantine, { ViewChannel: false, SendMessages: false }, { reason: 'AlexZer quarantine' });
                    })));
                    const bad = res.filter((r) => r.status === 'rejected').length;
                    return `${targets.length - bad} channels gated${bad ? `, ${bad} could not be edited` : ''}`;
                });
            }
            await step('Taking the first full snapshot', async () => {
                const s = await this.bot.recovery.take(guild, { force: true });
                return s ? `${s.channels.length} channels, ${s.roles.length} roles, ${s.emojis.length} emojis, ${s.stickers.length} stickers saved` : 'snapshot failed';
            });
            return steps;
        }
        finally {
            this.running.delete(guild.id);
        }
    }
}
exports.SetupService = SetupService;
//# sourceMappingURL=service.js.map