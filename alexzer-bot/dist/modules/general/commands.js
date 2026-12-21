"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.components = exports.commands = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const discord_js_1 = require("discord.js");
const access_1 = require("../../core/access");
const builders_1 = require("../../core/builders");
const config_1 = require("../../core/config");
const emojis_1 = require("../../core/emojis");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const perms_1 = require("../../core/perms");
const CATS = {
    moderation: { label: 'Moderation', emoji: 'ban', blurb: 'Bans, timeouts, warnings, cases, purge, locks' },
    security: { label: 'Security', emoji: 'shield', blurb: 'Anti-nuke, anti-raid, anti-spam, anti-scam, recovery' },
    server: { label: 'Server', emoji: 'setup', blurb: 'Setup, verification, tickets, roles, logging' },
    utility: { label: 'Utility', emoji: 'sparkle', blurb: 'Help, status, avatar' },
};
const who = (c) => (c.meta.perms ? (0, access_1.permNames)(c.meta.perms).join(', ') : c.meta.access === 'security' ? 'Server owner / extra owners' : c.meta.access === 'owner' ? 'Bot owner' : 'Everyone');
const fmtMs = (ms) => (ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(ms < 10 ? 1 : 0)} ms`);
function overview(bot) {
    const embed = (0, ui_1.card)(bot, {
        emoji: 'shield', title: `${config_1.config.brand} command center`, color: 'brand', thumb: 'shield',
        desc: `${(0, util_1.plural)(bot.commands.size, 'command')} across ${Object.keys(CATS).length} categories. Pick a category below, or run \`/help command:ban\` for one command card.`,
        fields: Object.keys(CATS).map((k) => ({ name: `${bot.icons.str(CATS[k].emoji)} ${CATS[k].label}`.trim(), value: `${CATS[k].blurb}\n${(0, util_1.plural)([...bot.commands.values()].filter((c) => c.meta.category === k).length, 'command')}`, inline: true })),
    });
    const menu = new discord_js_1.StringSelectMenuBuilder().setCustomId('help:cat').setPlaceholder('Choose a category').addOptions(Object.keys(CATS).map((k) => {
        const em = bot.icons.comp(CATS[k].emoji);
        return { label: CATS[k].label, value: k, description: CATS[k].blurb.slice(0, 100), ...(em ? { emoji: em } : {}) };
    }));
    return { embeds: [embed], components: [new discord_js_1.ActionRowBuilder().addComponents(menu)] };
}
function commandCard(bot, c) {
    return (0, ui_1.card)(bot, {
        emoji: c.meta.emoji, title: `/${c.data.name}`, color: c.meta.color ?? 'brand', desc: c.data.description,
        fields: [
            { name: 'Usage', value: (c.meta.usage ?? [`/${c.data.name}`]).map((u) => `\`${u}\``).join('\n') },
            { name: 'Who can use it', value: who(c), inline: true }, { name: 'Cooldown', value: `${c.meta.cooldown ?? 3}s`, inline: true },
            { name: 'Category', value: CATS[c.meta.category].label, inline: true },
        ],
    });
}
const help = {
    data: (0, builders_1.slash)('help', 'Browse every command as an animated command card').addStringOption((o) => o.setName('command').setDescription('Show one command card').setAutocomplete(true)),
    meta: { category: 'utility', emoji: 'sparkle', color: 'brand', usage: ['/help', '/help command:ban'], cooldown: 2 },
    async execute(ctx) {
        const name = ctx.i.options.getString('command')?.toLowerCase();
        const cmd = name ? ctx.bot.commands.get(name) : undefined;
        if (name && !cmd)
            return ctx.fail(`There is no command called \`${name}\`.`);
        return ctx.send(cmd ? { embeds: [commandCard(ctx.bot, cmd)] } : overview(ctx.bot));
    },
    async autocomplete(i, bot) {
        const q = i.options.getFocused().toLowerCase();
        await i.respond([...bot.commands.keys()].filter((n) => n.includes(q)).slice(0, 25).map((n) => ({ name: n, value: n })));
    },
};
const status = {
    data: (0, builders_1.slash)('status', 'Live health, memory and reaction-speed numbers'),
    meta: { category: 'utility', emoji: 'ping', color: 'cyan', usage: ['/status'], cooldown: 5 },
    async execute(ctx) {
        const { bot } = ctx;
        const mem = process.memoryUsage();
        const lat = (name) => { const s = bot.metrics.stats(name); return s ? `${fmtMs(s.p50)} median, ${fmtMs(s.p99)} p99 (${s.n})` : 'no samples yet'; };
        const stats = bot.msgs.stats(ctx.guild.id);
        return ctx.card({
            title: `${config_1.config.brand} status`, thumb: 'ping',
            fields: [
                { name: 'Gateway', value: `${bot.ws.ping} ms`, inline: true },
                { name: 'Uptime', value: (0, util_1.formatDuration)(bot.uptime ?? 0), inline: true },
                { name: 'Memory', value: `${(mem.rss / 1048576).toFixed(0)} MB`, inline: true },
                { name: 'Servers', value: String(bot.guilds.cache.size), inline: true },
                { name: 'Database', value: bot.db.driver, inline: true },
                { name: 'Animated emojis', value: `${bot.icons.size}/${emojis_1.EMOJI_KEYS.length}`, inline: true },
                { name: 'Decision speed (detect the rule break)', value: `Spam / ping: ${lat('decision.spam')}\nMass ping: ${lat('decision.mentions')}\nScam link: ${lat('decision.scam')}\nRaid join: ${lat('decision.raid')}` },
                { name: 'Neutralised (delete + punish done)', value: `Spam: ${lat('neutralize.spam')}\nScam: ${lat('neutralize.scam')}\nRaid batch: ${lat('neutralize.raid')}` },
                { name: 'Vault in this server', value: `${stats.messages.toLocaleString('en-US')} messages and ${stats.files} files archived\n${bot.vault.count(ctx.guild.id).toLocaleString('en-US')} log entries archived\nScam list: ${bot.antiscam.feedSize.toLocaleString('en-US')} domains` },
            ],
        });
    },
};
const avatar = {
    data: (0, builders_1.slash)("avatar", `Show ${config_1.config.brand}'s icon`).addStringOption((o) => o.setName('view').setDescription('Which version').addChoices({ name: 'Current icon', value: 'current' }, { name: 'Spinning coin (animated)', value: 'spinning' })),
    meta: { category: 'utility', emoji: 'sparkle', color: 'security', usage: ['/avatar', '/avatar view:spinning'], cooldown: 4 },
    async execute(ctx) {
        const { bot, i } = ctx;
        const view = i.options.getString('view') ?? 'current';
        const gif = node_path_1.default.join(config_1.ROOT, 'assets', 'brand', 'alexzer-icon.gif');
        const png = node_path_1.default.join(config_1.ROOT, 'assets', 'brand', 'alexzer-icon.png');
        if (view === 'spinning' && node_fs_1.default.existsSync(gif)) {
            return ctx.card({ title: `${config_1.config.brand}`, desc: 'The animated icon: the demon coin spinning a full 360 degrees.', thumb: false, files: [new discord_js_1.AttachmentBuilder(gif, { name: 'alexzer-icon.gif' })] }).then(() => i.editReply({ embeds: [(0, ui_1.card)(bot, { emoji: 'sparkle', title: config_1.config.brand, color: 'security', desc: 'The animated icon: the demon coin spinning a full 360 degrees.', thumb: false }).setImage('attachment://alexzer-icon.gif')] }));
        }
        const live = bot.user?.avatar ? bot.user.displayAvatarURL({ size: 1024 }) : undefined;
        const embed = (0, ui_1.card)(bot, { emoji: 'sparkle', title: config_1.config.brand, color: 'security', desc: 'The demon coin: silver, grinning and always watching the door.', thumb: false });
        const files = [];
        if (live)
            embed.setImage(live);
        else if (node_fs_1.default.existsSync(png)) {
            files.push(new discord_js_1.AttachmentBuilder(png, { name: 'alexzer-icon.png' }));
            embed.setImage('attachment://alexzer-icon.png');
        }
        const row = live ? [new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.ButtonBuilder().setStyle(discord_js_1.ButtonStyle.Link).setLabel('Open full size').setURL(live))] : [];
        return ctx.send({ embeds: [embed], files, components: row, ephemeral: false });
    },
};
const dashboard = {
    data: (0, builders_1.slash)('security', 'Live dashboard of every protection and its status'),
    meta: { category: 'security', emoji: 'shield', color: 'cyan', usage: ['/security'], cooldown: 5 },
    async execute(ctx) {
        const { bot, guild, settings: s } = ctx;
        const e = (k) => bot.icons.str(k);
        const me = guild.members.me;
        const top = me && guild.roles.cache.filter((r) => r.id !== guild.id && !r.managed).every((r) => r.comparePositionTo(me.roles.highest) < 0);
        const incidents = bot.db.get('SELECT COUNT(*) AS n FROM incidents WHERE guild_id = ?', guild.id)?.n ?? 0;
        const row = (k, name, on, extra = '') => ({ name: `${e(k)} ${name}`.trim(), value: `${(0, ui_1.onOff)(bot, on)}${extra ? `\n${extra}` : ''}`, inline: true });
        return ctx.card({
            title: `${guild.name} protection`, thumb: 'shield',
            desc: `${top ? `${e('success')} My role is above every other role.` : `${e('warning')} Move my role to the top of the role list so I can act on everyone.`}\n${incidents} incident(s) handled so far.`,
            fields: [
                row('nuke', 'Anti-Nuke', s.antiNuke.enabled, `Punishment: ${s.antiNuke.punishment}, beast mode ${s.antiNuke.beastMode ? 'on' : 'off'}`),
                row('raid', 'Anti-Raid', s.antiRaid.enabled, s.antiRaid.activeUntil > Date.now() ? 'RAID MODE ACTIVE' : `${s.antiRaid.joinThreshold} joins / ${s.antiRaid.windowSec}s`),
                row('spam', 'Anti-Spam + mass ping', s.antiSpam.enabled, `Action: ${s.antiSpam.action}`),
                row('scam', 'Anti-Scam + IP shield', s.antiScam.enabled, `IP shield ${s.antiScam.ipShield ? 'on' : 'off'}`),
                row('alt', 'Anti-Alt', s.antiAlt.enabled, `Min age ${s.antiAlt.minAgeDays}d`),
                row('verified', 'Verification', s.verification.enabled, `Mode: ${s.verification.mode}`),
                row('automod', 'Auto-Mod', s.autoMod.enabled, `${s.autoMod.words.length} blocked words`),
                row('unnsfw', 'Auto Un-NSFW', s.unNsfw.enabled, `${s.unNsfw.allowed.length} allowed channels`),
                row('vault', 'Logging + Log Vault', s.logging.enabled && s.vault.enabled, `${bot.vault.count(guild.id).toLocaleString('en-US')} entries archived`),
                row('recover', 'Auto-Recovery', s.recovery.enabled, `${bot.recovery.getSnapshot(guild.id) ? `snapshot saved` : 'no snapshot yet'}`),
                row('ticket', 'Tickets', s.tickets.enabled),
                row('role', 'Trusted', true, `${s.trustedUsers.length} users, ${s.trustedRoles.length} roles, ${s.extraOwners.length} extra owners`),
            ],
        });
    },
};
const subPermit = (verb) => ({
    name: verb, description: `${verb === 'add' ? 'Allow' : 'Stop allowing'} a user or role to run a command without Discord permissions`,
    build: (sc) => sc.addStringOption((o) => o.setName('command').setDescription('Command name').setRequired(true).setAutocomplete(true))
        .addUserOption((o) => o.setName('user').setDescription('A member')).addRoleOption((o) => o.setName('role').setDescription('A role')),
    async run(ctx) {
        const name = ctx.i.options.getString('command', true).toLowerCase();
        const target = ctx.i.options.getUser('user')?.id ?? ctx.i.options.getRole('role')?.id;
        if (!ctx.bot.commands.has(name) && !ctx.bot.contextMenus.some((c) => c.data.name.toLowerCase().replace(/\s+/g, '-') === name))
            return ctx.fail(`No command called \`${name}\`.`);
        if (!target)
            return ctx.fail('Pick a user or a role.');
        ctx.bot.settings.update(ctx.guild.id, (s) => {
            const list = new Set(s.permits[name] ?? []);
            if (verb === 'add')
                list.add(target);
            else
                list.delete(target);
            if (list.size)
                s.permits[name] = [...list];
            else
                delete s.permits[name];
        });
        return ctx.ok(`<@${target}> ${verb === 'add' ? 'can now run' : 'can no longer run'} \`/${name}\` without Discord permissions.`);
    },
});
const permit = (0, builders_1.group)('permit', 'Give moderators single commands without handing out risky Discord permissions', { category: 'security', emoji: 'role', color: 'brand', access: 'security', usage: ['/permit add command:ban user:@mod'] }, [
    subPermit('add'), subPermit('remove'),
    { name: 'list', description: 'Show all permits', async run(ctx) {
            const rows = Object.entries(ctx.settings.permits).map(([c, ids]) => `\`/${c}\`: ${ids.map((id) => `<@${id}>`).join(' ')}`);
            return ctx.card({ title: 'Command permits', desc: rows.join('\n') || 'No permits yet.', thumb: 'role' });
        } },
]);
permit.autocomplete = async (i, bot) => {
    const q = i.options.getFocused().toLowerCase();
    await i.respond([...bot.commands.keys()].filter((n) => n.includes(q)).slice(0, 25).map((n) => ({ name: n, value: n })));
};
const config_2 = require("./config");
exports.commands = [help, status, avatar, dashboard, permit, config_2.config];
void perms_1.P;
exports.components = {
    help: async (bot, i) => {
        if (!i.isStringSelectMenu())
            return;
        const cat = i.values[0];
        const list = [...bot.commands.values()].filter((c) => c.meta.category === cat);
        const embed = (0, ui_1.card)(bot, {
            emoji: CATS[cat].emoji, title: `${CATS[cat].label} commands`, color: 'brand', thumb: CATS[cat].emoji,
            fields: list.map((c) => ({ name: `${bot.icons.str(c.meta.emoji)} /${c.data.name}`.trim(), value: `${c.data.description}\n*${who(c)}*`, inline: false })).slice(0, 25),
        });
        await i.update({ embeds: [embed], components: overview(bot).components });
    },
};
//# sourceMappingURL=commands.js.map