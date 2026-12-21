"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const builders_1 = require("../../core/builders");
const perms_1 = require("../../core/perms");
const settings_1 = require("../../core/settings");
const util_1 = require("../../core/util");
const antinuke = (0, builders_1.group)('antinuke', 'Anti-Nuke status, emergency mode and maintenance window (all settings: /config)', { category: 'security', emoji: 'nuke', color: 'security', access: 'security', usage: ['/antinuke status', '/antinuke emergency enabled:true'] }, [
    { name: 'status', description: 'Limits, modes and what is being protected', async run(ctx) {
            const n = ctx.settings.antiNuke;
            return ctx.card({
                title: 'Anti-Nuke', thumb: 'nuke',
                desc: Object.keys(n.limits).map((a) => `${settings_1.NUKE_LABELS[a]}: **${n.limits[a].count}** per ${n.limits[a].seconds}s`).join('\n'),
                fields: [
                    { name: 'Punishment', value: n.punishment, inline: true },
                    { name: 'Zero Trust', value: n.zeroTrust ? 'on' : 'off', inline: true },
                    { name: 'Anti-betray', value: n.antiBetray ? 'on (trusted users x3 limits)' : 'off', inline: true },
                    { name: 'Beast mode', value: ctx.bot.nuke.isBeast(ctx.guild.id) ? 'ACTIVE' : n.beastMode ? 'armed' : 'off', inline: true },
                    { name: 'Emergency mode', value: n.emergencyUntil > Date.now() ? `ACTIVE until ${(0, util_1.ts)(n.emergencyUntil)}` : 'off', inline: true },
                    { name: 'Maintenance window', value: n.maintenanceUntil > Date.now() ? `until ${(0, util_1.ts)(n.maintenanceUntil)}` : 'off', inline: true },
                ],
            });
        } },
    { name: 'emergency', description: 'Pause invites, lock channels and strip dangerous permissions from risky roles', build: (s) => s.addBooleanOption((o) => o.setName('enabled').setDescription('Turn on or off').setRequired(true)),
        async run(ctx) {
            const on = ctx.i.options.getBoolean('enabled', true);
            await ctx.defer(true);
            const n = await ctx.bot.nuke.emergency(ctx.guild, on, `Requested by ${ctx.i.user.tag}`);
            return ctx.ok(on ? `Emergency mode is ON (${n} role(s) stripped). It ends automatically.` : `Emergency mode is OFF (${n} role(s) restored).`);
        } },
    { name: 'maintenance', description: 'Owner only: let trusted admins do bulk changes without limits for a while', build: (s) => s.addIntegerOption((o) => o.setName('minutes').setDescription('0 ends the window').setRequired(true).setMinValue(0).setMaxValue(240)),
        async run(ctx) {
            if (!ctx.bot.access.isOwnerLevel(ctx.guild, ctx.i.user.id))
                return ctx.fail('Only the server owner can open a maintenance window.');
            const m = ctx.i.options.getInteger('minutes', true);
            ctx.bot.settings.update(ctx.guild.id, (s) => { s.antiNuke.maintenanceUntil = m ? Date.now() + m * 60_000 : 0; });
            return ctx.ok(m ? `Trusted admins are exempt from limits for ${(0, util_1.formatDuration)(m * 60_000)}.` : 'Maintenance window closed.');
        } },
]);
const whitelist = (0, builders_1.group)('whitelist', 'Owner only: who may bypass the anti-nuke limits', { category: 'security', emoji: 'verified', color: 'success', access: 'ownerlevel', usage: ['/whitelist add user:@admin', '/whitelist extraowner user:@admin enabled:true'] }, [
    { name: 'add', description: 'Trust a user or role', build: (s) => s.addUserOption((o) => o.setName('user').setDescription('A user')).addRoleOption((o) => o.setName('role').setDescription('A role')),
        async run(ctx) {
            const u = ctx.i.options.getUser('user');
            const r = ctx.i.options.getRole('role');
            if (!u && !r)
                return ctx.fail('Pick a user or a role.');
            ctx.bot.settings.update(ctx.guild.id, (s) => { if (u && !s.trustedUsers.includes(u.id))
                s.trustedUsers.push(u.id); if (r && !s.trustedRoles.includes(r.id))
                s.trustedRoles.push(r.id); });
            return ctx.ok(`Trusted ${u ? `<@${u.id}>` : ''} ${r ? `<@&${r.id}>` : ''}. Anti-betray still watches them unless a maintenance window is open.`);
        } },
    { name: 'remove', description: 'Stop trusting a user or role', build: (s) => s.addUserOption((o) => o.setName('user').setDescription('A user')).addRoleOption((o) => o.setName('role').setDescription('A role')),
        async run(ctx) {
            const u = ctx.i.options.getUser('user');
            const r = ctx.i.options.getRole('role');
            ctx.bot.settings.update(ctx.guild.id, (s) => { if (u)
                s.trustedUsers = s.trustedUsers.filter((x) => x !== u.id); if (r)
                s.trustedRoles = s.trustedRoles.filter((x) => x !== r.id); });
            return ctx.ok('Updated the trust list.');
        } },
    { name: 'list', description: 'Show trusted users, roles and extra owners', async run(ctx) {
            const s = ctx.settings;
            return ctx.card({ title: 'Trust list', thumb: 'verified', fields: [
                    { name: 'Trusted users', value: s.trustedUsers.map((x) => `<@${x}>`).join(' ') || 'none' }, { name: 'Trusted roles', value: s.trustedRoles.map((x) => `<@&${x}>`).join(' ') || 'none' },
                    { name: 'Extra owners (can change protections)', value: s.extraOwners.map((x) => `<@${x}>`).join(' ') || 'none' },
                ] });
        } },
    { name: 'extraowner', description: 'Let someone change protections without being the server owner', build: (s) => s.addUserOption((o) => o.setName('user').setDescription('Who').setRequired(true)).addBooleanOption((o) => o.setName('enabled').setDescription('Grant or revoke').setRequired(true)),
        async run(ctx) {
            const u = ctx.i.options.getUser('user', true);
            const on = ctx.i.options.getBoolean('enabled', true);
            ctx.bot.settings.update(ctx.guild.id, (s) => { s.extraOwners = on ? [...new Set([...s.extraOwners, u.id])] : s.extraOwners.filter((x) => x !== u.id); });
            return ctx.ok(`<@${u.id}> ${on ? 'is now' : 'is no longer'} an extra owner.`);
        } },
]);
void perms_1.P;
exports.commands = [antinuke, whitelist];
//# sourceMappingURL=commands.js.map